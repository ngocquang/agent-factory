import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { POST } from "../app/api/webhooks/events/route";
import { GET as stream } from "../app/api/events/stream/route";
import { EventEntity } from "../src/db/entities";
import { SIGNATURE_HEADER, sign } from "../src/lib/signature";
import { getHub } from "../src/services/sse-hub";
import { handleWorkerWebhook } from "../worker/server";
import { addTicket, makeHarness, readTicket } from "./factory";

const SECRET = "test-secret";

function signedRequest(body: string, signature: string | null = sign(SECRET, body)): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (signature !== null) headers[SIGNATURE_HEADER] = signature;
  return new Request("http://test.local/api/webhooks/events", { method: "POST", headers, body });
}

const pickedBody = (ticketId: number, id = randomUUID()) =>
  JSON.stringify({ id, ticketId, taskId: null, type: "ticket.picked", payload: {} });

describe("POST /api/webhooks/events", () => {
  it("rejects a bad or missing signature and stores nothing", async () => {
    const harness = await makeHarness();
    const ticket = await addTicket(harness);
    const body = pickedBody(ticket.id);

    const wrong = await POST(signedRequest(body, sign("other-secret", body)));
    const missing = await POST(signedRequest(body, null));
    const tampered = await POST(signedRequest(pickedBody(ticket.id), sign(SECRET, body)));

    expect([wrong.status, missing.status, tampered.status]).toEqual([401, 401, 401]);
    expect(await harness.dataSource.getRepository(EventEntity).count()).toBe(0);
    expect((await readTicket(harness, ticket.id)).status).toBe("todo");
  });

  it("applies a signed event, publishes it to the SSE hub, and treats a replay as a no-op", async () => {
    const harness = await makeHarness();
    const ticket = await addTicket(harness);
    const received = vi.fn();
    const unsubscribe = getHub().subscribe(received);
    const body = pickedBody(ticket.id);

    const first = await POST(signedRequest(body));
    const replay = await POST(signedRequest(body));
    unsubscribe();

    expect(await first.json()).toMatchObject({ applied: true, ticketStatus: "planning" });
    expect(await replay.json()).toMatchObject({ applied: false, reason: "duplicate" });
    expect((await readTicket(harness, ticket.id)).status).toBe("planning");
    expect(received).toHaveBeenCalledTimes(1);
    expect(received.mock.calls[0]?.[0]).toMatchObject({
      kind: "event",
      event: { type: "ticket.picked", ticketId: ticket.id },
      ticket: { id: ticket.id, status: "planning" },
    });
  });

  it("still answers and reaches the other subscribers when one SSE subscriber throws", async () => {
    const harness = await makeHarness();
    const ticket = await addTicket(harness);
    const dead = getHub().subscribe(() => {
      throw new TypeError("Invalid state: Controller is already closed");
    });
    const received = vi.fn();
    const alive = getHub().subscribe(received);

    const response = await POST(signedRequest(pickedBody(ticket.id)));
    dead();
    alive();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ applied: true, ticketStatus: "planning" });
    expect(received).toHaveBeenCalledTimes(1);
  });

  it("answers 400 for an event that fails validation and 404 for an unknown ticket", async () => {
    await makeHarness();
    const invalid = JSON.stringify({ id: randomUUID(), ticketId: 1, taskId: null, type: "plan.failed", payload: {} });
    expect((await POST(signedRequest(invalid))).status).toBe(400);
    expect((await POST(signedRequest(pickedBody(424242)))).status).toBe(404);
  });
});

describe("GET /api/events/stream", () => {
  it("streams published events as server-sent events and unsubscribes when the client leaves", async () => {
    const harness = await makeHarness();
    const ticket = await addTicket(harness);
    const abort = new AbortController();
    const before = getHub().size;

    const response = stream(new Request("http://test.local/api/events/stream", { signal: abort.signal }));
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(getHub().size).toBe(before + 1);

    await POST(signedRequest(pickedBody(ticket.id)));

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (!text.includes("ticket.picked")) {
      const chunk = await reader.read();
      text += decoder.decode(chunk.value);
    }
    expect(text).toContain("data: ");
    abort.abort();
    expect(getHub().size).toBe(before);
  });

  it("lets a client cancel the stream and then disconnect without an error", async () => {
    const abort = new AbortController();
    const before = getHub().size;
    const response = stream(new Request("http://test.local/api/events/stream", { signal: abort.signal }));
    const reader = response.body!.getReader();
    await reader.read();

    await reader.cancel();
    abort.abort();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(getHub().size).toBe(before);
  });
});

describe("worker webhook", () => {
  it("wakes the orchestrator only for a correctly signed ticket.created message", () => {
    const onTicketCreated = vi.fn();
    const body = JSON.stringify({ type: "ticket.created", ticketId: 4 });

    const bad = handleWorkerWebhook({ secret: SECRET, body, signature: "nope", onTicketCreated });
    const missing = handleWorkerWebhook({ secret: SECRET, body, signature: null, onTicketCreated });
    expect([bad.status, missing.status]).toEqual([401, 401]);
    expect(onTicketCreated).not.toHaveBeenCalled();

    const good = handleWorkerWebhook({ secret: SECRET, body, signature: sign(SECRET, body), onTicketCreated });
    expect(good.status).toBe(202);
    expect(onTicketCreated).toHaveBeenCalledTimes(1);
  });
});
