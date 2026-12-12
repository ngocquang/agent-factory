import { describe, expect, it, vi } from "vitest";
import { preflight } from "../src/config/preflight";

function validEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-test",
    GITHUB_TOKEN: "github_pat_test",
    DATABASE_URL: "mysql://root:docker@127.0.0.1:3337/tutorial_factory",
    WEBHOOK_SECRET: "a-long-random-webhook-secret",
    APP_URL: "http://localhost:3000",
    WORKER_URL: "http://localhost:3100",
    APP_PORT: undefined,
    WORKER_PORT: undefined,
    FAKE_ADAPTERS: undefined,
    ...overrides,
  };
}

const github = (status: number) => vi.fn<typeof fetch>(async () => new Response("{}", { status }));
const whats = async (env: NodeJS.ProcessEnv, fetchFn = github(200)) => (await preflight(env, fetchFn)).map((problem) => problem.what);

describe("preflight", () => {
  it("passes a complete .env.local whose GitHub token can read the target repo", async () => {
    const fetchFn = github(200);
    expect(await preflight(validEnv(), fetchFn)).toEqual([]);
    expect(fetchFn).toHaveBeenCalledWith("https://api.github.com/repos/octo/demo", expect.anything());
  });

  it("lists every empty variable at once, so a new user fixes .env.local in one pass", async () => {
    const problems = await whats(validEnv({ CLAUDE_CODE_OAUTH_TOKEN: "", GITHUB_TOKEN: " ", WEBHOOK_SECRET: undefined }));
    expect(problems).toEqual([
      "WEBHOOK_SECRET is empty in .env.local.",
      "CLAUDE_CODE_OAUTH_TOKEN is empty in .env.local.",
      "GITHUB_TOKEN is empty in .env.local.",
    ]);
  });

  it("rejects the example webhook secret, because anyone who read .env.example could sign events", async () => {
    expect(await whats(validEnv({ WEBHOOK_SECRET: "change-me" }))).toEqual([
      expect.stringContaining("WEBHOOK_SECRET is the example value"),
    ]);
  });

  it("flags an APP_URL on another port than the app, because proxy.ts then answers 403 bad_host", async () => {
    expect(await whats(validEnv({ APP_PORT: "4000" }))).toEqual([expect.stringContaining("APP_URL uses port 3000")]);
  });

  it("rejects a classic GitHub token, because only a fine-grained token can be limited to one repo without Workflows", async () => {
    const fetchFn = github(200);
    expect(await whats(validEnv({ GITHUB_TOKEN: "ghp_classic" }), fetchFn)).toEqual([
      expect.stringContaining("not a fine-grained token"),
    ]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("rejects an Anthropic API key, because the worker passes only CLAUDE_CODE_OAUTH_TOKEN to the agent", async () => {
    expect(await whats(validEnv({ CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-api03-key" }))).toEqual([
      expect.stringContaining("holds an API key"),
    ]);
  });

  it("reports an expired token and a token without access to the repo as different problems", async () => {
    expect(await whats(validEnv(), github(401))).toEqual([expect.stringContaining("wrong or expired")]);
    expect(await whats(validEnv(), github(404))).toEqual(["GITHUB_TOKEN cannot read octo/demo."]);
  });

  it("reports a target path that is not a git repo", async () => {
    expect(await whats(validEnv({ FACTORY_TARGET_REPO: "/no/such/factory/repo" }))).toEqual([
      expect.stringContaining("Cannot read the origin remote"),
    ]);
  });

  it("needs no tokens and no network in fake mode", async () => {
    const fetchFn = github(500);
    expect(await preflight(validEnv({ FAKE_ADAPTERS: "1", CLAUDE_CODE_OAUTH_TOKEN: "", GITHUB_TOKEN: "" }), fetchFn)).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
