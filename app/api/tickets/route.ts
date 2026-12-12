import { getDataSource } from "../../../src/db/data-source";
import { withErrors } from "../../../src/http/respond";
import { createTicket, createTicketSchema, listTickets } from "../../../src/services/tickets";
import { notifyWorker } from "../../../src/services/worker-notify";

export const dynamic = "force-dynamic";

export const GET = withErrors(async () => {
  return Response.json(await listTickets(await getDataSource()));
});

export const POST = withErrors(async (request: Request) => {
  const input = createTicketSchema.parse(await request.json());
  const ticket = await createTicket(await getDataSource(), input);
  void notifyWorker({ type: "ticket.created", ticketId: ticket.id });
  return Response.json(ticket, { status: 201 });
});
