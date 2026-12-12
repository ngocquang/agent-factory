import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EventEntity } from "../src/db/entities";
import { parseEvent } from "../src/domain/events";
import type { FactoryEvent } from "../src/domain/events";
import { taskTransitions } from "../src/domain/transitions";
import { applyEvent } from "../src/services/apply-event";
import { addTicket, makeHarness, readTasks, readTicket } from "./factory";

const planReady = (ticketId: number): FactoryEvent => ({
  id: randomUUID(),
  ticketId,
  taskId: null,
  type: "plan.ready",
  payload: { tasks: [{ title: "One", spec: "do one", dependsOn: [] }] },
});

async function runningTicket() {
  const harness = await makeHarness();
  const ticket = await addTicket(harness);
  await applyEvent(harness.deps, {
    id: randomUUID(),
    ticketId: ticket.id,
    taskId: null,
    type: "ticket.picked",
    payload: {},
  });
  await applyEvent(harness.deps, planReady(ticket.id));
  const [task] = await readTasks(harness, ticket.id);
  if (!task) throw new Error("plan.ready created no task");
  return { harness, ticket, task };
}

describe("event idempotency", () => {
  it("stores a repeated event id once and does the work once", async () => {
    const { harness, ticket, task } = await runningTicket();
    const dispatch: FactoryEvent = {
      id: randomUUID(),
      ticketId: ticket.id,
      taskId: task.id,
      type: "agent.dispatch",
      payload: { branch: "factory/one" },
    };

    const first = await applyEvent(harness.deps, dispatch);
    const second = await applyEvent(harness.deps, dispatch);

    expect(first.applied).toBe(true);
    expect(second).toEqual({ applied: false, reason: "duplicate" });
    expect(await harness.dataSource.getRepository(EventEntity).countBy({ id: dispatch.id })).toBe(1);
    expect((await readTasks(harness, ticket.id))[0]?.status).toBe("coding");
  });

  it("refuses an event that arrives in the wrong state, stores nothing, and leaves the task alone", async () => {
    const { harness, ticket, task } = await runningTicket();
    const early: FactoryEvent = {
      id: randomUUID(),
      ticketId: ticket.id,
      taskId: task.id,
      type: "review.passed",
      payload: {},
    };

    const outcome = await applyEvent(harness.deps, early);

    expect(outcome).toEqual({ applied: false, reason: "invalid_transition" });
    expect(await harness.dataSource.getRepository(EventEntity).countBy({ id: early.id })).toBe(0);
    expect((await readTasks(harness, ticket.id))[0]?.status).toBe("queued");
    expect((await readTicket(harness, ticket.id)).status).toBe("running");
  });

  it("rejects an event for a ticket or task that does not exist, and stores nothing", async () => {
    const { harness, ticket } = await runningTicket();

    const noTicket = await applyEvent(harness.deps, { ...planReady(9999) });
    const noTask = await applyEvent(harness.deps, {
      id: randomUUID(),
      ticketId: ticket.id,
      taskId: 9999,
      type: "review.passed",
      payload: {},
    });

    expect(noTicket).toEqual({ applied: false, reason: "unknown_ticket" });
    expect(noTask).toEqual({ applied: false, reason: "unknown_task" });
    expect(await harness.dataSource.getRepository(EventEntity).countBy({ type: "review.passed" })).toBe(0);
  });
});

describe("stopping a ticket", () => {
  it("broadcasts only the tasks of the stopped ticket when no other task was still open", async () => {
    const { harness, ticket: busy } = await runningTicket();
    const lone = await addTicket(harness, "Lone");
    await applyEvent(harness.deps, { id: randomUUID(), ticketId: lone.id, taskId: null, type: "ticket.picked", payload: {} });
    await applyEvent(harness.deps, planReady(lone.id));
    const [loneTask] = await readTasks(harness, lone.id);
    if (!loneTask) throw new Error("plan.ready created no task");

    const outcome = await applyEvent(harness.deps, {
      id: randomUUID(),
      ticketId: lone.id,
      taskId: loneTask.id,
      type: "agent.failed",
      payload: { failure: "container crashed" },
    });

    expect(outcome.applied && outcome.ticket.status).toBe("failed");
    expect(outcome.applied && outcome.changedTasks.map((task) => task.id)).toEqual([loneTask.id]);
    expect((await readTasks(harness, busy.id)).map((task) => task.status)).toEqual(["queued"]);
  });
});

describe("event parsing at the boundary", () => {
  it("refuses a task event without a taskId and a ticket event with one", () => {
    const base = { id: randomUUID(), ticketId: 1, payload: {} };
    expect(parseEvent({ ...base, type: "review.passed" }).ok).toBe(false);
    expect(parseEvent({ ...base, type: "ticket.picked", taskId: 3 }).ok).toBe(false);
    expect(parseEvent({ ...base, type: "review.passed", taskId: 3 }).ok).toBe(true);
  });

  it("refuses a plan whose task depends on a later task", () => {
    const plan = { tasks: [{ title: "a", spec: "a", dependsOn: [2] }, { title: "b", spec: "b" }] };
    const parsed = parseEvent({ id: randomUUID(), ticketId: 1, type: "plan.ready", payload: plan });
    expect(parsed.ok).toBe(false);
  });

  it("refuses an unknown event type and a missing failure text", () => {
    const base = { id: randomUUID(), ticketId: 1, taskId: 2 };
    expect(parseEvent({ ...base, type: "task.exploded", payload: {} }).ok).toBe(false);
    expect(parseEvent({ ...base, type: "ci.failed", payload: {} }).ok).toBe(false);
  });
});

describe("the rework limit", () => {
  const context = (reworkCount: number) => ({ status: "rework" as const, branch: "factory/x", reworkCount, reworkLimit: 2 });

  it("allows exactly reworkLimit rework rounds, then reverts", () => {
    const next = taskTransitions["agent.rework"].next;
    expect(next(context(0), {})).toEqual({ status: "coding", patch: { reworkCount: 1 } });
    expect(next(context(1), {})).toEqual({ status: "coding", patch: { reworkCount: 2 } });
    expect(next(context(2), {})).toEqual({ status: "reverted", patch: { cleanupPending: true } });
  });

  it("lets agent.failed stop any task that is not finished", () => {
    const { from } = taskTransitions["agent.failed"];
    expect([...from].sort()).toEqual(["coding", "in_ci", "in_review", "merging", "queued", "rework"]);
  });
});
