import type { DataSource } from "typeorm";
import { loadConfig } from "../src/config/config";
import { TaskEntity, TicketEntity } from "../src/db/entities";
import type { Task, Ticket } from "../src/domain/model";
import { applyEvent, toEmitResult } from "../src/services/apply-event";
import { createTicket } from "../src/services/tickets";
import type { FakeAdapters, FakeOptions } from "../worker/adapters/fake";
import { createFakeAdapters } from "../worker/adapters/fake";
import { Orchestrator } from "../worker/orchestrator";
import type { Adapters } from "../worker/ports";
import { freshDatabase } from "./helpers";

export const config = loadConfig();

export interface Harness {
  dataSource: DataSource;
  fake: FakeAdapters;
  orchestrator: Orchestrator;
  deps: { dataSource: DataSource; reworkLimit: number };
}

export async function makeHarness(options: FakeOptions = {}, adapters?: Adapters): Promise<Harness> {
  const dataSource = await freshDatabase();
  const fake = createFakeAdapters(options);
  const deps = { dataSource, reworkLimit: config.reworkLimit };
  const orchestrator = new Orchestrator({
    dataSource,
    cleanupRetry: { maxAttempts: 3, baseDelayMs: 0 },
    config,
    adapters: adapters ?? fake,
    emit: async (event) => toEmitResult(await applyEvent(deps, event)),
  });
  return { dataSource, fake, orchestrator, deps };
}

export async function addTicket(harness: Harness, title = "Add search", body = "Add a search box"): Promise<Ticket> {
  return createTicket(harness.dataSource, { title, body });
}

export async function readTicket(harness: Harness, id: number): Promise<Ticket> {
  return harness.dataSource.getRepository(TicketEntity).findOneByOrFail({ id });
}

export async function readTasks(harness: Harness, ticketId: number): Promise<Task[]> {
  return harness.dataSource.getRepository(TaskEntity).find({ where: { ticketId }, order: { seq: "ASC" } });
}
