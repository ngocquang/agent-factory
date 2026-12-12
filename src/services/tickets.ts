import type { DataSource } from "typeorm";
import { z } from "zod";
import { TicketEntity } from "../db/entities";
import { EDITABLE_TICKET_STATUSES } from "../domain/transitions";
import type { Ticket } from "../domain/model";

export class TicketNotFoundError extends Error {
  constructor(id: number) {
    super("Ticket " + id + " not found");
  }
}

export class TicketNotEditableError extends Error {
  constructor(id: number, status: string) {
    super("Ticket " + id + " is " + status + "; only a todo ticket can change");
  }
}

const TEXT_MAX_BYTES = 65535;

const ticketBody = z
  .string()
  .refine((body) => Buffer.byteLength(body, "utf8") <= TEXT_MAX_BYTES, {
    message: "The body must be at most " + TEXT_MAX_BYTES + " bytes in UTF-8",
  });

export const createTicketSchema = z.object({
  title: z.string().trim().min(1).max(255),
  body: ticketBody.default(""),
});

export const updateTicketSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    body: ticketBody,
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "Send a title or a body" });

export type CreateTicketInput = z.infer<typeof createTicketSchema>;
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;

export function createTicket(dataSource: DataSource, input: CreateTicketInput): Promise<Ticket> {
  const repository = dataSource.getRepository(TicketEntity);
  return repository.save(repository.create({ ...input, status: "todo", completion: null }));
}

export function listTickets(dataSource: DataSource): Promise<Ticket[]> {
  return dataSource.getRepository(TicketEntity).find({ order: { id: "DESC" } });
}

export async function getTicket(dataSource: DataSource, id: number): Promise<Ticket> {
  const ticket = await dataSource.getRepository(TicketEntity).findOneBy({ id });
  if (!ticket) throw new TicketNotFoundError(id);
  return ticket;
}

async function explainRefusal(dataSource: DataSource, id: number): Promise<Error> {
  const ticket = await dataSource.getRepository(TicketEntity).findOneBy({ id });
  return ticket ? new TicketNotEditableError(id, ticket.status) : new TicketNotFoundError(id);
}

export async function updateTicket(
  dataSource: DataSource,
  id: number,
  patch: UpdateTicketInput,
): Promise<Ticket> {
  const result = await dataSource
    .createQueryBuilder()
    .update(TicketEntity)
    .set(patch)
    .where("id = :id AND status IN (:...editable)", { id, editable: EDITABLE_TICKET_STATUSES })
    .execute();
  if (!result.affected) throw await explainRefusal(dataSource, id);
  return getTicket(dataSource, id);
}

export async function deleteTicket(dataSource: DataSource, id: number): Promise<void> {
  const result = await dataSource
    .createQueryBuilder()
    .delete()
    .from(TicketEntity)
    .where("id = :id AND status IN (:...editable)", { id, editable: EDITABLE_TICKET_STATUSES })
    .execute();
  if (!result.affected) throw await explainRefusal(dataSource, id);
}
