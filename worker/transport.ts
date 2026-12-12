import type { FactoryEvent } from "../src/domain/events";
import { SIGNATURE_HEADER, sign } from "../src/lib/signature";
import type { EmitResult } from "../src/services/apply-event";

export type Emit = (event: FactoryEvent) => Promise<EmitResult>;

export function createHttpEmit(options: { appUrl: string; secret: string }): Emit {
  return async (event) => {
    const body = JSON.stringify(event);
    const response = await fetch(new URL("/api/webhooks/events", options.appUrl), {
      method: "POST",
      headers: { "content-type": "application/json", [SIGNATURE_HEADER]: sign(options.secret, body) },
      body,
    });
    if (!response.ok) {
      throw new Error("Webhook " + event.type + " failed with " + response.status + ": " + (await response.text()));
    }
    return (await response.json()) as EmitResult;
  };
}
