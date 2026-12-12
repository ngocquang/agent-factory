import type { DataSource } from "typeorm";
import { EventEntity, TaskEntity } from "../db/entities";
import type { StoredEvent, Task, Ticket } from "../domain/model";
import type { EventView, Overview, TaskView, TicketView } from "../domain/views";
import { getTicket, listTickets } from "./tickets";

export function toTicketView(ticket: Ticket): TicketView {
  return {
    id: ticket.id,
    title: ticket.title,
    body: ticket.body,
    status: ticket.status,
    completion: ticket.completion,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
  };
}

export function toTaskView(task: Task): TaskView {
  return {
    id: task.id,
    ticketId: task.ticketId,
    seq: task.seq,
    title: task.title,
    spec: task.spec,
    dependsOn: task.dependsOn,
    status: task.status,
    reworkCount: task.reworkCount,
    branch: task.branch,
    prNumber: task.prNumber,
    lastFailure: task.lastFailure,
    result: task.result,
    updatedAt: task.updatedAt.toISOString(),
  };
}

export function toEventView(event: StoredEvent): EventView {
  return {
    id: event.id,
    ticketId: event.ticketId,
    taskId: event.taskId,
    type: event.type,
    payload: event.payload,
    createdAt: event.createdAt.toISOString(),
  };
}

export async function loadOverview(dataSource: DataSource): Promise<Overview> {
  const [tickets, tasks] = await Promise.all([
    listTickets(dataSource),
    dataSource.getRepository(TaskEntity).find({ order: { ticketId: "ASC", seq: "ASC" } }),
  ]);
  return { tickets: tickets.map(toTicketView), tasks: tasks.map(toTaskView) };
}

export async function loadTasks(dataSource: DataSource, ticketId: number): Promise<TaskView[]> {
  await getTicket(dataSource, ticketId);
  const tasks = await dataSource.getRepository(TaskEntity).find({ where: { ticketId }, order: { seq: "ASC" } });
  return tasks.map(toTaskView);
}

export async function loadEvents(dataSource: DataSource, ticketId: number): Promise<EventView[]> {
  await getTicket(dataSource, ticketId);
  const events = await dataSource
    .getRepository(EventEntity)
    .find({ where: { ticketId }, order: { createdAt: "ASC" } });
  return events.map(toEventView);
}
