import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkerServer } from "../worker/server";

const servers: ReturnType<typeof createWorkerServer>[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function start(onTicketCreated = vi.fn()) {
  const server = createWorkerServer({ secret: "s", onTicketCreated });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/webhooks";
}

describe("worker webhook server", () => {
  it("cuts off an unsigned oversized body before it fills memory", async () => {
    const onTicketCreated = vi.fn();
    const url = await start(onTicketCreated);
    const status = await fetch(url, { method: "POST", body: "x".repeat(200 * 1024) })
      .then((response) => response.status)
      .catch(() => "reset");
    expect([413, "reset"]).toContain(status);
    expect(onTicketCreated).not.toHaveBeenCalled();
  });
});
