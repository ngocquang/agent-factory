import { describe, expect, it } from "vitest";
import { applyEvent } from "../src/services/apply-event";
import { createFakeAdapters } from "../worker/adapters/fake";
import { addTicket, config, makeHarness, readTasks, readTicket } from "./factory";

describe("a ticket from todo to done", () => {
  it("plans, runs both tasks in dependency order, merges, and fills the completion", async () => {
    const harness = await makeHarness();
    const ticket = await addTicket(harness);

    await harness.orchestrator.runUntilIdle();

    const done = await readTicket(harness, ticket.id);
    const tasks = await readTasks(harness, ticket.id);
    expect(done.status).toBe("done");
    expect(tasks.map((task) => task.status)).toEqual(["done", "done"]);
    expect(harness.fake.merged).toEqual(tasks.map((task) => 1000 + task.id));
    expect(done.completion).toEqual({
      summary: "2 tasks done: Add search (part 1); Add search (part 2)",
      tasks: tasks.map((task) => ({
        taskId: task.id,
        prNumber: 1000 + task.id,
        mergeSha: "fake-sha-" + (1000 + task.id),
        checks: config.checks.map((check) => ({ name: check.name, ok: true })),
        reworkCount: 0,
      })),
    });
  });

  it("keeps a task queued until the tasks it depends on are done", async () => {
    const harness = await makeHarness();
    const ticket = await addTicket(harness);
    let checked = 0;

    for (let round = 0; round < 100; round += 1) {
      const started = await harness.orchestrator.tick();
      await harness.orchestrator.settle();
      const [first, second] = await readTasks(harness, ticket.id);
      if (first && second && first.status !== "done") {
        expect(second.status).toBe("queued");
        checked += 1;
      }
      if (started === 0) break;
    }

    expect(checked).toBeGreaterThan(0);
    expect((await readTicket(harness, ticket.id)).status).toBe("done");
  });

  it("picks the oldest todo ticket first", async () => {
    const harness = await makeHarness();
    const older = await addTicket(harness, "Older");
    const newer = await addTicket(harness, "Newer");

    await harness.orchestrator.tick();
    await harness.orchestrator.settle();

    expect((await readTicket(harness, older.id)).status).toBe("running");
    expect((await readTicket(harness, newer.id)).status).toBe("todo");
  });

  it("never runs more tasks at once than maxParallelTasks", async () => {
    let concurrent = 0;
    let peak = 0;
    const harness = await makeHarness({
      plan: () => [1, 2, 3, 4].map((n) => ({ title: "Task " + n, spec: "work " + n })),
      agent: async () => {
        concurrent += 1;
        peak = Math.max(peak, concurrent);
        await new Promise((resolve) => setTimeout(resolve, 25));
        concurrent -= 1;
      },
    });
    const ticket = await addTicket(harness);

    await harness.orchestrator.runUntilIdle();

    expect((await readTicket(harness, ticket.id)).status).toBe("done");
    expect(peak).toBe(config.maxParallelTasks);
  });
});

describe("rework", () => {
  it("sends a failed CI run back to the agent with the failure, and still finishes", async () => {
    const harness = await makeHarness({
      plan: () => [{ title: "Flaky", spec: "do it [fail-ci-once]" }],
    });
    const ticket = await addTicket(harness);

    await harness.orchestrator.runUntilIdle();

    const done = await readTicket(harness, ticket.id);
    expect(done.status).toBe("done");
    expect(done.completion?.tasks[0]?.reworkCount).toBe(1);
    expect(harness.fake.agentRuns).toHaveLength(2);
    expect(harness.fake.agentRuns[0]?.failure).toBeNull();
    expect(harness.fake.agentRuns[1]?.failure).toContain("Checks failed");
    expect(harness.fake.closed).toEqual([]);
  });

  it("sends a review failure and a rebase conflict back to the agent", async () => {
    const harness = await makeHarness({
      plan: () => [
        { title: "Reviewed", spec: "a [fail-review-once]" },
        { title: "Conflicting", spec: "b [conflict-once]" },
      ],
    });
    const ticket = await addTicket(harness);

    await harness.orchestrator.runUntilIdle();

    const done = await readTicket(harness, ticket.id);
    expect(done.status).toBe("done");
    expect(done.completion?.tasks.map((task) => task.reworkCount)).toEqual([1, 1]);
    const failures = harness.fake.agentRuns.map((run) => run.failure).filter(Boolean);
    expect(failures).toEqual(
      expect.arrayContaining(["The reviewer found a problem", "Rebase conflict in src/index.ts"]),
    );
  });

  it("reverts a task that keeps failing past the limit, fails the ticket, and stops the other tasks", async () => {
    const harness = await makeHarness({
      plan: () => [
        { title: "Doomed", spec: "x [fail-ci]" },
        { title: "Waiting", spec: "y", dependsOn: [1] },
      ],
    });
    const ticket = await addTicket(harness);

    await harness.orchestrator.runUntilIdle();

    const failed = await readTicket(harness, ticket.id);
    const [doomed, waiting] = await readTasks(harness, ticket.id);
    expect(failed.status).toBe("failed");
    expect(failed.completion).toBeNull();
    expect(doomed?.status).toBe("reverted");
    expect(doomed?.reworkCount).toBe(config.reworkLimit);
    expect(harness.fake.agentRuns.filter((run) => run.taskId === doomed?.id)).toHaveLength(config.reworkLimit + 1);
    expect(harness.fake.closed).toEqual([{ prNumber: 1000 + (doomed?.id ?? 0), branch: doomed?.branch }]);
    expect(waiting?.status).toBe("failed");
    expect(harness.fake.agentRuns.some((run) => run.taskId === waiting?.id)).toBe(false);
    expect(harness.fake.merged).toEqual([]);
  });

  it("lets the operator reopen a failed ticket and run it again from scratch", async () => {
    let attempt = 0;
    const harness = await makeHarness({
      plan: () => {
        attempt += 1;
        return [{ title: "Retry me", spec: attempt === 1 ? "x [fail-ci]" : "x" }];
      },
    });
    const ticket = await addTicket(harness);
    await harness.orchestrator.runUntilIdle();
    expect((await readTicket(harness, ticket.id)).status).toBe("failed");

    const reopened = await applyEvent(harness.deps, {
      id: crypto.randomUUID(),
      ticketId: ticket.id,
      taskId: null,
      type: "ticket.reopen",
      payload: {},
    });
    expect(reopened.applied).toBe(true);
    expect(await readTasks(harness, ticket.id)).toEqual([]);

    await harness.orchestrator.runUntilIdle();

    const done = await readTicket(harness, ticket.id);
    expect(done.status).toBe("done");
    expect(done.completion?.tasks).toHaveLength(1);
  });
});

describe("a base that moved before the merge", () => {
  it("sends the task back through CI and merges only the retested head", async () => {
    const ciRuns: number[] = [];
    const fake = createFakeAdapters({
      plan: () => [{ title: "Late", spec: "x" }],
      ci: (task) => {
        ciRuns.push(task.id);
        return null;
      },
    });
    let merges = 0;
    const harness = await makeHarness({}, {
      ...fake,
      github: {
        ...fake.github,
        merge: async (input) => {
          merges += 1;
          if (merges === 1) return { kind: "stale", reason: "The PR head does not contain the latest origin/main" };
          return fake.github.merge(input);
        },
      },
    });
    const ticket = await addTicket(harness);

    await harness.orchestrator.runUntilIdle();

    const [task] = await readTasks(harness, ticket.id);
    expect((await readTicket(harness, ticket.id)).status).toBe("done");
    expect(task?.reworkCount).toBe(0);
    expect(ciRuns).toEqual([task?.id, task?.id]);
    expect(fake.merged).toEqual([1000 + (task?.id ?? 0)]);
  });
});

describe("adapter failures", () => {
  it("fails the task and the ticket when an adapter throws an ordinary error", async () => {
    const harness = await makeHarness({
      plan: () => [{ title: "Boom", spec: "x" }],
      agent: () => {
        throw new Error("container crashed");
      },
    });
    const ticket = await addTicket(harness);

    await harness.orchestrator.runUntilIdle();

    expect((await readTicket(harness, ticket.id)).status).toBe("failed");
    const [task] = await readTasks(harness, ticket.id);
    expect(task?.status).toBe("failed");
    expect(task?.lastFailure).toBe("container crashed");
  });

  it("marks a ticket failed when the planner returns a bad plan", async () => {
    const harness = await makeHarness({ plan: () => [{ title: "Bad", spec: "x", dependsOn: [5] }] });
    const ticket = await addTicket(harness);

    await harness.orchestrator.runUntilIdle();

    expect((await readTicket(harness, ticket.id)).status).toBe("failed");
    expect(await readTasks(harness, ticket.id)).toEqual([]);
  });
});
