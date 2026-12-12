import { describe, expect, it } from "vitest";
import type { LiveState } from "../src/domain/live-state";
import { initialState, reduce, ticketCounts } from "../src/domain/live-state";
import type { TaskStatus, TicketStatus } from "../src/domain/model";
import type { EventView, StreamMessage, TaskView, TicketView } from "../src/domain/views";

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();

const ticket = (id: number, status: TicketStatus = "todo", updatedAt = at(0)): TicketView => ({
  id,
  title: "Ticket " + id,
  body: "",
  status,
  completion: null,
  createdAt: at(0),
  updatedAt,
});

const task = (id: number, ticketId: number, status: TaskStatus, updatedAt = at(0)): TaskView => ({
  id,
  ticketId,
  seq: id,
  title: "Task " + id,
  spec: "spec",
  dependsOn: [],
  status,
  reworkCount: 0,
  branch: null,
  prNumber: null,
  lastFailure: null,
  result: null,
  updatedAt,
});

let counter = 0;
const message = (
  type: string,
  ticketInfo: { id: number; status: TicketStatus },
  tasks: { id: number; seq: number; status: TaskStatus; reworkCount?: number; prNumber?: number | null }[],
  second: number,
): StreamMessage => ({
  kind: "event",
  event: {
    id: "event-" + (counter += 1),
    ticketId: ticketInfo.id,
    taskId: tasks[0]?.id ?? null,
    type,
    payload: {},
    createdAt: at(second),
  },
  ticket: { id: ticketInfo.id, status: ticketInfo.status, completion: null },
  tasks: tasks.map((item) => ({
    id: item.id,
    ticketId: ticketInfo.id,
    seq: item.seq,
    status: item.status,
    reworkCount: item.reworkCount ?? 0,
    prNumber: item.prNumber ?? null,
  })),
});

const empty = (): LiveState => initialState({ tickets: [], tasks: [] });

describe("live state from the stream", () => {
  it("lights the intake arrow when a ticket is picked and updates its status", () => {
    const start = initialState({ tickets: [ticket(1)], tasks: [] });
    const next = reduce(start, {
      type: "stream",
      message: message("ticket.picked", { id: 1, status: "planning" }, [], 1),
    });
    expect(next.tickets[0]?.status).toBe("planning");
    expect(next.lit.tickets_orch?.tone).toBe("flow");
  });

  it("creates the planned tasks as queued markers and lights the Orchestrator arrow", () => {
    const start = initialState({ tickets: [ticket(1, "planning")], tasks: [] });
    const next = reduce(start, {
      type: "stream",
      message: message(
        "plan.ready",
        { id: 1, status: "running" },
        [
          { id: 1, seq: 1, status: "queued" },
          { id: 2, seq: 2, status: "queued" },
        ],
        2,
      ),
    });
    expect(next.tasks.map((item) => [item.id, item.status])).toEqual([
      [1, "queued"],
      [2, "queued"],
    ]);
    expect(next.lit.orch_cc).toBeDefined();
  });

  it("lights the arrows the task took, in the colour of where it went", () => {
    const start = initialState({ tickets: [ticket(1, "running")], tasks: [task(1, 1, "in_ci")] });
    const next = reduce(start, {
      type: "stream",
      message: message("ci.failed", { id: 1, status: "running" }, [{ id: 1, seq: 1, status: "rework" }], 3),
    });
    expect(next.tasks[0]?.status).toBe("rework");
    expect(Object.keys(next.lit).sort()).toEqual(["branch_rework", "ci_orch", "orch_branch"]);
    expect(next.lit.branch_rework?.tone).toBe("rework");
  });

  it("gives every arrow of one step the same pulse number and a later step a higher one", () => {
    const start = initialState({ tickets: [ticket(1, "running")], tasks: [task(1, 1, "coding")] });
    const first = reduce(start, {
      type: "stream",
      message: message("change.ready", { id: 1, status: "running" }, [{ id: 1, seq: 1, status: "in_review", prNumber: 7 }], 4),
    });
    const second = reduce(first, {
      type: "stream",
      message: message("review.passed", { id: 1, status: "running" }, [{ id: 1, seq: 1, status: "in_ci", prNumber: 7 }], 5),
    });
    expect(first.lit.cc_pr?.seq).toBe(first.lit.pr_rev?.seq);
    expect(second.lit.rev_ci?.seq).toBeGreaterThan(first.lit.cc_pr?.seq ?? 0);
    expect(second.tasks[0]?.prNumber).toBe(7);
  });

  it("does not light an arrow for a task it first sees outside a plan", () => {
    const next = reduce(empty(), {
      type: "stream",
      message: message("agent.dispatch", { id: 9, status: "running" }, [{ id: 5, seq: 1, status: "coding" }], 6),
    });
    expect(next.lit).toEqual({});
    expect(next.tasks).toHaveLength(1);
    expect(next.tickets.map((item) => item.id)).toEqual([9]);
  });

  it("drops the tasks of a reopened ticket so no stale marker stays on Revert", () => {
    const start = initialState({
      tickets: [ticket(1, "failed"), ticket(2, "running")],
      tasks: [task(1, 1, "failed"), task(2, 2, "coding")],
    });
    const next = reduce(start, {
      type: "stream",
      message: message("ticket.reopen", { id: 1, status: "todo" }, [], 7),
    });
    expect(next.tasks.map((item) => item.id)).toEqual([2]);
    expect(next.tickets.find((item) => item.id === 1)?.status).toBe("todo");
  });

  it("marks every sibling task that the engine stopped as failed", () => {
    const start = initialState({
      tickets: [ticket(1, "running")],
      tasks: [task(1, 1, "rework"), task(2, 1, "coding")],
    });
    const next = reduce(start, {
      type: "stream",
      message: message(
        "agent.rework",
        { id: 1, status: "failed" },
        [
          { id: 1, seq: 1, status: "reverted" },
          { id: 2, seq: 2, status: "failed" },
        ],
        8,
      ),
    });
    expect(next.tasks.map((item) => item.status)).toEqual(["reverted", "failed"]);
    expect(next.lit.branch_revert?.tone).toBe("revert");
  });
});

describe("event log", () => {
  const eventView = (id: string, second: number): EventView => ({
    id,
    ticketId: 1,
    taskId: null,
    type: "ticket.picked",
    payload: {},
    createdAt: at(second),
  });

  it("appends a streamed event only for a ticket whose log is loaded, once", () => {
    const base = initialState({ tickets: [ticket(1)], tasks: [] });
    const notLoaded = reduce(base, {
      type: "stream",
      message: message("ticket.picked", { id: 1, status: "planning" }, [], 1),
    });
    expect(notLoaded.events[1]).toBeUndefined();

    const loaded = reduce(base, { type: "events_loaded", ticketId: 1, events: [eventView("a", 0)] });
    const streamed = message("ticket.picked", { id: 1, status: "planning" }, [], 1);
    const once = reduce(loaded, { type: "stream", message: streamed });
    const twice = reduce(once, { type: "stream", message: streamed });
    expect(twice.events[1]?.map((item) => item.id)).toEqual(["a", streamed.event.id]);
  });

  it("merges a fetched log with events that streamed in while the fetch ran", () => {
    const base = initialState({ tickets: [ticket(1)], tasks: [] }, { 1: [eventView("late", 5)] });
    const next = reduce(base, {
      type: "events_loaded",
      ticketId: 1,
      events: [eventView("early", 1), eventView("late", 5)],
    });
    expect(next.events[1]?.map((item) => item.id)).toEqual(["early", "late"]);
  });
});

describe("responses that arrive after the stream", () => {
  it("does not roll a ticket back to todo when the create response is older than the stream", () => {
    const streamed = reduce(empty(), {
      type: "stream",
      message: message("ticket.picked", { id: 3, status: "planning" }, [], 10),
    });
    const next = reduce(streamed, { type: "ticket_saved", ticket: { ...ticket(3, "todo"), title: "Real title" }, since: 0 });
    expect(next.tickets[0]).toMatchObject({ id: 3, status: "planning", title: "Real title" });
  });

  it("applies a newer ticket from a response, such as a reopen", () => {
    const start = initialState({ tickets: [ticket(1, "failed")], tasks: [] });
    const next = reduce(start, { type: "ticket_saved", ticket: ticket(1, "todo"), since: start.rev });
    expect(next.tickets[0]?.status).toBe("todo");
  });

  it("keeps a task status that the stream set after the fetch began", () => {
    const start = initialState({ tickets: [ticket(1, "running")], tasks: [task(1, 1, "queued")] });
    const since = start.rev;
    const streamed = reduce(start, {
      type: "stream",
      message: message("agent.dispatch", { id: 1, status: "running" }, [{ id: 1, seq: 1, status: "coding" }], 9),
    });
    const next = reduce(streamed, {
      type: "tasks_loaded",
      ticketId: 1,
      tasks: [{ ...task(1, 1, "queued"), title: "Real title" }],
      since,
    });
    expect(next.tasks[0]).toMatchObject({ status: "coding", title: "Real title" });
  });

  it("takes the fetched status of a task that the stream has not touched since the fetch began", () => {
    const start = initialState({ tickets: [ticket(1, "running")], tasks: [task(1, 1, "queued")] });
    const next = reduce(start, {
      type: "tasks_loaded",
      ticketId: 1,
      tasks: [{ ...task(1, 1, "coding"), lastFailure: "boom" }],
      since: start.rev,
    });
    expect(next.tasks[0]).toMatchObject({ status: "coding", lastFailure: "boom" });
  });

  it("keeps tasks and tickets that the stream created after the snapshot was taken", () => {
    const start = initialState({ tickets: [ticket(1, "planning")], tasks: [] });
    const since = start.rev;
    const streamed = reduce(start, {
      type: "stream",
      message: message("plan.ready", { id: 1, status: "running" }, [{ id: 7, seq: 1, status: "queued" }], 11),
    });
    const next = reduce(streamed, { type: "snapshot", overview: { tickets: [ticket(1, "planning")], tasks: [] }, since });
    expect(next.tickets[0]?.status).toBe("running");
    expect(next.tasks.map((item) => item.id)).toEqual([7]);
  });

  it("drops a ticket that the snapshot no longer lists when the stream did not touch it", () => {
    const start = initialState({ tickets: [ticket(1), ticket(2)], tasks: [task(1, 2, "queued")] });
    const next = reduce(start, { type: "snapshot", overview: { tickets: [ticket(1)], tasks: [] }, since: start.rev });
    expect(next.tickets.map((item) => item.id)).toEqual([1]);
    expect(next.tasks).toEqual([]);
  });

  it("removes a deleted ticket with its tasks and log", () => {
    const start = initialState({ tickets: [ticket(1), ticket(2)], tasks: [task(1, 2, "queued")] }, { 2: [] });
    const next = reduce(start, { type: "ticket_removed", id: 2 });
    expect(next.tickets.map((item) => item.id)).toEqual([1]);
    expect(next.tasks).toEqual([]);
    expect(next.events[2]).toBeUndefined();
  });
});

describe("ticket counts", () => {
  it("counts tickets by status", () => {
    expect(ticketCounts([ticket(1), ticket(2), ticket(3, "done"), ticket(4, "failed")])).toEqual({
      todo: 2,
      planning: 0,
      running: 0,
      done: 1,
      failed: 1,
    });
  });
});
