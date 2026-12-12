import { beforeEach, describe, expect, it } from "vitest";
import { GET as getOverview } from "../app/api/overview/route";
import { GET as getEvents } from "../app/api/tickets/[id]/events/route";
import { GET as getTasks } from "../app/api/tickets/[id]/tasks/route";
import { loadConfig } from "../src/config/config";
import { getDataSource } from "../src/db/data-source";
import { initialState, reduce } from "../src/domain/live-state";
import type { LiveState } from "../src/domain/live-state";
import type { EventView, Overview, StreamMessage, TaskView } from "../src/domain/views";
import { toEmitResult } from "../src/services/apply-event";
import { ingestEvent } from "../src/services/ingest";
import { getHub } from "../src/services/sse-hub";
import { createTicket } from "../src/services/tickets";
import { createFakeAdapters } from "../worker/adapters/fake";
import { Orchestrator } from "../worker/orchestrator";
import { freshDatabase } from "./helpers";

const ctx = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) });
const get = (path: string) => new Request("http://test.local" + path);
const config = loadConfig();

beforeEach(async () => {
  await freshDatabase();
});

async function runToIdle(): Promise<void> {
  const dataSource = await getDataSource();
  const orchestrator = new Orchestrator({
    dataSource,
    config,
    adapters: createFakeAdapters(),
    emit: async (event) => toEmitResult(await ingestEvent(event)),
  });
  await orchestrator.runUntilIdle();
}

async function overview(): Promise<Overview> {
  return (await getOverview()).json();
}

describe("read routes", () => {
  it("answers 404 for the tasks and the events of a missing ticket", async () => {
    expect((await getTasks(get("/"), ctx(404))).status).toBe(404);
    expect((await getEvents(get("/"), ctx(404))).status).toBe(404);
  });

  it("answers 400 for a bad ticket id", async () => {
    expect((await getTasks(get("/"), ctx("abc"))).status).toBe(400);
  });

  it("lists the tasks of one ticket in seq order and its events in time order", async () => {
    const dataSource = await getDataSource();
    const first = await createTicket(dataSource, { title: "First", body: "[fail-ci-once]" });
    const second = await createTicket(dataSource, { title: "Second", body: "" });
    await runToIdle();

    const tasks: TaskView[] = await (await getTasks(get("/"), ctx(first.id))).json();
    expect(tasks.map((task) => task.seq)).toEqual([1, 2]);
    expect(tasks.every((task) => task.ticketId === first.id && task.status === "done")).toBe(true);
    expect(tasks[0]?.reworkCount).toBe(1);

    const events: EventView[] = await (await getEvents(get("/"), ctx(first.id))).json();
    expect(events.every((event) => event.ticketId === first.id)).toBe(true);
    expect(events[0]?.type).toBe("ticket.picked");
    expect(events.map((event) => event.type)).toContain("ci.failed");
    expect(events.at(-1)?.type).toBe("pr.merged");
    expect(events.map((event) => event.createdAt)).toEqual([...events.map((event) => event.createdAt)].sort());

    const all = await overview();
    expect(all.tickets.map((ticket) => ticket.id)).toEqual([second.id, first.id]);
    expect(all.tasks).toHaveLength(4);
  });
});

describe("the stream and the read routes agree", () => {
  it("rebuilds the server state from the streamed messages alone", async () => {
    const dataSource = await getDataSource();
    const done = await createTicket(dataSource, { title: "Passes", body: "[fail-ci-once]" });
    const dead = await createTicket(dataSource, { title: "Dies", body: "[fail-ci]" });
    const before = await overview();
    let state: LiveState = initialState(before, { [done.id]: [], [dead.id]: [] });

    const received: StreamMessage[] = [];
    const pending: Promise<void>[] = [];
    const unsubscribe = getHub().subscribe((message) => {
      const wire: StreamMessage = JSON.parse(JSON.stringify(message));
      received.push(wire);
      state = reduce(state, { type: "stream", message: wire });
      const since = state.rev;
      pending.push(
        getTasks(get("/"), ctx(wire.ticket.id))
          .then((response) => response.json())
          .then((tasks: TaskView[]) => {
            state = reduce(state, { type: "tasks_loaded", ticketId: wire.ticket.id, tasks, since });
          }),
      );
    });
    await runToIdle();
    unsubscribe();
    await Promise.all(pending);

    const after = await overview();
    expect(received.length).toBeGreaterThan(10);
    expect(state.tickets.map((ticket) => [ticket.id, ticket.status])).toEqual(
      after.tickets.map((ticket) => [ticket.id, ticket.status]),
    );
    const withoutClock = ({ updatedAt: _updatedAt, ...task }: TaskView) => task;
    expect(state.tasks.map(withoutClock)).toEqual(after.tasks.map(withoutClock));
    expect(state.tasks.some((task) => task.lastFailure !== null)).toBe(true);
    expect(state.tickets.find((ticket) => ticket.id === done.id)?.completion?.tasks).toHaveLength(2);
    expect(state.tickets.find((ticket) => ticket.id === dead.id)?.status).toBe("failed");

    for (const ticket of [done, dead]) {
      const stored: EventView[] = await (await getEvents(get("/"), ctx(ticket.id))).json();
      expect(state.events[ticket.id]?.map((event) => event.id)).toEqual(stored.map((event) => event.id));
    }
  });
});
