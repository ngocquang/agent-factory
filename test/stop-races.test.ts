import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EventEntity, TaskEntity } from "../src/db/entities";
import { TaskCleanup1765584000000 } from "../src/db/migrations/1765584000000-task-cleanup";
import type { FactoryEvent } from "../src/domain/events";
import { applyEvent } from "../src/services/apply-event";
import { createFakeAdapters } from "../worker/adapters/fake";
import type { Harness } from "./factory";
import { addTicket, makeHarness, readTasks, readTicket } from "./factory";

async function oneTaskTicket(harness: Harness) {
  const ticket = await addTicket(harness);
  await applyEvent(harness.deps, { id: randomUUID(), ticketId: ticket.id, taskId: null, type: "ticket.picked", payload: {} });
  await applyEvent(harness.deps, {
    id: randomUUID(),
    ticketId: ticket.id,
    taskId: null,
    type: "plan.ready",
    payload: { tasks: [{ title: "One", spec: "do one", dependsOn: [] }] },
  });
  const [task] = await readTasks(harness, ticket.id);
  if (!task) throw new Error("plan.ready created no task");
  return { ticket, task };
}

describe("a merge that lands after the ticket stopped the task", () => {
  it("records the task as done, because its code is on main, and skips closing its PR", async () => {
    const harness = await makeHarness();
    const { ticket, task } = await oneTaskTicket(harness);
    await harness.dataSource
      .getRepository(TaskEntity)
      .update({ id: task.id }, { status: "failed", branch: "factory/x", prNumber: 5, cleanupPending: true });
    const merged: FactoryEvent = {
      id: randomUUID(),
      ticketId: ticket.id,
      taskId: task.id,
      type: "pr.merged",
      payload: { mergeSha: "abc123" },
    };

    const outcome = await applyEvent(harness.deps, merged);

    expect(outcome.applied).toBe(true);
    expect((await readTasks(harness, ticket.id))[0]).toMatchObject({
      status: "done",
      cleanupPending: false,
      result: expect.objectContaining({ mergeSha: "abc123" }),
    });
  });
});

describe("the task-cleanup migration", () => {
  it("marks tasks that failed before it for cleanup, so their open PRs still get closed", async () => {
    const harness = await makeHarness();
    const { task } = await oneTaskTicket(harness);
    const runner = harness.dataSource.createQueryRunner();
    const migration = new TaskCleanup1765584000000();
    await migration.down(runner);
    await runner.query("UPDATE tasks SET status = 'failed', branch = 'factory/old' WHERE id = ?", [task.id]);

    await migration.up(runner);
    await runner.release();

    expect((await harness.dataSource.getRepository(TaskEntity).findOneByOrFail({ id: task.id })).cleanupPending).toBe(true);
  });
});

describe("a cleanup that keeps failing", () => {
  it("gives up after the retry limit, logs why, and lets the operator reopen the ticket", async () => {
    let closeCalls = 0;
    const fake = createFakeAdapters();
    const harness = await makeHarness({}, {
      ...fake,
      github: {
        ...fake.github,
        closePr: async () => {
          closeCalls += 1;
          throw new Error("403 Resource not accessible by integration");
        },
      },
    });
    const ticket = await addTicket(harness, "Always red", "Break CI [fail-ci]");

    await harness.orchestrator.runUntilIdle();

    expect((await readTicket(harness, ticket.id)).status).toBe("failed");
    expect(closeCalls).toBe(3);
    const tasks = await readTasks(harness, ticket.id);
    expect(tasks.every((task) => !task.cleanupPending)).toBe(true);
    const gaveUp = await harness.dataSource
      .getRepository(EventEntity)
      .findBy({ ticketId: ticket.id, type: "cleanup.done" });
    expect(gaveUp.some((event) => JSON.stringify(event.payload).includes("403"))).toBe(true);
    const reopened = await applyEvent(harness.deps, {
      id: randomUUID(),
      ticketId: ticket.id,
      taskId: null,
      type: "ticket.reopen",
      payload: {},
    });
    expect(reopened.applied).toBe(true);
  });
});
