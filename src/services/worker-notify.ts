import { SIGNATURE_HEADER, sign } from "../lib/signature";

export async function notifyWorker(message: { type: "ticket.created"; ticketId: number }): Promise<void> {
  const url = process.env.WORKER_URL;
  const secret = process.env.WEBHOOK_SECRET;
  if (!url || !secret) return;
  const body = JSON.stringify(message);
  try {
    const response = await fetch(new URL("/webhooks", url), {
      method: "POST",
      headers: { "content-type": "application/json", [SIGNATURE_HEADER]: sign(secret, body) },
      body,
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) console.warn("Worker webhook answered " + response.status);
  } catch (error) {
    console.warn("Worker webhook failed: " + (error as Error).message);
  }
}
