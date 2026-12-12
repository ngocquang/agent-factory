import { z } from "zod";

const checkResult = z.object({ name: z.string().min(1), ok: z.boolean() });
const empty = z.object({});
const failure = z.object({ failure: z.string().min(1) });

const planTask = z.object({
  title: z.string().min(1),
  spec: z.string().min(1),
  dependsOn: z.array(z.number().int().positive()).default([]),
});

export const planSchema = z
  .object({ tasks: z.array(planTask).min(1) })
  .superRefine((plan, ctx) => {
    plan.tasks.forEach((task, index) => {
      const seq = index + 1;
      for (const dep of task.dependsOn) {
        if (dep >= seq) {
          ctx.addIssue({
            code: "custom",
            message: "task " + seq + " depends on seq " + dep + ", which is not an earlier task",
            path: ["tasks", index, "dependsOn"],
          });
        }
      }
    });
  });
export type Plan = z.infer<typeof planSchema>;

export const payloadSchemas = {
  "ticket.picked": empty,
  "plan.ready": planSchema,
  "plan.failed": failure,
  "ticket.reopen": empty,
  "agent.dispatch": z.object({ branch: z.string().min(1) }),
  "change.ready": z.object({ prNumber: z.number().int().positive(), summary: z.string().max(4000).optional() }),
  "review.passed": empty,
  "review.failed": failure,
  "ci.passed": z.object({ checks: z.array(checkResult) }),
  "ci.failed": z.object({ failure: z.string().min(1), checks: z.array(checkResult).default([]) }),
  "rebase.conflict": failure,
  "agent.rework": empty,
  "pr.merged": z.object({ mergeSha: z.string().min(1) }),
  "base.moved": z.object({ reason: z.string().min(1) }),
  "agent.failed": failure,
  "cleanup.done": z.object({ failure: z.string().min(1).optional() }),
} as const;

export type EventType = keyof typeof payloadSchemas;
export type EventPayload<T extends EventType> = z.infer<(typeof payloadSchemas)[T]>;

export const EVENT_TYPES = Object.keys(payloadSchemas) as EventType[];

export const TICKET_EVENT_TYPES = [
  "ticket.picked",
  "plan.ready",
  "plan.failed",
  "ticket.reopen",
] as const satisfies readonly EventType[];
export type TicketEventType = (typeof TICKET_EVENT_TYPES)[number];
export type TaskEventType = Exclude<EventType, TicketEventType>;

export function isTicketEvent(type: EventType): type is TicketEventType {
  return (TICKET_EVENT_TYPES as readonly EventType[]).includes(type);
}

export type FactoryEvent = {
  [T in EventType]: {
    id: string;
    ticketId: number;
    taskId: number | null;
    type: T;
    payload: EventPayload<T>;
  };
}[EventType];

const envelope = z.object({
  id: z.uuid(),
  ticketId: z.number().int().positive(),
  taskId: z.number().int().positive().nullish(),
  type: z.enum(EVENT_TYPES as [EventType, ...EventType[]]),
  payload: z.unknown().optional(),
});

export type ParsedEvent = { ok: true; event: FactoryEvent } | { ok: false; error: string };

export function parseEvent(raw: unknown): ParsedEvent {
  const head = envelope.safeParse(raw);
  if (!head.success) return { ok: false, error: z.prettifyError(head.error) };
  const { id, ticketId, type } = head.data;
  const taskId = head.data.taskId ?? null;
  if (isTicketEvent(type) && taskId !== null) {
    return { ok: false, error: type + " must not carry a taskId" };
  }
  if (!isTicketEvent(type) && taskId === null) {
    return { ok: false, error: type + " needs a taskId" };
  }
  const payload = payloadSchemas[type].safeParse(head.data.payload ?? {});
  if (!payload.success) return { ok: false, error: z.prettifyError(payload.error) };
  return { ok: true, event: { id, ticketId, taskId, type, payload: payload.data } as FactoryEvent };
}
