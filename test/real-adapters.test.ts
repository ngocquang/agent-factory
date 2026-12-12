import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ContainerResult, ContainerSpec } from "../worker/adapters/docker";
import { createFakeAdapters } from "../worker/adapters/fake";
import { AGENT_NETWORK, RELAY_URL, dockerRunArgs } from "../worker/adapters/docker";
import { createGitHubClient } from "../worker/adapters/github";
import { createRealAdapters } from "../worker/adapters/real";
import type { Adapters } from "../worker/ports";
import { TaskStoppedError } from "../worker/ports";
import { addTicket, makeHarness, readTicket } from "./factory";
import type { FakeGitHub, RepoPair } from "./real-fakes";
import {
  claudeResult,
  git,
  makeRepoPair,
  ok,
  startFakeGitHub,
  taskOf,
  testConfig,
  ticketOf,
  workspaceOf,
} from "./real-fakes";

const CLAUDE_TOKEN = "sk-ant-oat01-test-claude-token";
const GITHUB_TOKEN = "ghp_test_token_never_logged";
const RELAY_SECRET = "relay-secret-0123456789abcdef0123456789abcdef";
const active = async () => {};
const stopped = async () => {
  throw new TaskStoppedError(11);
};
const SLOW = 20_000;
const remoteHead = () => git(pair.root, "--git-dir", pair.remote, "rev-parse", "refs/heads/factory/ticket-7/task-1");

type Script = (spec: ContainerSpec) => Promise<ContainerResult> | ContainerResult;

let pair: RepoPair;
let github: FakeGitHub;
let runs: ContainerSpec[];
let script: Script;

function adapters(checks?: { name: string; cmd: string }[]): Adapters {
  return createRealAdapters({
    config: testConfig(pair, checks),
    dataDir: pair.dataDir,
    remoteUrl: pair.remote,
    githubToken: GITHUB_TOKEN,
    github: createGitHubClient({ repo: "octo/demo", token: GITHUB_TOKEN, apiUrl: github.url }),
    runContainer: async (spec) => {
      runs.push(spec);
      return script(spec);
    },
    relaySecret: RELAY_SECRET,
    secrets: [CLAUDE_TOKEN],
  });
}

async function agentEdits(spec: ContainerSpec, file: string, content: string, summary: string): Promise<ContainerResult> {
  await mkdir(dirname(join(workspaceOf(spec), file)), { recursive: true });
  await writeFile(join(workspaceOf(spec), file), content);
  return ok(claudeResult(summary));
}

beforeEach(async () => {
  pair = await makeRepoPair();
  github = await startFakeGitHub((branch) => git(pair.root, "--git-dir", pair.remote, "rev-parse", "refs/heads/" + branch));
  runs = [];
  script = () => ok(claudeResult("done"));
});

afterEach(async () => {
  await github.close();
});

describe("the planner", () => {
  it("turns 0-based dependsOn from Claude into the 1-based seq the plan event needs", async () => {
    script = () =>
      ok(
        claudeResult("", {
          tasks: [
            { title: "Add the model", spec: "Add a Todo type", dependsOn: [] },
            { title: "Add the view", spec: "Render todos", dependsOn: [0] },
          ],
        }),
      );

    const plan = await adapters().planner.plan(ticketOf());

    expect(plan).toEqual([
      { title: "Add the model", spec: "Add a Todo type", dependsOn: [] },
      { title: "Add the view", spec: "Render todos", dependsOn: [1] },
    ]);
    expect(runs[0]?.mounts.find((mount) => mount.container === "/workspace")?.readOnly).toBe(true);
    expect(runs[0]?.command).toContain("--tools");
    expect(runs[0]?.stdin).toContain("Greet in Vietnamese");
    expect(runs[0]?.pnpmStore).toBeUndefined();
  });

  it("reads a fenced JSON answer when Claude gives no structured output", async () => {
    script = () => ok(claudeResult('Here is the plan:\n```json\n[{"title":"One","spec":"Do it","dependsOn":[]}]\n```'));

    expect(await adapters().planner.plan(ticketOf())).toEqual([{ title: "One", spec: "Do it", dependsOn: [] }]);
  });

  it("fails the ticket when Claude returns a plan whose task depends on itself", async () => {
    script = () => ok(claudeResult("", { tasks: [{ title: "Loop", spec: "x", dependsOn: [0] }] }));
    const harness = await makeHarness({}, { ...createFakeAdapters(), planner: adapters().planner });
    const ticket = await addTicket(harness);

    await harness.orchestrator.runUntilIdle();

    expect((await readTicket(harness, ticket.id)).status).toBe("failed");
  });
});

describe("the agent runner", () => {
  it("pushes the branch and opens a PR on the first run, then reuses that PR on rework", async () => {
    script = (spec) => agentEdits(spec, "app.ts", "export const greeting = 'xin chao';\n", "Changed the greeting to xin chao.");
    const real = adapters();

    const first = await real.agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf(), failure: null });

    expect(first).toEqual({ prNumber: 100, summary: "Changed the greeting to xin chao." });
    expect(await pair.remoteFile("factory/ticket-7/task-1", "app.ts")).toContain("xin chao");
    expect(github.requests.filter((request) => request.method === "POST" && request.path.endsWith("/pulls"))).toHaveLength(1);

    script = (spec) => agentEdits(spec, "README.md", "# Demo\nxin chao\n", "Fixed the review finding.");
    const rework = await real.agent.run({ ensureActive: active,
      ticket: ticketOf(),
      task: taskOf({ reworkCount: 1, prNumber: 100 }),
      failure: "Review failed:\n- README does not mention the greeting",
    });

    expect(rework.prNumber).toBe(100);
    expect(github.requests.filter((request) => request.method === "POST" && request.path.endsWith("/pulls"))).toHaveLength(1);
    expect(runs[1]?.stdin).toContain("README does not mention the greeting");
    expect(await pair.remoteFile("factory/ticket-7/task-1", "README.md")).toContain("xin chao");
    expect(await pair.remoteFile("factory/ticket-7/task-1", "app.ts")).toContain("xin chao");
  });

  it("gives Claude only the relay secret, so neither the Claude token nor the GitHub token enters the container or the clone", async () => {
    script = (spec) => agentEdits(spec, "app.ts", "x\n", "ok");
    const real = adapters();
    await real.agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf(), failure: null });

    const spec = runs[0];
    expect(spec?.secretEnv).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: RELAY_SECRET });
    expect(spec?.env?.ANTHROPIC_BASE_URL).toBe(RELAY_URL);
    expect(JSON.stringify(spec)).not.toContain(CLAUDE_TOKEN);
    expect(spec?.pnpmStore).toBeUndefined();
    expect(JSON.stringify(spec)).not.toContain(GITHUB_TOKEN);
    const gitDir = spec?.mounts.find((mount) => mount.container !== "/workspace");
    expect(gitDir?.readOnly).toBe(true);
    expect(await readFile(join(gitDir?.host ?? "", "config"), "utf8")).not.toContain("ghp_test");
  });

  it("fails the run when Claude changes nothing", async () => {
    await expect(adapters().agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf(), failure: null })).rejects.toThrow(/no change/);
  });

  it("fails the run when the container times out", async () => {
    script = () => ({ exitCode: 137, stdout: "", stderr: "", timedOut: true });
    await expect(adapters().agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf(), failure: null })).rejects.toThrow(/timed out/);
  });
});

describe("what the agent runner refuses to push", () => {
  async function refused(file: string, content: string, reason: RegExp) {
    script = (spec) => agentEdits(spec, file, content, "done");
    await expect(adapters().agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf(), failure: null })).rejects.toThrow(reason);
    expect(await pair.remoteHas("factory/ticket-7/task-1")).toBe(false);
    expect(github.requests.some((request) => request.method === "POST")).toBe(false);
  }

  it("refuses a change that carries the Claude token, so a prompt-injected agent cannot publish it", async () => {
    await refused("leak.txt", "token=" + CLAUDE_TOKEN + "\n", /secret value/);
  });

  it("refuses a change that carries the GitHub token in base64", async () => {
    await refused("leak.txt", Buffer.from(GITHUB_TOKEN).toString("base64") + "\n", /secret value/);
  });

  it("refuses a change to CI config, so the agent cannot rewrite what checks its own work", async () => {
    await refused(".github/workflows/ci.yml", "on: push\n", /CI config.*\.github\/workflows\/ci\.yml/);
  });

  it("refuses CI config under a path that git would quote, so odd names cannot slip past the deny-list", async () => {
    await refused(".github/workflows/ci\tbuild.yml", "on: push\n", /CI config/);
  });

  it("refuses CI config under a non-ASCII path", async () => {
    await refused(".github/wörkflows/ci.yml", "on: push\n", /CI config/);
  });

  it("refuses a branch whose history adds and then removes CI config, since the push would publish that commit", async () => {
    await refused(".github/workflows/ci.yml", "on: push\n", /CI config/);
    script = async (spec) => {
      await rm(join(workspaceOf(spec), ".github"), { recursive: true, force: true });
      return agentEdits(spec, "app.ts", "export const greeting = 'xin chao';\n", "done");
    };

    await expect(
      adapters().agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf({ reworkCount: 1 }), failure: "Review failed:\n- x" }),
    ).rejects.toThrow(/CI config.*\.github\/workflows\/ci\.yml/);
    expect(await pair.remoteHas("factory/ticket-7/task-1")).toBe(false);
  });

  it("refuses CI config whatever the case of the directory name", async () => {
    await refused(".GitHub/workflows/ci.yml", "on: push\n", /CI config/);
  });

  it("refuses the token hidden in base64 at an offset that is not a multiple of three bytes", async () => {
    await refused("blob.txt", Buffer.from("a" + CLAUDE_TOKEN + "zz").toString("base64") + "\n", /secret value/);
  });

  it("refuses the token split across two lines", async () => {
    await refused("split.txt", CLAUDE_TOKEN.slice(0, 10) + "\n" + CLAUDE_TOKEN.slice(10) + "\n", /secret value/);
  });
});

describe("the reviewer", () => {
  it("redacts secrets from findings before they reach the PR comment and the rework prompt", async () => {
    const real = adapters();
    script = (spec) => agentEdits(spec, "app.ts", "x\n", "done");
    const { prNumber } = await real.agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf(), failure: null });
    script = () => ok(claudeResult("", { verdict: "fail", findings: ["app.ts prints " + CLAUDE_TOKEN] }));

    const verdict = await real.reviewer.review({ ticket: ticketOf(), task: taskOf({ status: "in_review", prNumber }) });

    expect(verdict).toEqual({ verdict: "fail", failure: "Review failed:\n- app.ts prints ***" });
    const comment = github.requests.find((request) => request.path.endsWith("/issues/100/comments"));
    expect(JSON.stringify(comment?.body)).toContain("app.ts prints ***");
    expect(JSON.stringify(github.requests)).not.toContain(CLAUDE_TOKEN);
    expect(runs.at(-1)?.mounts.find((mount) => mount.container === "/workspace")?.readOnly).toBe(true);
    expect(runs.at(-1)?.pnpmStore).toBeUndefined();
  });
});

describe("the CI runner", () => {
  const checks = [
    { name: "lint", cmd: "pnpm lint" },
    { name: "test", cmd: "pnpm test" },
  ];

  async function openTask(real: Adapters) {
    script = (spec) => agentEdits(spec, "app.ts", "export const greeting = 'xin chao';\n", "done");
    const { prNumber } = await real.agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf(), failure: null });
    return taskOf({ status: "in_ci", prNumber });
  }

  it("reports a rebase conflict with the conflicting files, and the rework puts conflict markers in front of Claude", async () => {
    const real = adapters(checks);
    const task = await openTask(real);
    await pair.pushToMain("app.ts", "export const greeting = 'bonjour';\n", "main changed the greeting");

    const outcome = await real.ci.run({ ensureActive: active, task, checks });

    expect(outcome).toEqual({ kind: "conflict", failure: "Rebase onto origin/main conflicts in: app.ts" });

    let seen = "";
    script = async (spec) => {
      seen = await readFile(join(workspaceOf(spec), "app.ts"), "utf8");
      return agentEdits(spec, "app.ts", "export const greeting = 'xin chao, bonjour';\n", "Resolved the conflict.");
    };
    await real.agent.run({ ensureActive: active, ticket: ticketOf(), task: { ...task, status: "coding", reworkCount: 1 }, failure: outcome.kind === "conflict" ? outcome.failure : null });

    expect(seen).toContain("<<<<<<<");
    expect(runs.at(-1)?.stdin).toContain("- app.ts");
    script = () => ok();
    expect((await real.ci.run({ ensureActive: active, task, checks })).kind).toBe("passed");
  });

  it("rebases onto the new base, pushes it, runs every check, and collects each result with the failing output", async () => {
    const real = adapters(checks);
    const task = await openTask(real);
    await pair.pushToMain("README.md", "# Demo\nnew base line\n", "main moved");
    script = (spec) => {
      const cmd = spec.command.join(" ");
      if (cmd.includes("pnpm test")) return { exitCode: 1, stdout: "FAIL app.test.ts\nexpected hello", stderr: "", timedOut: false };
      return ok();
    };

    const outcome = await real.ci.run({ ensureActive: active, task, checks });

    expect(outcome.kind).toBe("failed");
    if (outcome.kind !== "failed") return;
    expect(outcome.checks).toEqual([
      { name: "lint", ok: true },
      { name: "test", ok: false },
    ]);
    expect(outcome.failure).toContain("expected hello");
    expect(runs.slice(-3).map((spec) => spec.command.at(-1))).toEqual(["pnpm install --frozen-lockfile", "pnpm lint", "pnpm test"]);
    expect(runs.slice(-3).every((spec) => spec.secretEnv === undefined)).toBe(true);
    expect(runs.slice(-3).map((spec) => spec.pnpmStore)).toEqual(["rw", "ro", "ro"]);
    expect(await pair.remoteFile("factory/ticket-7/task-1", "README.md")).toContain("new base line");
    const head = await git(pair.root, "--git-dir", pair.remote, "rev-parse", "refs/heads/factory/ticket-7/task-1");
    expect(github.statuses.filter((status) => status.sha === head).map((status) => status.state)).toEqual(["failure", "pending"]);
  });

  it("does not push the rebased head of a task that stopped while CI ran", async () => {
    const real = adapters(checks);
    const task = await openTask(real);
    const before = await remoteHead();
    await pair.pushToMain("README.md", "# Demo\nmain moved\n", "main moved");

    await expect(real.ci.run({ ensureActive: stopped, task, checks })).rejects.toBeInstanceOf(TaskStoppedError);
    expect(await remoteHead()).toBe(before);
  }, SLOW);

  it("fails every run when pnpm install fails", async () => {
    const real = adapters(checks);
    const task = await openTask(real);
    script = () => ({ exitCode: 1, stdout: "ERR_PNPM_OUTDATED_LOCKFILE", stderr: "", timedOut: false });

    const outcome = await real.ci.run({ ensureActive: active, task, checks });

    expect(outcome).toMatchObject({ kind: "failed", checks: [{ name: "install", ok: false }] });
    expect(outcome.kind === "failed" && outcome.failure).toContain("ERR_PNPM_OUTDATED_LOCKFILE");
  });
});

describe("GitHub merge and close", () => {
  it("squash-merges the tested head, deletes the branch, and is safe to call again", async () => {
    const real = adapters();
    script = (spec) => agentEdits(spec, "app.ts", "x\n", "done");
    const { prNumber } = await real.agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf(), failure: null });
    script = () => ok();
    await real.ci.run({ ensureActive: active, task: taskOf({ prNumber }), checks: [{ name: "lint", cmd: "pnpm lint" }] });
    const head = await git(pair.root, "--git-dir", pair.remote, "rev-parse", "refs/heads/factory/ticket-7/task-1");

    expect(await real.github.merge({ ensureActive: active, prNumber })).toEqual({ kind: "merged", mergeSha: "squash-100" });
    expect(await real.github.merge({ ensureActive: active, prNumber })).toEqual({ kind: "merged", mergeSha: "squash-100" });

    const merges = github.requests.filter((request) => request.method === "PUT");
    expect(merges).toEqual([{ method: "PUT", path: "/repos/octo/demo/pulls/100/merge", body: { merge_method: "squash", sha: head } }]);
    expect(github.requests.some((request) => request.method === "DELETE" && request.path.endsWith("/git/refs/heads/factory/ticket-7/task-1"))).toBe(true);
  });

  function mergeLandsOnMain(): void {
    github.onMerge = async () => {
      await pair.pushToMain("app.ts", "merged\n", "squash of PR 100");
      return null;
    };
  }

  async function sourceMain(): Promise<string> {
    return git(pair.source, "rev-parse", "refs/heads/main");
  }

  async function remoteMain(): Promise<string> {
    return git(pair.root, "--git-dir", pair.remote, "rev-parse", "refs/heads/main");
  }

  it("fast-forwards main of the local target repo after the merge, so the dev server there shows the change", async () => {
    const real = adapters();
    const prNumber = await greenPr(real);
    mergeLandsOnMain();

    expect((await real.github.merge({ ensureActive: active, prNumber })).kind).toBe("merged");

    expect(await sourceMain()).toBe(await remoteMain());
    expect(await readFile(join(pair.source, "app.ts"), "utf8")).toBe("merged\n");
  }, SLOW);

  it("moves only the main ref when the local target repo has another branch checked out", async () => {
    const real = adapters();
    const prNumber = await greenPr(real);
    mergeLandsOnMain();
    await git(pair.source, "checkout", "--quiet", "-b", "wip");

    await real.github.merge({ ensureActive: active, prNumber });

    expect(await git(pair.source, "symbolic-ref", "--short", "HEAD")).toBe("wip");
    expect(await sourceMain()).toBe(await remoteMain());
    expect(await readFile(join(pair.source, "app.ts"), "utf8")).toContain("hello");
  }, SLOW);

  it("keeps local commits and still reports the merge when local main has diverged", async () => {
    const real = adapters();
    const prNumber = await greenPr(real);
    mergeLandsOnMain();
    await writeFile(join(pair.source, "notes.md"), "local work\n");
    await git(pair.source, "add", "-A");
    await git(pair.source, "commit", "--quiet", "-m", "local work");
    const local = await sourceMain();

    expect((await real.github.merge({ ensureActive: active, prNumber })).kind).toBe("merged");

    expect(await sourceMain()).toBe(local);
  }, SLOW);

  it("does not touch uncommitted edits in the local target repo", async () => {
    const real = adapters();
    const prNumber = await greenPr(real);
    mergeLandsOnMain();
    await writeFile(join(pair.source, "app.ts"), "my edit\n");

    expect((await real.github.merge({ ensureActive: active, prNumber })).kind).toBe("merged");

    expect(await readFile(join(pair.source, "app.ts"), "utf8")).toBe("my edit\n");
  }, SLOW);

  async function greenPr(real: Adapters): Promise<number> {
    script = (spec) => agentEdits(spec, "app.ts", "x\n", "done");
    const { prNumber } = await real.agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf(), failure: null });
    script = () => ok();
    await real.ci.run({ ensureActive: active, task: taskOf({ prNumber }), checks: [{ name: "lint", cmd: "pnpm lint" }] });
    return prNumber;
  }

  it("does not merge a green head that lacks the latest base, so main never gets an untested combination", async () => {
    const real = adapters();
    const prNumber = await greenPr(real);
    await pair.pushToMain("README.md", "# Demo\nmain moved after CI\n", "main moved");

    const outcome = await real.github.merge({ ensureActive: active, prNumber });

    expect(outcome.kind).toBe("stale");
    expect(github.requests.some((request) => request.method === "PUT")).toBe(false);
    expect(github.pulls[0]?.state).toBe("open");
  }, SLOW);

  it("reads a 405 as stale when the base moved during the merge", async () => {
    const real = adapters();
    const prNumber = await greenPr(real);
    github.onMerge = async () => {
      await pair.pushToMain("README.md", "# Demo\nraced the merge\n", "main moved during the merge");
      return 405;
    };

    expect((await real.github.merge({ ensureActive: active, prNumber })).kind).toBe("stale");
    expect(github.pulls[0]?.merged).toBe(false);
  }, SLOW);

  it("fails on a 405 that a rebase cannot fix, so the task does not loop through CI forever", async () => {
    const real = adapters();
    const prNumber = await greenPr(real);
    github.onMerge = async () => 405;

    await expect(real.github.merge({ ensureActive: active, prNumber })).rejects.toThrow(/405/);
  }, SLOW);

  it("does not merge a green PR whose task stopped after CI", async () => {
    const real = adapters();
    const prNumber = await greenPr(real);

    await expect(real.github.merge({ ensureActive: stopped, prNumber })).rejects.toBeInstanceOf(TaskStoppedError);
    expect(github.requests.some((request) => request.method === "PUT")).toBe(false);
  }, SLOW);

  it("refuses to merge a head without a green factory CI status", async () => {
    const real = adapters();
    script = (spec) => agentEdits(spec, "app.ts", "x\n", "done");
    const { prNumber } = await real.agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf(), failure: null });

    await expect(real.github.merge({ ensureActive: active, prNumber })).rejects.toThrow(/no green factory CI status/);
    expect(github.requests.some((request) => request.method === "PUT")).toBe(false);
  });

  it("closes the PR and deletes its branch on revert", async () => {
    const real = adapters();
    script = (spec) => agentEdits(spec, "app.ts", "x\n", "done");
    const { prNumber } = await real.agent.run({ ensureActive: active, ticket: ticketOf(), task: taskOf(), failure: null });

    await real.github.closePr({ prNumber, branch: "factory/ticket-7/task-1" });
    await real.github.closePr({ prNumber, branch: "factory/ticket-7/task-1" });

    expect(github.pulls[0]?.state).toBe("closed");
    expect(github.requests.filter((request) => request.method === "PATCH")).toHaveLength(1);
  });
});

describe("the agent container", () => {
  it("joins only the internal network, has no DNS of its own, and mounts read-only where asked", () => {
    const args = dockerRunArgs("x", {
      label: "review",
      mounts: [{ host: "/data/repo", container: "/workspace", readOnly: true }],
      workdir: "/workspace",
      command: ["claude", "-p"],
      timeoutMs: 1000,
      secretEnv: { CLAUDE_CODE_OAUTH_TOKEN: RELAY_SECRET },
    });
    const joined = args.join(" ");

    expect(joined).toContain("--network " + AGENT_NETWORK);
    expect(joined).toContain("--dns 127.0.0.1");
    expect(joined).toContain("--volume /data/repo:/workspace:ro");
    expect(args).toContain("CLAUDE_CODE_OAUTH_TOKEN");
    expect(joined).not.toMatch(/CLAUDE_CODE_OAUTH_TOKEN=/);
    expect(joined).not.toContain(RELAY_SECRET);
    expect(joined).toContain("NO_PROXY=localhost,127.0.0.1,agent-factory-egress");
    expect(joined).not.toContain("pnpm-store");
  });

  it("mounts the shared pnpm store only where asked, and read-only unless it installs", () => {
    const spec = { label: "ci", mounts: [], workdir: "/workspace", command: ["true"], timeoutMs: 1000 };
    expect(dockerRunArgs("x", { ...spec, pnpmStore: "rw" }).join(" ")).toMatch(/pnpm-store:\/pnpm-store(?!:ro)/);
    expect(dockerRunArgs("x", { ...spec, pnpmStore: "rw" })).toContain("pnpm_config_store_dir=/pnpm-store");
    expect(dockerRunArgs("x", { ...spec, pnpmStore: "ro" }).join(" ")).toContain(":/pnpm-store:ro");
  });
});

describe("the completion summary", () => {
  it("carries Claude's summary of each task into the done ticket", async () => {
    const withSummary = await makeHarness({}, {
      ...createFakeAdapters(),
      agent: { run: async ({ task }) => ({ prNumber: 1000 + task.id, summary: "Did " + task.title }) },
    });
    const ticket = await addTicket(withSummary);

    await withSummary.orchestrator.runUntilIdle();

    const done = await readTicket(withSummary, ticket.id);
    expect(done.status).toBe("done");
    expect(done.completion?.summary).toContain("Did Add search (part 1)");
    expect(done.completion?.tasks.map((task) => task.summary)).toEqual(["Did Add search (part 1)", "Did Add search (part 2)"]);
  });
});
