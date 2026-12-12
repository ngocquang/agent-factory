import type { TicketView, TaskView, EventView, Overview } from "../src/domain/views";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const MESSAGES: Record<string, string> = {
  invalid_input: "Invalid input. Check the title and description.",
  invalid_json: "The request could not be read.",
  duplicate: "This event was already handled.",
  invalid_transition: "The ticket is not in a state that allows this action.",
  cleanup_pending: "Agent Factory is still closing the PR and deleting the branch from the previous run. Try again in a few seconds.",
};

function messageOf(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null && "error" in payload) {
    const error = (payload as { error: unknown }).error;
    if (typeof error === "string") return MESSAGES[error] ?? error;
  }
  return fallback;
}

async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    cache: "no-store",
    headers: method === "GET" ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return undefined as T;
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, messageOf(payload, response.status + " " + response.statusText));
  return payload as T;
}

export interface TicketInput {
  title: string;
  body: string;
}

export const api = {
  overview: () => request<Overview>("/api/overview"),
  tasks: (ticketId: number) => request<TaskView[]>("/api/tickets/" + ticketId + "/tasks"),
  events: (ticketId: number) => request<EventView[]>("/api/tickets/" + ticketId + "/events"),
  createTicket: (input: TicketInput) => request<TicketView>("/api/tickets", "POST", input),
  updateTicket: (id: number, input: Partial<TicketInput>) => request<TicketView>("/api/tickets/" + id, "PATCH", input),
  deleteTicket: (id: number) => request<void>("/api/tickets/" + id, "DELETE"),
  reopenTicket: (id: number) => request<TicketView>("/api/tickets/" + id + "/reopen", "POST"),
};

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}
