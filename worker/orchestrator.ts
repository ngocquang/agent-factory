import { randomUUID } from "node:crypto";
import type { DataSource } from "typeorm";
import { In } from "typeorm";
import type { FactoryConfig } from "../src/config/config";
import { TaskEntity, TicketEntity } from "../src/db/entities";
import type { FactoryEvent } from "../src/domain/events";
import { planSchema } from "../src/domain/events";
import type { Task, Ticket } from "../src/domain/model";
import { ACTIVE_TASK_STATUSES } from "../src/domain/model";
import type { Adapters, EnsureActive } from "./ports";
import { TaskStoppedError } from "./ports";
import type { Emit } from "./transport";

export interface CleanupRetry {
  maxAttempts: number;
  baseDelayMs: number;
}

const DEFAULT_CLEANUP_RETRY: CleanupRetry = { maxAttempts: 8, baseDelayMs: 5000 };

export interface OrchestratorDeps {
  dataSource: DataSource;
  cleanupRetry?: CleanupRetry;
  config: Pick<FactoryConfig, "maxParallelTasks" | "checks">;
  adapters: Adapters;
  emit: Emit;
  logger?: Pick<Console, "info" | "error">;
}

type Step = (task: Task, ticket: Ticket) => Promise<void>;

function newEvent<T extends FactoryEvent["type"]>(
  type: T,
  ticketId: number,
  taskId: number | null,
  payload: Extract<FactoryEvent, { type: T }>["payload"],
): FactoryEvent {
  return { id: randomUUID(), ticketId, taskId, type, payload } as FactoryEvent;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class Orchestrator {
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly cleanupFailures = new Map<number, { attempts: number; retryAt: number }>();
  private running = false;
  private wakeUp: (() => void) | null = null;
  private readonly steps: Record<string, Step>;

  constructor(private readonly deps: OrchestratorDeps) {
    this.steps = {
      coding: (task, ticket) => this.code(task, ticket),
      in_review: (task, ticket) => this.review(task, ticket),
      in_ci: (task) => this.runCi(task),
      merging: (task) => this.merge(task),
      rework: (task) => this.rework(task),
    };
  }

  async tick(): Promise<number> {
    let started = 0;
    started += await this.startPlanning();
    started += await this.startTasks();
    started += await this.startCleanups();
    return started;
  }

  async settle(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.all([...this.inFlight.values()]);
  }

  async runUntilIdle(maxRounds = 500): Promise<void> {
    for (let round = 0; round < maxRounds; round += 1) {
      const started = await this.tick();
      await this.settle();
      if (started === 0) return;
    }
    throw new Error("The orchestrator did not go idle in " + maxRounds + " rounds");
  }

  wake(): void {
    this.wakeUp?.();
  }

  async run(intervalMs: number): Promise<void> {
    this.running = true;
    while (this.running) {
      await this.tick();
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, intervalMs);
        this.wakeUp = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.wakeUp = null;
    }
    await this.settle();
  }

  stop(): void {
    this.running = false;
    this.wake();
  }

  private launch(key: string, work: () => Promise<void>): boolean {
    if (this.inFlight.has(key)) return false;
    const promise = work()
      .catch((error: unknown) => {
        this.deps.logger?.error(key + " failed and will retry: " + messageOf(error));
      })
      .finally(() => {
        this.inFlight.delete(key);
        this.wake();
      });
    this.inFlight.set(key, promise);
    return true;
  }

  private async startPlanning(): Promise<number> {
    const tickets = this.deps.dataSource.getRepository(TicketEntity);
    let started = 0;
    for (const ticket of await tickets.find({ where: { status: "planning" }, order: { id: "ASC" } })) {
      if (this.launch("plan:" + ticket.id, () => this.plan(ticket))) started += 1;
    }
    const plannerBusy = [...this.inFlight.keys()].some((key) => key.startsWith("plan:"));
    if (plannerBusy) return started;
    const next = await tickets.findOne({ where: { status: "todo" }, order: { id: "ASC" } });
    if (next && this.launch("plan:" + next.id, () => this.pickAndPlan(next))) started += 1;
    return started;
  }

  private async pickAndPlan(ticket: Ticket): Promise<void> {
    const result = await this.deps.emit(newEvent("ticket.picked", ticket.id, null, {}));
    if (result.applied) await this.plan(ticket);
  }

  private async plan(ticket: Ticket): Promise<void> {
    let tasks;
    try {
      const planned = await this.deps.adapters.planner.plan(ticket);
      const parsed = planSchema.safeParse({ tasks: planned });
      if (!parsed.success) throw new Error("The planner returned a bad plan: " + parsed.error.message);
      tasks = parsed.data;
    } catch (error) {
      await this.deps.emit(newEvent("plan.failed", ticket.id, null, { failure: messageOf(error) }));
      return;
    }
    await this.deps.emit(newEvent("plan.ready", ticket.id, null, tasks));
  }

  private async startTasks(): Promise<number> {
    const running = await this.deps.dataSource
      .getRepository(TicketEntity)
      .find({ where: { status: "running" }, order: { id: "ASC" } });
    if (running.length === 0) return 0;
    const tickets = new Map(running.map((ticket) => [ticket.id, ticket]));
    const tasks = await this.deps.dataSource.getRepository(TaskEntity).find({
      where: { ticketId: In([...tickets.keys()]) },
      order: { ticketId: "ASC", seq: "ASC" },
    });
    const statusById = new Map(tasks.map((task) => [task.id, task.status]));
    let active = tasks.filter(
      (task) =>
        ACTIVE_TASK_STATUSES.includes(task.status) ||
        (task.status === "queued" && this.inFlight.has("task:" + task.id)),
    ).length;
    let started = 0;
    for (const task of tasks) {
      const ticket = tickets.get(task.ticketId);
      if (!ticket) continue;
      if (task.status === "queued") {
        const ready = task.dependsOn.every((dep) => statusById.get(dep) === "done");
        if (!ready || active >= this.deps.config.maxParallelTasks) continue;
        if (this.launch("task:" + task.id, () => this.dispatch(task, ticket))) {
          active += 1;
          started += 1;
        }
        continue;
      }
      const step = this.steps[task.status];
      if (step && this.launch("task:" + task.id, () => step(task, ticket))) started += 1;
    }
    return started;
  }

  private async startCleanups(): Promise<number> {
    const pending = await this.deps.dataSource
      .getRepository(TaskEntity)
      .find({ where: { cleanupPending: true }, order: { id: "ASC" } });
    let started = 0;
    const now = Date.now();
    for (const task of pending) {
      if ((this.cleanupFailures.get(task.id)?.retryAt ?? 0) > now) continue;
      if (this.launch("task:" + task.id, () => this.cleanup(task))) started += 1;
    }
    return started;
  }

  private async cleanup(task: Task): Promise<void> {
    try {
      if (task.branch !== null) {
        await this.deps.adapters.github.closePr({ prNumber: task.prNumber, branch: task.branch });
      }
    } catch (error) {
      const retry = this.deps.cleanupRetry ?? DEFAULT_CLEANUP_RETRY;
      const attempts = (this.cleanupFailures.get(task.id)?.attempts ?? 0) + 1;
      if (attempts < retry.maxAttempts) {
        this.cleanupFailures.set(task.id, { attempts, retryAt: Date.now() + retry.baseDelayMs * 2 ** (attempts - 1) });
        throw error;
      }
      this.cleanupFailures.delete(task.id);
      const failure = "PR " + (task.prNumber ?? "-") + " on " + task.branch + " still open after " + attempts + " attempts: " + messageOf(error);
      this.deps.logger?.error("Gave up cleanup of task " + task.id + ". " + failure);
      await this.deps.emit(newEvent("cleanup.done", task.ticketId, task.id, { failure }));
      return;
    }
    this.cleanupFailures.delete(task.id);
    await this.deps.emit(newEvent("cleanup.done", task.ticketId, task.id, {}));
  }

  private branchFor(task: Task): string {
    return "factory/ticket-" + task.ticketId + "/task-" + task.id;
  }

  private ensureActive(task: Task): EnsureActive {
    return async () => {
      const current = await this.deps.dataSource.getRepository(TaskEntity).findOneBy({ id: task.id });
      if (current?.status !== task.status) throw new TaskStoppedError(task.id);
    };
  }

  private async dispatch(task: Task, ticket: Ticket): Promise<void> {
    const result = await this.deps.emit(
      newEvent("agent.dispatch", task.ticketId, task.id, { branch: this.branchFor(task) }),
    );
    if (result.applied) this.deps.logger?.info("dispatched task " + task.id + " of ticket " + ticket.id);
  }

  private async guarded<T>(task: Task, work: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
    try {
      return { ok: true, value: await work() };
    } catch (error) {
      if (error instanceof TaskStoppedError) {
        this.deps.logger?.info(error.message);
        return { ok: false };
      }
      await this.deps.emit(newEvent("agent.failed", task.ticketId, task.id, { failure: messageOf(error) }));
      return { ok: false };
    }
  }

  private async code(task: Task, ticket: Ticket): Promise<void> {
    const outcome = await this.guarded(task, () =>
      this.deps.adapters.agent.run({ ticket, task, failure: task.lastFailure, ensureActive: this.ensureActive(task) }),
    );
    if (!outcome.ok) return;
    await this.deps.emit(newEvent("change.ready", task.ticketId, task.id, outcome.value));
  }

  private async review(task: Task, ticket: Ticket): Promise<void> {
    const outcome = await this.guarded(task, () => this.deps.adapters.reviewer.review({ ticket, task }));
    if (!outcome.ok) return;
    const verdict = outcome.value;
    if (verdict.verdict === "pass") {
      await this.deps.emit(newEvent("review.passed", task.ticketId, task.id, {}));
    } else {
      await this.deps.emit(newEvent("review.failed", task.ticketId, task.id, { failure: verdict.failure }));
    }
  }

  private async runCi(task: Task): Promise<void> {
    const outcome = await this.guarded(task, () =>
      this.deps.adapters.ci.run({ task, checks: this.deps.config.checks, ensureActive: this.ensureActive(task) }),
    );
    if (!outcome.ok) return;
    const ci = outcome.value;
    if (ci.kind === "passed") {
      await this.deps.emit(newEvent("ci.passed", task.ticketId, task.id, { checks: ci.checks }));
    } else if (ci.kind === "failed") {
      await this.deps.emit(
        newEvent("ci.failed", task.ticketId, task.id, { failure: ci.failure, checks: ci.checks }),
      );
    } else {
      await this.deps.emit(newEvent("rebase.conflict", task.ticketId, task.id, { failure: ci.failure }));
    }
  }

  private async merge(task: Task): Promise<void> {
    const prNumber = task.prNumber;
    if (prNumber === null) throw new Error("Task " + task.id + " is merging without a PR number");
    const outcome = await this.guarded(task, () =>
      this.deps.adapters.github.merge({ prNumber, ensureActive: this.ensureActive(task) }),
    );
    if (!outcome.ok) return;
    const merge = outcome.value;
    if (merge.kind === "stale") {
      await this.deps.emit(newEvent("base.moved", task.ticketId, task.id, { reason: merge.reason }));
    } else {
      await this.deps.emit(newEvent("pr.merged", task.ticketId, task.id, { mergeSha: merge.mergeSha }));
    }
  }

  private async rework(task: Task): Promise<void> {
    await this.deps.emit(newEvent("agent.rework", task.ticketId, task.id, {}));
  }
}
