import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const scripts = async (): Promise<Record<string, string>> =>
  JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).scripts;

describe("the Next.js app listens on loopback only", () => {
  it("binds dev and start to 127.0.0.1, because the ticket API has no login and a ticket runs Claude", async () => {
    const { dev, start } = await scripts();
    expect(dev).toMatch(/next dev -H 127\.0\.0\.1\b/);
    expect(start).toMatch(/next start -H 127\.0\.0\.1\b/);
  });
});
