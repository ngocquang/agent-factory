import type { DataSource, EntityManager } from "typeorm";
import { In } from "typeorm";
import { EventEntity, TaskEntity, TicketEntity } from "../db/entities";
import { buildCompletion } from "../domain/completion";
import type { FactoryEvent, Plan } from "../domain/events";
import { isTicketEvent } from "../domain/events";
import type { StoredEvent, Task, TaskStatus, Ticket } from "../domain/model";
import { TERMINAL_TASK_STATUSES } from "../domain/model";
import type { TaskContext, TaskStep } from "../domain/transitions";
import { nextTicketStatus, taskTransitions } from "../domain/transitions";

export interface ApplyDeps {
  dataSource: DataSource;
  reworkLimit: number;
}

export type RefusalReason = "duplicate" | "unknown_ticket" | "unknown_task" | "invalid_transition" | "cleanup_pending";

export type ApplyOutcome =
  | {
      applied: true;
      event: StoredEvent;
      ticket: Ticket;
      task: Task | null;
      changedTasks: Task[];
    }
  | { applied: false; reason: RefusalReason };

export interface EmitResult {
  applied: boolean;
  reason: RefusalReason | null;
  ticketStatus: Ticket["status"] | null;
  taskStatus: TaskStatus | null;
}

export function toEmitResult(outcome: ApplyOutcome): EmitResult {
  if (!outcome.applied) {
    return { applied: false, reason: outcome.reason, ticketStatus: null, taskStatus: null };
  }
  return {
    applied: true,
    reason: null,
    ticketStatus: outcome.ticket.status,
    taskStatus: outcome.task?.status ?? null,
  };
}

const LOCK = { mode: "pessimistic_write" } as const;

function isDuplicateKey(error: unknown): boolean {
  const driverError = (error as { driverError?: { code?: string } }).driverError;
  return driverError?.code === "ER_DUP_ENTRY";
}

async function storeEvent(em: EntityManager, event: FactoryEvent): Promise<StoredEvent | null> {
  try {
    await em.insert(EventEntity, {
      id: event.id,
      ticketId: event.ticketId,
      taskId: event.taskId,
      type: event.type,
      payload: event.payload,
    });
  } catch (error) {
    if (isDuplicateKey(error)) return null;
    throw error;
  }
  return em.findOneByOrFail(EventEntity, { id: event.id });
}

async function createTasks(em: EntityManager, ticketId: number, plan: Plan): Promise<Task[]> {
  const idBySeq = new Map<number, number>();
  const created: Task[] = [];
  for (const [index, planned] of plan.tasks.entries()) {
    const seq = index + 1;
    const task = await em.save(
      TaskEntity,
      em.create(TaskEntity, {
        ticketId,
        seq,
        title: planned.title,
        spec: planned.spec,
        dependsOn: planned.dependsOn.map((dep) => {
          const id = idBySeq.get(dep);
          if (id === undefined) throw new Error("Unknown dependency seq " + dep);
          return id;
        }),
        status: "queued",
        reworkCount: 0,
      }),
    );
    idBySeq.set(seq, task.id);
    created.push(task);
  }
  return created;
}

type TicketFlowEvent = Extract<FactoryEvent, { type: "ticket.picked" | "plan.ready" | "plan.failed" | "ticket.reopen" }>;
type TaskFlowEvent = Exclude<FactoryEvent, TicketFlowEvent>;

async function applyTicketEvent(
  em: EntityManager,
  ticket: Ticket,
  event: TicketFlowEvent,
  to: Ticket["status"],
): Promise<{ ticket: Ticket; changedTasks: Task[] }> {
  let changedTasks: Task[] = [];
  const patch: Partial<Ticket> = { status: to };
  if (event.type === "plan.ready") changedTasks = await createTasks(em, ticket.id, event.payload);
  if (event.type === "ticket.reopen") {
    await em.delete(TaskEntity, { ticketId: ticket.id });
    patch.completion = null;
  }
  await em.update(TicketEntity, { id: ticket.id }, patch);
  return { ticket: await em.findOneByOrFail(TicketEntity, { id: ticket.id }), changedTasks };
}

function resolveTaskStep(event: TaskFlowEvent, task: Task, reworkLimit: number): TaskStep | null {
  const rule = taskTransitions[event.type] as {
    from: readonly TaskStatus[];
    next(context: TaskContext, payload: unknown): TaskStep;
  };
  if (!rule.from.includes(task.status)) return null;
  return rule.next(
    { status: task.status, branch: task.branch, reworkCount: task.reworkCount, reworkLimit },
    event.payload,
  );
}

async function applyTaskStep(em: EntityManager, task: Task, step: TaskStep): Promise<Task> {
  const { result, ...fields } = step.patch;
  await em.update(TaskEntity, { id: task.id }, {
    ...fields,
    status: step.status,
    ...(result ? { result: { ...task.result, ...result } } : {}),
  });
  return em.findOneByOrFail(TaskEntity, { id: task.id });
}

async function rollUpTicket(
  em: EntityManager,
  ticket: Ticket,
): Promise<{ ticket: Ticket; stopped: Task[] }> {
  if (ticket.status !== "running") return { ticket, stopped: [] };
  const tasks = await em.find(TaskEntity, { where: { ticketId: ticket.id }, order: { seq: "ASC" } });
  const broken = tasks.some((task) => task.status === "reverted" || task.status === "failed");
  const finished = tasks.every((task) => task.status === "done");
  if (!broken && !finished) return { ticket, stopped: [] };

  const to = nextTicketStatus(ticket.status, broken ? "tasks.stopped" : "tasks.all_done");
  if (to === null) return { ticket, stopped: [] };

  let stopped: Task[] = [];
  const patch: Partial<Ticket> = { status: to };
  if (broken) {
    const open = tasks.filter((task) => !TERMINAL_TASK_STATUSES.includes(task.status));
    for (const task of open) {
      await em.update(TaskEntity, { id: task.id }, {
        status: "failed",
        lastFailure: "Stopped because another task of the ticket failed",
        cleanupPending: task.branch !== null,
      });
    }
    if (open.length > 0) stopped = await em.find(TaskEntity, { where: { id: In(open.map((task) => task.id)) } });
  } else {
    patch.completion = buildCompletion(tasks);
  }
  await em.update(TicketEntity, { id: ticket.id }, patch);
  return { ticket: await em.findOneByOrFail(TicketEntity, { id: ticket.id }), stopped };
}

export function applyEvent(deps: ApplyDeps, event: FactoryEvent): Promise<ApplyOutcome> {
  return deps.dataSource.transaction(async (em): Promise<ApplyOutcome> => {
    const ticket = await em.findOne(TicketEntity, { where: { id: event.ticketId }, lock: LOCK });
    if (!ticket) return { applied: false, reason: "unknown_ticket" };

    const task =
      event.taskId === null
        ? null
        : await em.findOne(TaskEntity, {
            where: { id: event.taskId, ticketId: event.ticketId },
            lock: LOCK,
          });
    if (event.taskId !== null && !task) return { applied: false, reason: "unknown_task" };

    if (await em.existsBy(EventEntity, { id: event.id })) return { applied: false, reason: "duplicate" };

    if (isTicketEvent(event.type)) {
      const to = nextTicketStatus(ticket.status, event.type);
      if (to === null) return { applied: false, reason: "invalid_transition" };
      if (event.type === "ticket.reopen" && (await em.existsBy(TaskEntity, { ticketId: ticket.id, cleanupPending: true }))) {
        return { applied: false, reason: "cleanup_pending" };
      }
      const stored = await storeEvent(em, event);
      if (!stored) return { applied: false, reason: "duplicate" };
      const result = await applyTicketEvent(em, ticket, event as TicketFlowEvent, to);
      return {
        applied: true,
        event: stored,
        ticket: result.ticket,
        task: null,
        changedTasks: result.changedTasks,
      };
    }

    if (!task) throw new Error("A task event reached the engine without a task");
    const step = resolveTaskStep(event as TaskFlowEvent, task, deps.reworkLimit);
    if (!step) return { applied: false, reason: "invalid_transition" };
    const stored = await storeEvent(em, event);
    if (!stored) return { applied: false, reason: "duplicate" };
    const updated = await applyTaskStep(em, task, step);
    const rolled = await rollUpTicket(em, ticket);
    return {
      applied: true,
      event: stored,
      ticket: rolled.ticket,
      task: updated,
      changedTasks: [updated, ...rolled.stopped],
    };
  });
}
