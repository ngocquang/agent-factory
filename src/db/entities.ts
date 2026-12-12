import { EntitySchema } from "typeorm";
import type { StoredEvent, Task, Ticket } from "../domain/model";

export const TicketEntity = new EntitySchema<Ticket>({
  name: "Ticket",
  tableName: "tickets",
  columns: {
    id: { type: "int", primary: true, generated: "increment" },
    title: { type: "varchar", length: 255 },
    body: { type: "text" },
    status: { type: "varchar", length: 16, default: "todo" },
    completion: { type: "json", nullable: true },
    createdAt: { type: "datetime", precision: 3, createDate: true },
    updatedAt: { type: "datetime", precision: 3, updateDate: true },
  },
});

export const TaskEntity = new EntitySchema<Task>({
  name: "Task",
  tableName: "tasks",
  columns: {
    id: { type: "int", primary: true, generated: "increment" },
    ticketId: { type: "int" },
    seq: { type: "int" },
    title: { type: "varchar", length: 255 },
    spec: { type: "text" },
    dependsOn: { type: "json" },
    status: { type: "varchar", length: 16, default: "queued" },
    reworkCount: { type: "int", default: 0 },
    branch: { type: "varchar", length: 255, nullable: true },
    prNumber: { type: "int", nullable: true },
    lastFailure: { type: "text", nullable: true },
    result: { type: "json", nullable: true },
    cleanupPending: { type: "boolean", default: false },
    createdAt: { type: "datetime", precision: 3, createDate: true },
    updatedAt: { type: "datetime", precision: 3, updateDate: true },
  },
});

export const EventEntity = new EntitySchema<StoredEvent>({
  name: "Event",
  tableName: "events",
  columns: {
    id: { type: "varchar", length: 36, primary: true },
    ticketId: { type: "int" },
    taskId: { type: "int", nullable: true },
    type: { type: "varchar", length: 64 },
    payload: { type: "json" },
    createdAt: { type: "datetime", precision: 3, createDate: true },
  },
});

export const entities = [TicketEntity, TaskEntity, EventEntity];
