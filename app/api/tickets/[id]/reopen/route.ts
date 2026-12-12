import { randomUUID } from "node:crypto";
import { parseId, withErrors } from "../../../../../src/http/respond";
import { ingestEvent } from "../../../../../src/services/ingest";
import { notifyWorker } from "../../../../../src/services/worker-notify";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = withErrors(async (_request: Request, { params }: Context) => {
  const ticketId = parseId((await params).id);
  const outcome = await ingestEvent({
    id: randomUUID(),
    ticketId,
    taskId: null,
    type: "ticket.reopen",
    payload: {},
  });
  if (!outcome.applied) {
    const status = outcome.reason === "unknown_ticket" ? 404 : 409;
    return Response.json({ error: outcome.reason }, { status });
  }
  void notifyWorker({ type: "ticket.created", ticketId });
  return Response.json(outcome.ticket);
});
