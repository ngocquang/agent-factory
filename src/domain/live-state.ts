import type { EdgeId, Tone } from "./canvas";
import { litTone, taskEdges, ticketEventEdges } from "./canvas";
import type { EventView, Overview, StreamMessage, TaskPatch, TaskView, TicketView } from "./views";

export interface LitEdge {
  seq: number;
  tone: Tone;
}

export interface LiveState {
  tickets: TicketView[];
  tasks: TaskView[];
  events: Record<number, EventView[]>;
  lit: Partial<Record<EdgeId, LitEdge>>;
  litSeq: number;
  rev: number;
  touchedTickets: Record<number, number>;
  touchedTasks: Record<number, number>;
}

export type LiveAction =
  | { type: "snapshot"; overview: Overview; since: number }
  | { type: "stream"; message: StreamMessage; rev?: number }
  | { type: "ticket_saved"; ticket: TicketView; since: number }
  | { type: "ticket_removed"; id: number }
  | { type: "tasks_loaded"; ticketId: number; tasks: TaskView[]; since: number }
  | { type: "events_loaded"; ticketId: number; events: EventView[] };

export function initialState(overview: Overview, events: Record<number, EventView[]> = {}): LiveState {
  return {
    tickets: [...overview.tickets].sort(byIdDesc),
    tasks: [...overview.tasks].sort(byTicketSeq),
    events,
    lit: {},
    litSeq: 0,
    rev: 0,
    touchedTickets: {},
    touchedTasks: {},
  };
}

function byIdDesc(a: { id: number }, b: { id: number }): number {
  return b.id - a.id;
}

function byTicketSeq(a: TaskView, b: TaskView): number {
  return a.ticketId - b.ticketId || a.seq - b.seq;
}

function byTime(a: EventView, b: EventView): number {
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

function stubTask(patch: TaskPatch, updatedAt: string): TaskView {
  return {
    id: patch.id,
    ticketId: patch.ticketId,
    seq: patch.seq,
    title: "Task " + patch.seq,
    spec: "",
    dependsOn: [],
    status: patch.status,
    reworkCount: patch.reworkCount,
    branch: null,
    prNumber: patch.prNumber,
    lastFailure: null,
    result: null,
    updatedAt,
  };
}

function stubTicket(message: StreamMessage): TicketView {
  return {
    id: message.ticket.id,
    title: "Ticket #" + message.ticket.id,
    body: "",
    status: message.ticket.status,
    completion: message.ticket.completion,
    createdAt: message.event.createdAt,
    updatedAt: message.event.createdAt,
  };
}

function newer(a: string, b: string): string {
  return a >= b ? a : b;
}

function litEdges(
  state: LiveState,
  hits: { edge: EdgeId; tone: Tone }[],
): Pick<LiveState, "lit" | "litSeq"> {
  if (hits.length === 0) return { lit: state.lit, litSeq: state.litSeq };
  const seq = state.litSeq + 1;
  const lit = { ...state.lit };
  for (const hit of hits) lit[hit.edge] = { seq, tone: hit.tone };
  return { lit, litSeq: seq };
}

function applyStream(state: LiveState, message: StreamMessage, assigned: number | undefined): LiveState {
  const { event, ticket } = message;
  const rev = assigned ?? state.rev + 1;
  const touchedTasks = { ...state.touchedTasks };
  for (const patch of message.tasks) touchedTasks[patch.id] = rev;
  const reopened = event.type === "ticket.reopen";
  const hits: { edge: EdgeId; tone: Tone }[] = ticketEventEdges(event.type).map((edge) => ({
    edge,
    tone: "flow",
  }));

  const byId = new Map(
    (reopened ? state.tasks.filter((task) => task.ticketId !== ticket.id) : state.tasks).map((task) => [
      task.id,
      task,
    ]),
  );
  if (!reopened) {
    for (const patch of message.tasks) {
      const previous = byId.get(patch.id);
      const fresh = previous === undefined && event.type === "plan.ready";
      if (previous || fresh) {
        for (const edge of taskEdges(previous?.status ?? null, patch.status)) {
          hits.push({ edge, tone: litTone(edge, patch.status) });
        }
      }
      byId.set(
        patch.id,
        previous
          ? {
              ...previous,
              status: patch.status,
              reworkCount: patch.reworkCount,
              prNumber: patch.prNumber,
              updatedAt: event.createdAt,
            }
          : stubTask(patch, event.createdAt),
      );
    }
  }

  const known = state.tickets.some((item) => item.id === ticket.id);
  const tickets = known
    ? state.tickets.map((item) =>
        item.id === ticket.id
          ? {
              ...item,
              status: ticket.status,
              completion: ticket.completion,
              updatedAt: newer(item.updatedAt, event.createdAt),
            }
          : item,
      )
    : [...state.tickets, stubTicket(message)].sort(byIdDesc);

  const loaded = state.events[ticket.id];
  const events =
    loaded && !loaded.some((item) => item.id === event.id)
      ? { ...state.events, [ticket.id]: [...loaded, event].sort(byTime) }
      : state.events;

  return {
    ...state,
    tickets,
    tasks: [...byId.values()].sort(byTicketSeq),
    events,
    rev,
    touchedTickets: { ...state.touchedTickets, [ticket.id]: rev },
    touchedTasks,
    ...litEdges(state, hits),
  };
}

function mergeTask(existing: TaskView | undefined, incoming: TaskView, fresh: boolean): TaskView {
  if (!existing || fresh) return incoming;
  return { ...existing, title: incoming.title, spec: incoming.spec, dependsOn: incoming.dependsOn };
}

function mergeTicket(existing: TicketView | undefined, incoming: TicketView, fresh: boolean): TicketView {
  if (!existing || fresh) return incoming;
  return { ...existing, title: incoming.title, body: incoming.body, createdAt: incoming.createdAt };
}

function saveTicket(state: LiveState, incoming: TicketView, since: number): LiveState {
  const existing = state.tickets.find((item) => item.id === incoming.id);
  const merged = mergeTicket(existing, incoming, (state.touchedTickets[incoming.id] ?? 0) <= since);
  const tickets = existing
    ? state.tickets.map((item) => (item.id === incoming.id ? merged : item))
    : [...state.tickets, merged].sort(byIdDesc);
  return { ...state, tickets };
}

function loadSnapshot(state: LiveState, overview: Overview, since: number): LiveState {
  const knownTickets = new Map(state.tickets.map((item) => [item.id, item]));
  const knownTasks = new Map(state.tasks.map((item) => [item.id, item]));
  const incomingTickets = new Set(overview.tickets.map((item) => item.id));
  const incomingTasks = new Set(overview.tasks.map((item) => item.id));
  const keptTickets = state.tickets.filter(
    (item) => !incomingTickets.has(item.id) && (state.touchedTickets[item.id] ?? 0) > since,
  );
  const keptTasks = state.tasks.filter(
    (item) => !incomingTasks.has(item.id) && (state.touchedTasks[item.id] ?? 0) > since,
  );
  const tickets = overview.tickets.map((item) =>
    mergeTicket(knownTickets.get(item.id), item, (state.touchedTickets[item.id] ?? 0) <= since),
  );
  const tasks = overview.tasks.map((item) =>
    mergeTask(knownTasks.get(item.id), item, (state.touchedTasks[item.id] ?? 0) <= since),
  );
  return {
    ...state,
    tickets: [...tickets, ...keptTickets].sort(byIdDesc),
    tasks: [...tasks, ...keptTasks].sort(byTicketSeq),
  };
}

function loadTasks(state: LiveState, ticketId: number, incoming: TaskView[], since: number): LiveState {
  const known = new Map(state.tasks.map((item) => [item.id, item]));
  const ids = new Set(incoming.map((item) => item.id));
  const others = state.tasks.filter((item) => item.ticketId !== ticketId);
  const kept = state.tasks.filter(
    (item) => item.ticketId === ticketId && !ids.has(item.id) && (state.touchedTasks[item.id] ?? 0) > since,
  );
  const loaded = incoming.map((item) => mergeTask(known.get(item.id), item, (state.touchedTasks[item.id] ?? 0) <= since));
  return { ...state, tasks: [...others, ...kept, ...loaded].sort(byTicketSeq) };
}

export function reduce(state: LiveState, action: LiveAction): LiveState {
  switch (action.type) {
    case "snapshot":
      return loadSnapshot(state, action.overview, action.since);
    case "stream":
      return applyStream(state, action.message, action.rev);
    case "ticket_saved":
      return saveTicket(state, action.ticket, action.since);
    case "ticket_removed": {
      const { [action.id]: _removed, ...events } = state.events;
      return {
        ...state,
        tickets: state.tickets.filter((item) => item.id !== action.id),
        tasks: state.tasks.filter((item) => item.ticketId !== action.id),
        events,
      };
    }
    case "tasks_loaded":
      return loadTasks(state, action.ticketId, action.tasks, action.since);
    case "events_loaded": {
      const have = new Map((state.events[action.ticketId] ?? []).map((item) => [item.id, item]));
      for (const item of action.events) have.set(item.id, item);
      return { ...state, events: { ...state.events, [action.ticketId]: [...have.values()].sort(byTime) } };
    }
  }
}

export function ticketCounts(tickets: readonly TicketView[]): Record<TicketView["status"], number> {
  const counts = { todo: 0, planning: 0, running: 0, done: 0, failed: 0 };
  for (const ticket of tickets) counts[ticket.status] += 1;
  return counts;
}
