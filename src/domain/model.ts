export const TICKET_STATUSES = ["todo", "planning", "running", "done", "failed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TASK_STATUSES = [
  "queued",
  "coding",
  "in_review",
  "in_ci",
  "merging",
  "done",
  "rework",
  "reverted",
  "failed",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TERMINAL_TASK_STATUSES: readonly TaskStatus[] = ["done", "reverted", "failed"];
export const ACTIVE_TASK_STATUSES: readonly TaskStatus[] = [
  "coding",
  "in_review",
  "in_ci",
  "merging",
  "rework",
];

export interface CheckResult {
  name: string;
  ok: boolean;
}

export interface TaskResult {
  checks?: CheckResult[];
  mergeSha?: string;
  summary?: string;
}

export interface TaskCompletion {
  taskId: number;
  prNumber: number;
  mergeSha: string;
  checks: CheckResult[];
  reworkCount: number;
  summary?: string;
}

export interface TicketCompletion {
  summary: string;
  tasks: TaskCompletion[];
}

export interface Ticket {
  id: number;
  title: string;
  body: string;
  status: TicketStatus;
  completion: TicketCompletion | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Task {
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
  cleanupPending: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredEvent {
  id: string;
  ticketId: number;
  taskId: number | null;
  type: string;
  payload: unknown;
  createdAt: Date;
}
