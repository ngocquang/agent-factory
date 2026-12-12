import { randomUUID } from "node:crypto";
import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyEvent } from "../src/services/apply-event";
import type { ContainerResult, ContainerSpec } from "../worker/adapters/docker";
import { createFakeAdapters } from "../worker/adapters/fake";
import { createGitHubClient } from "../worker/adapters/github";
import { createRealAdapters } from "../worker/adapters/real";
import { workspaceKey } from "../worker/adapters/workspace";
import type { Adapters } from "../worker/ports";
import type { Harness } from "./factory";
import { addTicket, makeHarness, readTasks, readTicket } from "./factory";
import type { FakeGitHub, RepoPair } from "./real-fakes";
import { claudeResult, git, makeRepoPair, ok, startFakeGitHub, testConfig, workspaceOf } from "./real-fakes";

const SLOW = 20_000;

let pair: RepoPair;
let github: FakeGitHub;

beforeEach(async () => {
  pair = await makeRepoPair();
  github = await startFakeGitHub((branch) => git(pair.root, "--git-dir", pair.remote, "rev-parse", "refs/heads/" + branch));
});

afterEach(async () => {
  await github.close();
});

function realAdapters(script: (spec: ContainerSpec) => Promise<ContainerResult>): Adapters {
  return createRealAdapters({
    config: testConfig(pair),
    dataDir: pair.dataDir,
    remoteUrl: pair.remote,
    githubToken: "ghp_cleanup_test",
    github: createGitHubClient({ repo: "octo/demo", token: "ghp_cleanup_test", apiUrl: github.url }),
    runContainer: script,
    relaySecret: "relay-secret-for-cleanup-tests",
  });
}

async function agentEdits(spec: ContainerSpec): Promise<ContainerResult> {
  await writeFile(join(workspaceOf(spec), "app.ts"), "export const greeting = 'xin chao';\n");
  return ok(claudeResult("Changed the greeting."));
}

async function workspaceExists(branch: string): Promise<boolean> {
  return access(join(pair.dataDir, "workspaces", workspaceKey(branch))).then(
    () => true,
    () => false,
  );
}

function deletedOnGitHub(branch: string): boolean {
  return github.requests.some((request) => request.method === "DELETE" && request.path.endsWith("/git/refs/heads/" + branch));
}

async function waitFor(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("waitFor gave up");
}

async function runUntilFailed(harness: Harness, ticketId: number): Promise<void> {
  await waitFor(async () => {
    await harness.orchestrator.tick();
    await harness.orchestrator.settle();
    return (await readTicket(harness, ticketId)).status === "failed";
  });
}

function reopen(harness: Harness, ticketId: number) {
  return applyEvent(harness.deps, { id: randomUUID(), ticketId, taskId: null, type: "ticket.reopen", payload: {} });
}

describe("closing the PRs of a failed ticket", () => {
  it("closes the PR and deletes the branch of a task that fails after it opened one, and retries a close that failed", async () => {
    const real = realAdapters(agentEdits);
    let closeCalls = 0;
    const harness = await makeHarness({}, {
      ...createFakeAdapters({ plan: () => [{ title: "Greet", spec: "Say xin chao" }] }),
      agent: real.agent,
      reviewer: {
        review: async () => {
          throw new Error("reviewer crashed");
        },
      },
      github: {
        ...real.github,
        closePr: async (input) => {
          closeCalls += 1;
          if (closeCalls === 1) throw new Error("GitHub is down");
          await real.github.closePr(input);
        },
      },
    });
    const ticket = await addTicket(harness);

    await harness.orchestrator.runUntilIdle();

    const [task] = await readTasks(harness, ticket.id);
    expect((await readTicket(harness, ticket.id)).status).toBe("failed");
    expect(task).toMatchObject({ status: "failed", lastFailure: "reviewer crashed", cleanupPending: false });
    expect(closeCalls).toBe(2);
    expect(github.pulls.map((pr) => pr.state)).toEqual(["closed"]);
    expect(deletedOnGitHub(task?.branch ?? "")).toBe(true);
    expect(await workspaceExists(task?.branch ?? "")).toBe(false);
  }, SLOW);

  it("does not let a task that the ticket stopped mid-run push its branch or open a PR", async () => {
    let harness: Harness | undefined;
    let ticketId = 0;
    const slowStopped = async () => (await readTasks(harness!, ticketId))[1]?.status === "failed";
    const real = realAdapters(async (spec) => {
      if (spec.stdin?.includes("TASK-BREAKS")) return { exitCode: 1, stdout: "", stderr: "boom", timedOut: false };
      await waitFor(slowStopped);
      return agentEdits(spec);
    });
    harness = await makeHarness({}, {
      ...createFakeAdapters({
        plan: () => [
          { title: "Breaks", spec: "TASK-BREAKS" },
          { title: "Slow", spec: "TASK-SLOW" },
        ],
      }),
      agent: real.agent,
      github: real.github,
    });
    ticketId = (await addTicket(harness)).id;

    await harness.orchestrator.runUntilIdle();

    const [broken, slow] = await readTasks(harness, ticketId);
    expect(broken?.status).toBe("failed");
    expect(slow).toMatchObject({
      status: "failed",
      lastFailure: "Stopped because another task of the ticket failed",
      cleanupPending: false,
    });
    expect(github.pulls).toEqual([]);
    expect(await pair.remoteHas(slow?.branch ?? "")).toBe(false);
    expect(await workspaceExists(slow?.branch ?? "")).toBe(false);
  }, SLOW);

  it("refuses to reopen a ticket until its PRs are closed, and the rerun works on a branch of its own", async () => {
    const real = realAdapters(agentEdits);
    let githubDown = true;
    let reviews = 0;
    const harness = await makeHarness({}, {
      ...createFakeAdapters({ plan: () => [{ title: "Greet", spec: "Say xin chao" }] }),
      agent: real.agent,
      reviewer: {
        review: async () => {
          reviews += 1;
          if (reviews === 1) throw new Error("reviewer crashed");
          return { verdict: "pass" };
        },
      },
      github: {
        ...createFakeAdapters().github,
        closePr: async (input) => {
          if (githubDown) throw new Error("GitHub is down");
          await real.github.closePr(input);
        },
      },
    });
    const ticket = await addTicket(harness);
    await runUntilFailed(harness, ticket.id);
    await harness.orchestrator.tick();
    await harness.orchestrator.settle();

    expect(await reopen(harness, ticket.id)).toEqual({ applied: false, reason: "cleanup_pending" });

    githubDown = false;
    await harness.orchestrator.runUntilIdle();
    expect((await reopen(harness, ticket.id)).applied).toBe(true);
    await harness.orchestrator.runUntilIdle();

    expect((await readTicket(harness, ticket.id)).status).toBe("done");
    const [old, rerun] = github.pulls;
    expect(old?.state).toBe("closed");
    expect(rerun?.state).toBe("open");
    expect(rerun?.head.ref).not.toBe(old?.head.ref);
    expect(deletedOnGitHub(old?.head.ref ?? "")).toBe(true);
  }, SLOW);
});
