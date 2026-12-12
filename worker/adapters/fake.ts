import type { Task } from "../../src/domain/model";
import type { Adapters, CiOutcome, PlannedTask, ReviewVerdict } from "../ports";

export interface FakeOptions {
  plan?: (ticket: { id: number; title: string; body: string }) => PlannedTask[];
  agent?: (input: { task: Task; failure: string | null }) => Promise<void> | void;
  review?: (task: Task) => ReviewVerdict;
  ci?: (task: Task) => CiOutcome | null;
}

export interface FakeAdapters extends Adapters {
  agentRuns: { taskId: number; failure: string | null }[];
  merged: number[];
  closed: { prNumber: number | null; branch: string }[];
}

const TOKEN_FAIL_CI = "[fail-ci]";
const TOKEN_FAIL_CI_ONCE = "[fail-ci-once]";
const TOKEN_CONFLICT_ONCE = "[conflict-once]";
const TOKEN_FAIL_REVIEW_ONCE = "[fail-review-once]";

function defaultPlan(ticket: { title: string; body: string }): PlannedTask[] {
  return [
    { title: ticket.title + " (part 1)", spec: ticket.body || ticket.title },
    { title: ticket.title + " (part 2)", spec: ticket.body || ticket.title, dependsOn: [1] },
  ];
}

function stepDelayMs(): number {
  const value = Number(process.env.FAKE_STEP_DELAY_MS);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function createFakeAdapters(options: FakeOptions = {}): FakeAdapters {
  const delay = stepDelayMs();
  const pause = (): Promise<void> => (delay > 0 ? new Promise((resolve) => setTimeout(resolve, delay)) : Promise.resolve());
  const agentRuns: FakeAdapters["agentRuns"] = [];
  const merged: number[] = [];
  const closed: FakeAdapters["closed"] = [];
  return {
    agentRuns,
    merged,
    closed,
    planner: {
      plan: async (ticket) => (options.plan ?? defaultPlan)(ticket),
    },
    agent: {
      run: async ({ task, failure, ensureActive }) => {
        await pause();
        agentRuns.push({ taskId: task.id, failure });
        await options.agent?.({ task, failure });
        await ensureActive();
        return { prNumber: 1000 + task.id };
      },
    },
    reviewer: {
      review: async ({ task }) => {
        await pause();
        if (options.review) return options.review(task);
        if (task.spec.includes(TOKEN_FAIL_REVIEW_ONCE) && task.reworkCount === 0) {
          return { verdict: "fail", failure: "The reviewer found a problem" };
        }
        return { verdict: "pass" };
      },
    },
    ci: {
      run: async ({ task, checks }) => {
        await pause();
        const custom = options.ci?.(task);
        if (custom) return custom;
        if (task.spec.includes(TOKEN_CONFLICT_ONCE) && task.reworkCount === 0) {
          return { kind: "conflict", failure: "Rebase conflict in src/index.ts" };
        }
        const failing =
          task.spec.includes(TOKEN_FAIL_CI) ||
          (task.spec.includes(TOKEN_FAIL_CI_ONCE) && task.reworkCount === 0);
        const results = checks.map((check, index) => ({
          name: check.name,
          ok: !failing || index !== checks.length - 1,
        }));
        if (failing) {
          const bad = results.filter((result) => !result.ok).map((result) => result.name);
          return { kind: "failed", checks: results, failure: "Checks failed: " + bad.join(", ") };
        }
        return { kind: "passed", checks: results };
      },
    },
    github: {
      merge: async ({ prNumber, ensureActive }) => {
        await pause();
        await ensureActive();
        merged.push(prNumber);
        return { kind: "merged", mergeSha: "fake-sha-" + prNumber };
      },
      closePr: async ({ prNumber, branch }) => {
        closed.push({ prNumber, branch });
      },
    },
  };
}
