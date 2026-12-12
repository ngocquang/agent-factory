import { createServer } from "node:http";
import type { Server } from "node:http";
import { z } from "zod";
import { SIGNATURE_HEADER, verifySignature } from "../src/lib/signature";

const MAX_BODY_BYTES = 64 * 1024;

const messageSchema = z.object({ type: z.literal("ticket.created"), ticketId: z.number().int().positive() });

export function handleWorkerWebhook(input: {
  secret: string;
  body: string;
  signature: string | null;
  onTicketCreated: () => void;
}): { status: number; body: object } {
  if (!verifySignature(input.secret, input.body, input.signature)) {
    return { status: 401, body: { error: "bad_signature" } };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(input.body);
  } catch {
    return { status: 400, body: { error: "invalid_json" } };
  }
  if (!messageSchema.safeParse(raw).success) return { status: 400, body: { error: "invalid_message" } };
  input.onTicketCreated();
  return { status: 202, body: { accepted: true } };
}

export function createWorkerServer(options: { secret: string; onTicketCreated: () => void }): Server {
  const server = createServer((request, response) => {
    if (request.method !== "POST" || request.url !== "/webhooks") {
      response.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        response.writeHead(413, { connection: "close" }).end();
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      const header = request.headers[SIGNATURE_HEADER];
      const result = handleWorkerWebhook({
        secret: options.secret,
        body: Buffer.concat(chunks).toString("utf8"),
        signature: typeof header === "string" ? header : null,
        onTicketCreated: options.onTicketCreated,
      });
      response.writeHead(result.status, { "content-type": "application/json" }).end(JSON.stringify(result.body));
    });
  });
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  return server;
}
