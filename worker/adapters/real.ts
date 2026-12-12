import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CheckConfig, FactoryConfig } from "../../src/config/config";
import type { CheckResult, Task, Ticket } from "../../src/domain/model";
import { requireEnv } from "../../src/lib/env";
import type { Adapters, CiOutcome, MergeOutcome } from "../ports";
import { TaskStoppedError } from "../ports";
import type { ClaudeOutput } from "./claude";
import {
  PLAN_JSON_SCHEMA,
  REVIEW_JSON_SCHEMA,
  SUMMARY_MAX,
  agentPrompt,
  claudeCommand,
  extractJson,
  parseClaudeOutput,
  parsePlan,
  parseReview,
  planPrompt,
  reviewPrompt,
} from "./claude";
import type { ContainerResult, Mount, RunContainer } from "./docker";
import { RELAY_URL, assertImage, createDockerRunner, ensureEgress } from "./docker";
import { redactor, secretForms, tail } from "./exec";
import type { GitHubClient } from "./github";
import { GitHubError, createGitHubClient } from "./github";
import type { Workspace } from "./workspace";
import { createWorkspaces, fastForwardSource } from "./workspace";

export interface RealAdapterDeps {
  config: FactoryConfig;
  dataDir: string;
  remoteUrl: string;
  githubToken: string | null;
  github: GitHubClient;
  runContainer: RunContainer;
  relaySecret: string | null;
  secrets?: string[];
  logger?: Pick<Console, "info" | "warn">;
}

type Step = keyof FactoryConfig["timeoutMinutes"];

const MINUTE = 60_000;
const DIFF_MAX = 150_000;
const FAILURE_MAX = 8000;
const CI_CONFIG = [
  /^\.github\//i,
  /^\.gitlab-ci\.ya?ml$/i,
  /^\.circleci\//i,
  /^\.travis\.ya?ml$/i,
  /^azure-pipelines\.ya?ml$/i,
  /^\.buildkite\//i,
  /^\.drone\.ya?ml$/i,
  /^bitbucket-pipelines\.ya?ml$/i,
  /^Jenkinsfile$/i,
];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function requireBranch(task: Task): string {
  if (!task.branch) throw new Error("Task " + task.id + " has no branch");
  return task.branch;
}

function requirePr(task: Task): number {
  if (task.prNumber === null) throw new Error("Task " + task.id + " has no pull request");
  return task.prNumber;
}

function prBody(ticket: Ticket, task: Task): string {
  return ["Ticket #" + ticket.id + ": " + ticket.title, "", "## Task", "", task.spec, "", "Opened by the agent factory."].join("\n");
}

function label(name: string): string {
  return name.replace(/[^A-Za-z0-9_.-]+/g, "-");
}

export function createRealAdapters(deps: RealAdapterDeps): Adapters {
  const { config, github, runContainer } = deps;
  const secrets = [deps.githubToken, deps.relaySecret, ...(deps.secrets ?? [])];
  const redact = redactor(secrets);
  const forms = secretForms(secrets);
  const workspaceConfig = {
    dataDir: deps.dataDir,
    sourceRepo: config.targetRepo,
    remoteUrl: deps.remoteUrl,
    baseBranch: config.baseBranch,
    token: deps.githubToken,
  };
  const workspaces = createWorkspaces(workspaceConfig);
  const timeout = (step: Step) => config.timeoutMinutes[step] * MINUTE;
  let localSync: Promise<void> = Promise.resolve();

  function syncSourceRepo(): Promise<void> {
    localSync = localSync.then(async () => {
      try {
        const outcome = await fastForwardSource(workspaceConfig);
        if (outcome.kind === "updated") {
          deps.logger?.info("Fast-forwarded " + config.baseBranch + " of " + config.targetRepo + " to " + outcome.sha.slice(0, 7));
        } else {
          deps.logger?.warn("Did not fast-forward " + config.baseBranch + " of " + config.targetRepo + ": " + redact(outcome.reason));
        }
      } catch (error) {
        deps.logger?.warn("Did not fast-forward " + config.baseBranch + " of " + config.targetRepo + ": " + redact(messageOf(error)));
      }
    });
    return localSync;
  }

  const guard =
    <A extends unknown[], R>(work: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      try {
        return await work(...args);
      } catch (error) {
        if (error instanceof TaskStoppedError) throw error;
        throw new Error(redact(messageOf(error)));
      }
    };

  function mounts(workspace: Workspace, readOnly: boolean): Mount[] {
    return [
      { host: workspace.paths.tree, container: "/workspace", readOnly },
      { host: workspace.paths.gitDir, container: workspace.paths.gitDir, readOnly: true },
    ];
  }

  function outputTail(result: ContainerResult): string {
    return redact(tail(result.stdout + (result.stderr ? "\n" + result.stderr : "")));
  }

  async function claude(
    step: Step,
    workspace: Workspace,
    mode: "read" | "write",
    prompt: string,
    schema?: object,
  ): Promise<ClaudeOutput> {
    if (!deps.relaySecret) throw new Error("Claude needs the egress relay, but no relay secret was set");
    const timeoutMs = timeout(step);
    const result = await runContainer({
      label: step,
      mounts: mounts(workspace, mode === "read"),
      workdir: "/workspace",
      command: claudeCommand(mode, schema),
      stdin: prompt,
      timeoutMs,
      env: { ANTHROPIC_BASE_URL: RELAY_URL },
      secretEnv: { CLAUDE_CODE_OAUTH_TOKEN: deps.relaySecret },
    });
    if (result.timedOut) throw new Error("Claude (" + step + ") timed out after " + timeoutMs / MINUTE + " minutes");
    if (result.exitCode !== 0) {
      throw new Error("Claude (" + step + ") exited with " + result.exitCode + ":\n" + outputTail(result));
    }
    return parseClaudeOutput(result.stdout);
  }

  async function assertPushable(workspace: Workspace): Promise<void> {
    const ciFiles = (await workspace.branchFiles()).filter((path) => CI_CONFIG.some((pattern) => pattern.test(path)));
    if (ciFiles.length > 0) {
      throw new Error("The change touches CI config, which the factory never pushes: " + ciFiles.join(", "));
    }
    const patch = await workspace.branchPatch();
    const joined = patch
      .split("\n")
      .map((line) => (/^[-+ ]/.test(line) ? line.slice(1) : line))
      .join("");
    if (forms.some((form) => patch.includes(form) || joined.includes(form))) {
      throw new Error("The change contains a secret value, so the factory refused to push it");
    }
  }

  async function shell(
    workspace: Workspace,
    name: string,
    cmd: string,
    step: Step,
    pnpmStore: "rw" | "ro",
  ): Promise<ContainerResult> {
    return runContainer({
      label: label("ci-" + name),
      mounts: mounts(workspace, false),
      workdir: "/workspace",
      command: ["sh", "-c", cmd],
      timeoutMs: timeout(step),
      env: { CI: "true" },
      pnpmStore,
    });
  }

  function describeFailure(name: string, result: ContainerResult, step: Step): string {
    const why = result.timedOut
      ? "timed out after " + config.timeoutMinutes[step] + " minutes"
      : "exited with " + result.exitCode;
    return name + " " + why + ":\n" + outputTail(result);
  }

  async function staleBase(branch: string, sha: string): Promise<MergeOutcome | null> {
    const workspace = await workspaces.open(branch, branch, "resume");
    if (await workspace.containsBase(sha)) return null;
    return { kind: "stale", reason: "PR head " + sha.slice(0, 7) + " does not contain the latest " + workspace.base() };
  }

  async function runChecks(workspace: Workspace, checks: CheckConfig[]): Promise<CiOutcome> {
    const install = await shell(workspace, "install", "pnpm install --frozen-lockfile", "install", "rw");
    if (install.exitCode !== 0 || install.timedOut) {
      return {
        kind: "failed",
        checks: [{ name: "install", ok: false }],
        failure: describeFailure("pnpm install", install, "install").slice(0, FAILURE_MAX),
      };
    }
    const results: CheckResult[] = [];
    const failures: string[] = [];
    for (const check of checks) {
      const result = await shell(workspace, check.name, check.cmd, "check", "ro");
      const ok = result.exitCode === 0 && !result.timedOut;
      results.push({ name: check.name, ok });
      if (!ok) failures.push(describeFailure(check.name, result, "check"));
    }
    if (failures.length === 0) return { kind: "passed", checks: results };
    return { kind: "failed", checks: results, failure: ("Checks failed:\n\n" + failures.join("\n\n")).slice(0, FAILURE_MAX) };
  }

  return {
    planner: {
      plan: guard(async (ticket) => {
        const key = "plan-ticket-" + ticket.id;
        const workspace = await workspaces.open(key, "factory/plan-" + ticket.id, "fresh");
        try {
          return parsePlan(extractJson(await claude("plan", workspace, "read", planPrompt(ticket), PLAN_JSON_SCHEMA)));
        } finally {
          await workspaces.remove(key);
        }
      }),
    },
    agent: {
      run: guard(async ({ ticket, task, failure, ensureActive }) => {
        const branch = requireBranch(task);
        const firstRun = task.reworkCount === 0 && failure === null;
        const workspace = await workspaces.open(branch, branch, firstRun ? "fresh" : "resume");
        let conflictFiles: string[] = [];
        if (!firstRun && (await workspace.rebaseOnBase()).kind === "conflict") {
          conflictFiles = await workspace.squashOntoBase(branch);
        }
        const output = await claude(
          "agent",
          workspace,
          "write",
          agentPrompt({ ticket, task, baseRef: workspace.base(), failure, conflictFiles }),
        );
        await workspace.commitAll(firstRun ? task.title : task.title + " (rework " + task.reworkCount + ")");
        if ((await workspace.aheadOfBase()) === 0) throw new Error("The agent made no change on " + branch);
        await assertPushable(workspace);
        await ensureActive();
        await workspace.push(branch);
        let prNumber = await github.findOpenPr(branch);
        if (prNumber === null) {
          await ensureActive();
          prNumber = await github.createPr({ title: task.title, head: branch, base: config.baseBranch, body: prBody(ticket, task) });
        }
        const summary = redact(output.text.trim()).slice(0, SUMMARY_MAX);
        return summary ? { prNumber, summary } : { prNumber };
      }),
    },
    reviewer: {
      review: guard(async ({ ticket, task }) => {
        const branch = requireBranch(task);
        const prNumber = requirePr(task);
        const workspace = await workspaces.open(branch, branch, "resume");
        const diff = await workspace.diffFromBase();
        const clipped = diff.length > DIFF_MAX ? diff.slice(0, DIFF_MAX) + "\n[diff cut at " + DIFF_MAX + " characters]" : diff;
        const review = parseReview(
          extractJson(await claude("review", workspace, "read", reviewPrompt({ ticket, task, diff: clipped }), REVIEW_JSON_SCHEMA)),
        );
        const findings = review.findings.map((finding) => "- " + redact(finding)).join("\n");
        await github.comment(prNumber, "Reviewer Bot: **" + review.verdict + "**" + (findings ? "\n\n" + findings : ""));
        if (review.verdict === "pass") return { verdict: "pass" };
        return {
          verdict: "fail",
          failure: ("Review failed:\n" + (findings || "- The reviewer gave no findings.")).slice(0, FAILURE_MAX),
        };
      }),
    },
    ci: {
      run: guard(async ({ task, checks, ensureActive }) => {
        const branch = requireBranch(task);
        const workspace = await workspaces.open(branch, branch, "resume");
        const rebase = await workspace.rebaseOnBase();
        if (rebase.kind === "conflict") {
          const files = rebase.files.length > 0 ? rebase.files.join(", ") : "unknown files";
          return { kind: "conflict", failure: "Rebase onto " + workspace.base() + " conflicts in: " + files };
        }
        if (rebase.changed) {
          await ensureActive();
          await workspace.push(branch);
        }
        const sha = await workspace.head();
        await github.setStatus(sha, "pending", "Factory CI is running");
        const outcome = await runChecks(workspace, checks);
        const failed = outcome.kind === "failed" ? outcome.checks.filter((check) => !check.ok).map((check) => check.name) : [];
        await github.setStatus(
          sha,
          failed.length === 0 ? "success" : "failure",
          failed.length === 0 ? "All checks passed" : "Failed: " + failed.join(", "),
        );
        return outcome;
      }),
    },
    github: {
      merge: guard(async ({ prNumber, ensureActive }) => {
        const pr = await github.getPr(prNumber);
        let mergeSha = pr.merged ? (pr.merge_commit_sha ?? null) : null;
        if (mergeSha === null) {
          const stale = await staleBase(pr.head.ref, pr.head.sha);
          if (stale) return stale;
          const state = await github.statusOf(pr.head.sha);
          if (state !== "success") {
            throw new Error("PR #" + prNumber + " head " + pr.head.sha.slice(0, 7) + " has no green factory CI status (" + (state ?? "none") + ")");
          }
          await ensureActive();
          try {
            mergeSha = await github.squashMerge(prNumber, pr.head.sha);
          } catch (error) {
            const refused = error instanceof GitHubError && (error.status === 405 || error.status === 409);
            const moved = refused ? await staleBase(pr.head.ref, pr.head.sha) : null;
            if (moved) return moved;
            throw error;
          }
        }
        await github.deleteBranch(pr.head.ref);
        await workspaces.remove(pr.head.ref);
        await syncSourceRepo();
        return { kind: "merged", mergeSha };
      }),
      closePr: guard(async ({ prNumber, branch }) => {
        for (const number of new Set([prNumber, await github.findOpenPr(branch)])) {
          if (number === null) continue;
          if ((await github.getPr(number)).state === "open") await github.closePr(number);
        }
        await github.deleteBranch(branch);
        await workspaces.remove(branch);
      }),
    },
  };
}

export const EGRESS_DIR = resolve(fileURLToPath(new URL("../../docker/egress", import.meta.url)));

export async function createRealAdaptersFromEnv(config: FactoryConfig, env: NodeJS.ProcessEnv = process.env): Promise<Adapters> {
  const githubToken = requireEnv("GITHUB_TOKEN", env);
  const claudeToken = requireEnv("CLAUDE_CODE_OAUTH_TOKEN", env);
  await assertImage();
  const relaySecret = randomBytes(32).toString("hex");
  await ensureEgress(EGRESS_DIR, { token: claudeToken, secret: relaySecret });
  return createRealAdapters({
    config,
    dataDir: resolve(env.FACTORY_DATA_DIR ?? "data"),
    remoteUrl: "https://github.com/" + config.githubRepo + ".git",
    githubToken,
    github: createGitHubClient({ repo: config.githubRepo, token: githubToken }),
    runContainer: createDockerRunner(),
    relaySecret,
    secrets: [claudeToken],
    logger: console,
  });
}
