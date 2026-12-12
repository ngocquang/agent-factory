import type { TaskStatus, TicketStatus } from "./model";
import type { EventView } from "./views";

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  todo: "To do",
  planning: "Planning",
  running: "Running",
  done: "Done",
  failed: "Failed",
};

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  queued: "Queued",
  coding: "Coding",
  in_review: "In review",
  in_ci: "Running CI",
  merging: "Merging",
  rework: "Rework",
  done: "Done",
  reverted: "Revert",
  failed: "Error",
};

function field(payload: unknown, key: string): unknown {
  if (typeof payload !== "object" || payload === null) return undefined;
  return (payload as Record<string, unknown>)[key];
}

function text(payload: unknown, key: string): string {
  const value = field(payload, key);
  return typeof value === "string" ? value : "";
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

export function describeEvent(event: Pick<EventView, "type" | "payload">): string {
  const { type, payload } = event;
  switch (type) {
    case "ticket.picked":
      return "Orchestrator picked up ticket";
    case "plan.ready": {
      const tasks = field(payload, "tasks");
      return "Tasks created: " + (Array.isArray(tasks) ? tasks.length : 0);
    }
    case "plan.failed":
      return "Planning failed: " + text(payload, "failure");
    case "ticket.reopen":
      return "Ticket reopened";
    case "agent.dispatch":
      return "Claude Code started on branch " + text(payload, "branch");
    case "change.ready":
      return "Opened PR #" + String(field(payload, "prNumber"));
    case "review.passed":
      return "Reviewer Bot approved";
    case "review.failed":
      return "Reviewer Bot requested changes: " + text(payload, "failure");
    case "ci.passed": {
      const checks = field(payload, "checks");
      const total = Array.isArray(checks) ? checks.length : 0;
      return "CI checks passed: " + total + "/" + total;
    }
    case "ci.failed":
      return "CI failed: " + text(payload, "failure");
    case "rebase.conflict":
      return "Rebase conflict: " + text(payload, "failure");
    case "agent.rework":
      return "Claude Code is reworking";
    case "pr.merged":
      return "Squash merge " + shortSha(text(payload, "mergeSha"));
    case "base.moved":
      return "Base branch changed, re-running CI: " + text(payload, "reason");
    case "agent.failed":
      return "Task failed: " + text(payload, "failure");
    case "cleanup.done": {
      const failure = text(payload, "failure");
      return failure ? "Gave up cleaning up PR after repeated errors: " + failure : "PR closed and branch deleted";
    }
    default:
      return type;
  }
}

export function eventTone(type: string): "flow" | "merged" | "rework" | "revert" {
  if (type === "pr.merged" || type === "review.passed" || type === "ci.passed") return "merged";
  if (type === "review.failed" || type === "ci.failed" || type === "rebase.conflict" || type === "agent.rework") {
    return "rework";
  }
  if (type === "agent.failed" || type === "plan.failed" || type === "cleanup.done") return "revert";
  return "flow";
}
