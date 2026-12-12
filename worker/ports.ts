import type { CheckConfig } from "../src/config/config";
import type { CheckResult, Task, Ticket } from "../src/domain/model";

export class TaskStoppedError extends Error {
  constructor(taskId: number) {
    super("Task " + taskId + " stopped while its step ran");
    this.name = "TaskStoppedError";
  }
}

export type EnsureActive = () => Promise<void>;

export interface PlannedTask {
  title: string;
  spec: string;
  dependsOn?: number[];
}

export interface Planner {
  plan(ticket: Pick<Ticket, "id" | "title" | "body">): Promise<PlannedTask[]>;
}

export interface AgentRunner {
  run(input: {
    ticket: Ticket;
    task: Task;
    failure: string | null;
    ensureActive: EnsureActive;
  }): Promise<{ prNumber: number; summary?: string }>;
}

export type ReviewVerdict = { verdict: "pass" } | { verdict: "fail"; failure: string };

export interface Reviewer {
  review(input: { ticket: Ticket; task: Task }): Promise<ReviewVerdict>;
}

export type CiOutcome =
  | { kind: "passed"; checks: CheckResult[] }
  | { kind: "failed"; checks: CheckResult[]; failure: string }
  | { kind: "conflict"; failure: string };

export interface CiRunner {
  run(input: { task: Task; checks: CheckConfig[]; ensureActive: EnsureActive }): Promise<CiOutcome>;
}

export type MergeOutcome = { kind: "merged"; mergeSha: string } | { kind: "stale"; reason: string };

export interface GitHub {
  merge(input: { prNumber: number; ensureActive: EnsureActive }): Promise<MergeOutcome>;
  closePr(input: { prNumber: number | null; branch: string }): Promise<void>;
}

export interface Adapters {
  planner: Planner;
  agent: AgentRunner;
  reviewer: Reviewer;
  ci: CiRunner;
  github: GitHub;
}
