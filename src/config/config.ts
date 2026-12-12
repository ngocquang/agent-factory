import { execFile, execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";

const exec = promisify(execFile);

const configSchema = z.object({
  checks: z.array(z.object({ name: z.string().min(1), cmd: z.string().min(1) })).min(1),
  maxParallelTasks: z.number().int().positive(),
  reworkLimit: z.number().int().nonnegative(),
  timeoutMinutes: z
    .object({
      plan: z.number().positive().default(15),
      agent: z.number().positive().default(45),
      review: z.number().positive().default(15),
      install: z.number().positive().default(15),
      check: z.number().positive().default(20),
    })
    .prefault({}),
});

export type FactoryConfig = z.infer<typeof configSchema> & { targetRepo: string; githubRepo: string; baseBranch: string };
export type CheckConfig = FactoryConfig["checks"][number];

export function loadConfig(env: NodeJS.ProcessEnv = process.env): FactoryConfig {
  const path = resolve(env.FACTORY_CONFIG ?? "factory.config.json");
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error("Cannot read the config file " + path + ": " + (error as Error).message);
  }
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("Invalid config file " + path + ":\n" + z.prettifyError(parsed.error));
  }
  if (!env.FACTORY_TARGET_REPO) {
    throw new Error("FACTORY_TARGET_REPO is not set. Set it in .env.local to the path of your local clone of the target repository.");
  }
  const targetRepo = resolve(expandHome(env.FACTORY_TARGET_REPO));
  return { ...parsed.data, targetRepo, githubRepo: githubRepoOf(targetRepo), baseBranch: defaultBranchOf(targetRepo) };
}

export function githubRepoFromRemote(url: string): string | null {
  const match = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url.trim());
  return match ? match[1] + "/" + match[2] : null;
}

function githubRepoOf(targetRepo: string): string {
  let url: string;
  try {
    url = execFileSync("git", ["-C", targetRepo, "remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch {
    throw new Error("Cannot read the origin remote of FACTORY_TARGET_REPO " + targetRepo + ". It must be a git clone with an origin remote on GitHub.");
  }
  const repo = githubRepoFromRemote(url);
  if (!repo) throw new Error("The origin remote of " + targetRepo + " is not a GitHub repository: " + url.trim());
  return repo;
}

function defaultBranchOf(targetRepo: string): string {
  try {
    const ref = execFileSync("git", ["-C", targetRepo, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return ref.trim().replace(/^origin\//, "");
  } catch {
    throw new Error(
      "Cannot find the default branch of " + targetRepo + ". Run: git -C " + targetRepo + " remote set-head origin --auto",
    );
  }
}

function expandHome(path: string): string {
  if (path === "~" || path.startsWith("~/")) return join(homedir(), path.slice(1));
  return path;
}

export async function assertGitRepo(path: string): Promise<void> {
  let top: string;
  try {
    const { stdout } = await exec("git", ["-C", path, "rev-parse", "--show-toplevel"]);
    top = stdout.trim();
  } catch {
    throw new Error("FACTORY_TARGET_REPO is not a git repo: " + path);
  }
  if (realpathSync(top) !== realpathSync(path)) {
    throw new Error("FACTORY_TARGET_REPO is not the root of a git repo: " + path);
  }
}

export function isFakeMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.FAKE_ADAPTERS === "1";
}

export async function loadValidatedConfig(env: NodeJS.ProcessEnv = process.env): Promise<FactoryConfig> {
  const config = loadConfig(env);
  if (!isFakeMode(env)) await assertGitRepo(config.targetRepo);
  return config;
}
