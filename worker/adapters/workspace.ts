import { access, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runProcess } from "./exec";

export interface WorkspaceConfig {
  dataDir: string;
  sourceRepo: string;
  remoteUrl: string;
  baseBranch: string;
  token: string | null;
}

export interface WorkspacePaths {
  root: string;
  gitDir: string;
  tree: string;
}

export type RebaseResult = { kind: "clean"; changed: boolean } | { kind: "conflict"; files: string[] };

const GIT_USER = { name: "Agent Factory", email: "factory@localhost" };

export function workspaceKey(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, "-");
}

function gitEnv(config: Pick<WorkspaceConfig, "remoteUrl" | "token">): Record<string, string | undefined> {
  const pairs: [string, string][] = [
    ["core.hooksPath", "/dev/null"],
    ["core.fsmonitor", "false"],
  ];
  if (config.token && config.remoteUrl.startsWith("https://")) {
    const header = Buffer.from("x-access-token:" + config.token).toString("base64");
    pairs.push(["http." + new URL(config.remoteUrl).origin + "/.extraheader", "AUTHORIZATION: basic " + header]);
  }
  const proxies = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => /^(https?|all|no)_proxy$/i.test(key)),
  );
  const env: Record<string, string | undefined> = {
    ...proxies,
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    LANG: "C",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: String(pairs.length),
  };
  pairs.forEach(([key, value], index) => {
    env["GIT_CONFIG_KEY_" + index] = key;
    env["GIT_CONFIG_VALUE_" + index] = value;
  });
  return env;
}

export class GitError extends Error {
  constructor(args: readonly string[], output: string) {
    super("git " + args.join(" ") + " failed: " + output.trim());
    this.name = "GitError";
  }
}

export class Workspace {
  constructor(
    readonly paths: WorkspacePaths,
    private readonly config: WorkspaceConfig,
  ) {}

  private env(): Record<string, string | undefined> {
    return { ...gitEnv(this.config), GIT_DIR: this.paths.gitDir, GIT_WORK_TREE: this.paths.tree };
  }

  async git(args: readonly string[], options: { input?: string; allowFail?: boolean } = {}) {
    const result = await runProcess("git", args, { cwd: this.paths.root, env: this.env(), input: options.input });
    if (result.code !== 0 && !options.allowFail) throw new GitError(args, result.stderr || result.stdout);
    return result;
  }

  async exists(): Promise<boolean> {
    try {
      await access(join(this.paths.gitDir, "HEAD"));
      await access(this.paths.tree);
      return true;
    } catch {
      return false;
    }
  }

  async create(): Promise<void> {
    await rm(this.paths.root, { recursive: true, force: true });
    await mkdir(this.paths.tree, { recursive: true });
    const env = gitEnv(this.config);
    const clone = await runProcess(
      "git",
      ["clone", "--bare", "--no-hardlinks", "--quiet", this.config.sourceRepo, this.paths.gitDir],
      { cwd: this.paths.root, env },
    );
    if (clone.code !== 0) throw new GitError(["clone", this.config.sourceRepo], clone.stderr);
    await this.git(["config", "core.bare", "false"]);
    await this.git(["config", "remote.origin.url", this.config.remoteUrl]);
    await this.git(["config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"]);
    await this.git(["config", "user.name", GIT_USER.name]);
    await this.git(["config", "user.email", GIT_USER.email]);
    await writeFile(join(this.paths.tree, ".git"), "gitdir: " + this.paths.gitDir + "\n");
  }

  async fetch(): Promise<void> {
    await this.git(["fetch", "--prune", "--quiet", "origin"]);
  }

  async head(): Promise<string> {
    return (await this.git(["rev-parse", "HEAD"])).stdout.trim();
  }

  async remoteSha(branch: string): Promise<string | null> {
    const result = await this.git(["rev-parse", "--verify", "--quiet", "refs/remotes/origin/" + branch], { allowFail: true });
    return result.code === 0 ? result.stdout.trim() : null;
  }

  base(): string {
    return "origin/" + this.config.baseBranch;
  }

  async commitAll(message: string): Promise<boolean> {
    await this.git(["add", "-A"]);
    const staged = await this.git(["diff", "--cached", "--quiet"], { allowFail: true });
    if (staged.code === 0) return false;
    await this.git(["commit", "--quiet", "--no-verify", "-m", message]);
    return true;
  }

  async containsBase(sha: string): Promise<boolean> {
    const args = ["merge-base", "--is-ancestor", this.base(), sha];
    const result = await this.git(args, { allowFail: true });
    if (result.code > 1) throw new GitError(args, result.stderr || result.stdout);
    return result.code === 0;
  }

  async aheadOfBase(): Promise<number> {
    return Number((await this.git(["rev-list", "--count", this.base() + "..HEAD"])).stdout.trim());
  }

  async push(branch: string): Promise<void> {
    const lease = (await this.remoteSha(branch)) ?? "";
    await this.git(["push", "--quiet", "--force-with-lease=refs/heads/" + branch + ":" + lease, "origin", "HEAD:refs/heads/" + branch]);
  }

  async conflictedFiles(): Promise<string[]> {
    const result = await this.git(["diff", "--name-only", "--diff-filter=U"]);
    return result.stdout.split("\n").map((line) => line.trim()).filter(Boolean);
  }

  async rebaseOnBase(): Promise<RebaseResult> {
    const before = await this.head();
    const result = await this.git(["rebase", "--quiet", this.base()], { allowFail: true });
    if (result.code !== 0) {
      const files = await this.conflictedFiles();
      await this.git(["rebase", "--abort"], { allowFail: true });
      return { kind: "conflict", files };
    }
    return { kind: "clean", changed: (await this.head()) !== before };
  }

  async squashOntoBase(branch: string): Promise<string[]> {
    const old = await this.head();
    await this.git(["checkout", "--quiet", "--force", "-B", branch, this.base()]);
    await this.git(["merge", "--squash", "--quiet", old], { allowFail: true });
    return this.conflictedFiles();
  }

  async branchFiles(): Promise<string[]> {
    const result = await this.git(["log", "--name-only", "-z", "--no-renames", "--format=", this.base() + "..HEAD"]);
    if (result.stdout === "") return [];
    const entries = result.stdout.split("\0");
    const unreadable = entries.pop() !== "" || entries.some((path) => path.startsWith("\n") || path.includes("\uFFFD"));
    if (unreadable) throw new Error("Cannot read the changed paths of the branch, so the factory refused to push it");
    return [...new Set(entries.filter(Boolean))];
  }

  async branchPatch(): Promise<string> {
    return (await this.git(["log", "--patch", "--text", "--no-renames", "--format=", this.base() + "..HEAD"])).stdout;
  }

  async diffFromBase(): Promise<string> {
    return (await this.git(["diff", this.base() + "...HEAD"])).stdout;
  }
}

export type LocalSyncOutcome = { kind: "updated"; sha: string } | { kind: "skipped"; reason: string };

export async function fastForwardSource(config: WorkspaceConfig): Promise<LocalSyncOutcome> {
  const env = gitEnv(config);
  const tracking = "refs/remotes/origin/" + config.baseBranch;
  const git = (args: readonly string[]) => runProcess("git", args, { cwd: config.sourceRepo, env });
  const fetch = await git(["fetch", "--quiet", "--no-tags", config.remoteUrl, "+refs/heads/" + config.baseBranch + ":" + tracking]);
  if (fetch.code !== 0) throw new GitError(["fetch", config.remoteUrl], fetch.stderr);
  const current = (await git(["symbolic-ref", "--quiet", "--short", "HEAD"])).stdout.trim();
  const update =
    current === config.baseBranch
      ? await git(["merge", "--ff-only", "--quiet", tracking])
      : await git(["fetch", "--quiet", ".", tracking + ":refs/heads/" + config.baseBranch]);
  if (update.code !== 0) return { kind: "skipped", reason: (update.stderr || update.stdout).trim() };
  const sha = (await git(["rev-parse", "refs/heads/" + config.baseBranch])).stdout.trim();
  return { kind: "updated", sha };
}

export function createWorkspaces(config: WorkspaceConfig) {
  const paths = (key: string): WorkspacePaths => {
    const root = join(config.dataDir, "workspaces", workspaceKey(key));
    return { root, gitDir: join(root, "git"), tree: join(root, "repo") };
  };

  return {
    paths,
    async open(key: string, branch: string, mode: "fresh" | "resume"): Promise<Workspace> {
      const workspace = new Workspace(paths(key), config);
      if (mode === "fresh" || !(await workspace.exists())) {
        await workspace.create();
      } else {
        await workspace.git(["rebase", "--abort"], { allowFail: true });
        await workspace.git(["config", "remote.origin.url", config.remoteUrl]);
      }
      await workspace.fetch();
      const local = await workspace.git(["rev-parse", "--verify", "--quiet", "refs/heads/" + branch], { allowFail: true });
      if (mode === "resume" && local.code === 0) {
        await workspace.git(["checkout", "--quiet", "--force", branch]);
        await workspace.git(["reset", "--quiet", "--hard"]);
      } else {
        const remote = mode === "resume" ? await workspace.remoteSha(branch) : null;
        await workspace.git(["checkout", "--quiet", "--force", "-B", branch, remote ?? workspace.base()]);
      }
      await workspace.git(["clean", "--quiet", "-fd"]);
      return workspace;
    },
    async remove(key: string): Promise<void> {
      await rm(paths(key).root, { recursive: true, force: true });
    },
  };
}

export type Workspaces = ReturnType<typeof createWorkspaces>;
