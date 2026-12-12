import type { EventPayload, TaskEventType } from "./events";
import type { TaskResult, TaskStatus, TicketStatus } from "./model";
import { ACTIVE_TASK_STATUSES } from "./model";

export interface TaskContext {
  status: TaskStatus;
  branch: string | null;
  reworkCount: number;
  reworkLimit: number;
}

export interface TaskPatch {
  branch?: string;
  prNumber?: number;
  lastFailure?: string;
  reworkCount?: number;
  result?: TaskResult;
  cleanupPending?: boolean;
}

export interface TaskStep {
  status: TaskStatus;
  patch: TaskPatch;
}

export interface TaskTransition<T extends TaskEventType> {
  from: readonly TaskStatus[];
  next(context: TaskContext, payload: EventPayload<T>): TaskStep;
}

const step = (status: TaskStatus, patch: TaskPatch = {}): TaskStep => ({ status, patch });

const NON_TERMINAL: readonly TaskStatus[] = ["queued", ...ACTIVE_TASK_STATUSES];

export const taskTransitions: { [T in TaskEventType]: TaskTransition<T> } = {
  "agent.dispatch": {
    from: ["queued"],
    next: (_, payload) => step("coding", { branch: payload.branch }),
  },
  "change.ready": {
    from: ["coding"],
    next: (_, payload) =>
      step("in_review", {
        prNumber: payload.prNumber,
        ...(payload.summary ? { result: { summary: payload.summary } } : {}),
      }),
  },
  "review.passed": {
    from: ["in_review"],
    next: () => step("in_ci"),
  },
  "review.failed": {
    from: ["in_review"],
    next: (_, payload) => step("rework", { lastFailure: payload.failure }),
  },
  "ci.passed": {
    from: ["in_ci"],
    next: (_, payload) => step("merging", { result: { checks: payload.checks } }),
  },
  "ci.failed": {
    from: ["in_ci"],
    next: (_, payload) =>
      step("rework", { lastFailure: payload.failure, result: { checks: payload.checks } }),
  },
  "rebase.conflict": {
    from: ["in_ci"],
    next: (_, payload) => step("rework", { lastFailure: payload.failure }),
  },
  "agent.rework": {
    from: ["rework"],
    next: (context) =>
      context.reworkCount < context.reworkLimit
        ? step("coding", { reworkCount: context.reworkCount + 1 })
        : step("reverted", { cleanupPending: context.branch !== null }),
  },
  "pr.merged": {
    from: ["merging", "failed"],
    next: (_, payload) => step("done", { result: { mergeSha: payload.mergeSha }, cleanupPending: false }),
  },
  "base.moved": {
    from: ["merging"],
    next: () => step("in_ci"),
  },
  "agent.failed": {
    from: NON_TERMINAL,
    next: (context, payload) =>
      step("failed", { lastFailure: payload.failure, cleanupPending: context.branch !== null }),
  },
  "cleanup.done": {
    from: ["failed", "reverted"],
    next: (context) => step(context.status, { cleanupPending: false }),
  },
};

export type TicketTransitionName =
  | "ticket.picked"
  | "plan.ready"
  | "plan.failed"
  | "ticket.reopen"
  | "tasks.all_done"
  | "tasks.stopped";

export const ticketTransitions: Record<
  TicketTransitionName,
  { from: readonly TicketStatus[]; to: TicketStatus }
> = {
  "ticket.picked": { from: ["todo"], to: "planning" },
  "plan.ready": { from: ["planning"], to: "running" },
  "plan.failed": { from: ["planning"], to: "failed" },
  "ticket.reopen": { from: ["failed"], to: "todo" },
  "tasks.all_done": { from: ["running"], to: "done" },
  "tasks.stopped": { from: ["running"], to: "failed" },
};

export const EDITABLE_TICKET_STATUSES: readonly TicketStatus[] = ["todo"];

export function canEditTicket(status: TicketStatus): boolean {
  return EDITABLE_TICKET_STATUSES.includes(status);
}

export function nextTicketStatus(status: TicketStatus, name: TicketTransitionName): TicketStatus | null {
  const rule = ticketTransitions[name];
  return rule.from.includes(status) ? rule.to : null;
}
