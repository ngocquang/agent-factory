import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PROXY = fileURLToPath(new URL("../docker/egress/proxy.mjs", import.meta.url));
const SECRET = "a".repeat(64);
const EGRESS_PORT = 23128;
const RELAY_PORT = 23129;
const relay = "http://127.0.0.1:" + RELAY_PORT;

let proxy: ChildProcess;

beforeAll(async () => {
  proxy = spawn(process.execPath, [PROXY], {
    env: { ...process.env, EGRESS_PORT: String(EGRESS_PORT), RELAY_PORT: String(RELAY_PORT), FACTORY_CLAUDE_TOKEN: "sk-ant-oat01-real-token", FACTORY_RELAY_SECRET: SECRET },
  });
  let output = "";
  proxy.stdout?.on("data", (chunk: Buffer) => (output += chunk));
  while (!output.includes("relay listening")) await once(proxy.stdout!, "data");
});

afterAll(() => {
  proxy.kill();
});

const post = (path: string, headers: Record<string, string>) => fetch(relay + path, { method: "POST", headers, body: "{}" });

describe("the Claude relay in the egress proxy refuses callers without the session secret", () => {
  it("refuses a check container that has no secret, so repository code cannot spend the Claude plan", async () => {
    expect((await post("/v1/messages", {})).status).toBe(401);
  });

  it("refuses a wrong secret in either header Claude Code may send", async () => {
    expect((await post("/v1/messages", { authorization: "Bearer " + "b".repeat(64) })).status).toBe(401);
    expect((await post("/v1/messages", { "x-api-key": "b".repeat(64) })).status).toBe(401);
  });

  it("relays only the Messages API paths, so the token cannot reach other endpoints", async () => {
    expect((await post("/api/oauth/profile", { authorization: "Bearer " + SECRET })).status).toBe(404);
  });

  it("never echoes the real token back to the caller", async () => {
    const answer = await post("/v1/messages", { authorization: "Bearer wrong" });
    expect(await answer.text()).not.toContain("real-token");
  });
});
