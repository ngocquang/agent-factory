import { getDataSource } from "../../../../src/db/data-source";
import { parseId, withErrors } from "../../../../src/http/respond";
import {
  deleteTicket,
  getTicket,
  updateTicket,
  updateTicketSchema,
} from "../../../../src/services/tickets";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = withErrors(async (_request: Request, { params }: Context) => {
  const id = parseId((await params).id);
  return Response.json(await getTicket(await getDataSource(), id));
});

export const PATCH = withErrors(async (request: Request, { params }: Context) => {
  const id = parseId((await params).id);
  const patch = updateTicketSchema.parse(await request.json());
  return Response.json(await updateTicket(await getDataSource(), id, patch));
});

export const DELETE = withErrors(async (_request: Request, { params }: Context) => {
  const id = parseId((await params).id);
  await deleteTicket(await getDataSource(), id);
  return new Response(null, { status: 204 });
});
