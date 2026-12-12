import { parseEvent } from "../../../../src/domain/events";
import { SIGNATURE_HEADER, verifySignature } from "../../../../src/lib/signature";
import { requireEnv } from "../../../../src/lib/env";
import { toEmitResult } from "../../../../src/services/apply-event";
import { ingestEvent } from "../../../../src/services/ingest";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const body = await request.text();
  if (!verifySignature(requireEnv("WEBHOOK_SECRET"), body, request.headers.get(SIGNATURE_HEADER))) {
    return Response.json({ error: "bad_signature" }, { status: 401 });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = parseEvent(raw);
  if (!parsed.ok) return Response.json({ error: "invalid_event", detail: parsed.error }, { status: 400 });
  const outcome = await ingestEvent(parsed.event);
  const status = !outcome.applied && (outcome.reason === "unknown_ticket" || outcome.reason === "unknown_task") ? 404 : 200;
  return Response.json(toEmitResult(outcome), { status });
}
