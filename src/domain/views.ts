import type { TaskResult, TaskStatus, TicketCompletion, TicketStatus } from "./model";

export interface TicketView {
  id: number;
  title: string;
  body: string;
  status: TicketStatus;
  completion: TicketCompletion | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskView {
  id: number;
  ticketId: number;
  seq: number;
  title: string;
  spec: string;
  dependsOn: number[];
  status: TaskStatus;
  reworkCount: number;
  branch: string | null;
  prNumber: number | null;
  lastFailure: string | null;
  result: TaskResult | null;
  updatedAt: string;
}

export interface EventView {
  id: string;
  ticketId: number;
  taskId: number | null;
  type: string;
  payload: unknown;
  createdAt: string;
}

export interface Overview {
  tickets: TicketView[];
  tasks: TaskView[];
}

export interface TaskPatch {
  id: number;
  ticketId: number;
  seq: number;
  status: TaskStatus;
  reworkCount: number;
  prNumber: number | null;
}

export interface StreamMessage {
  kind: "event";
  event: EventView;
  ticket: { id: number; status: TicketStatus; completion: TicketCompletion | null };
  tasks: TaskPatch[];
}
