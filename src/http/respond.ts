import { ZodError } from "zod";
import { TicketNotEditableError, TicketNotFoundError } from "../services/tickets";

type Handler<A extends unknown[]> = (...args: A) => Promise<Response>;

export function withErrors<A extends unknown[]>(handler: Handler<A>): Handler<A> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      if (error instanceof ZodError) {
        return Response.json({ error: "invalid_input", issues: error.issues }, { status: 400 });
      }
      if (error instanceof SyntaxError) {
        return Response.json({ error: "invalid_json" }, { status: 400 });
      }
      if (error instanceof TicketNotFoundError) {
        return Response.json({ error: error.message }, { status: 404 });
      }
      if (error instanceof TicketNotEditableError) {
        return Response.json({ error: error.message }, { status: 409 });
      }
      throw error;
    }
  };
}

export function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new SyntaxError("Bad id");
  return id;
}
