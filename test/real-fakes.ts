import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FactoryConfig } from "../src/config/config";
import type { Task, Ticket } from "../src/domain/model";
import type { ContainerResult, ContainerSpec } from "../worker/adapters/docker";
import { runProcess } from "../worker/adapters/exec";

export async function git(cwd: string, ...args: string[]): Promise<string> {
  const result = await runProcess("git", ["-c", "user.name=Test", "-c", "user.email=test@localhost", ...args], {
    cwd,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  });
  if (result.code !== 0) throw new Error("git " + args.join(" ") + ": " + result.stderr);
  return result.stdout.trim();
}

export interface RepoPair {
  root: string;
  remote: string;
  source: string;
  dataDir: string;
  pushToMain(path: string, content: string, message: string): Promise<void>;
  remoteFile(branch: string, path: string): Promise<string>;
  remoteHas(branch: string): Promise<boolean>;
}

export async function makeRepoPair(): Promise<RepoPair> {
  const root = await mkdtemp(join(tmpdir(), "factory-real-"));
  const remote = join(root, "remote.git");
  const source = join(root, "source");
  const other = join(root, "other");
  await git(root, "init", "--quiet", "--bare", "-b", "main", remote);
  await git(root, "init", "--quiet", "-b", "main", source);
  await writeFile(join(source, "README.md"), "# Demo\n");
  await writeFile(join(source, "app.ts"), "export const greeting = 'hello';\n");
  await git(source, "add", "-A");
  await git(source, "commit", "--quiet", "-m", "init");
  await git(source, "remote", "add", "origin", remote);
  await git(source, "push", "--quiet", "origin", "main");
  await git(root, "clone", "--quiet", remote, other);
  return {
    root,
    remote,
    source,
    dataDir: join(root, "data"),
    async pushToMain(path, content, message) {
      await git(other, "pull", "--quiet", "origin", "main");
      await writeFile(join(other, path), content);
      await git(other, "add", "-A");
      await git(other, "commit", "--quiet", "-m", message);
      await git(other, "push", "--quiet", "origin", "main");
    },
    async remoteFile(branch, path) {
      return git(root, "--git-dir", remote, "show", branch + ":" + path);
    },
    async remoteHas(branch) {
      const result = await runProcess("git", ["--git-dir", remote, "rev-parse", "--verify", "--quiet", "refs/heads/" + branch]);
      return result.code === 0;
    },
  };
}

export function testConfig(pair: RepoPair, checks = [{ name: "lint", cmd: "pnpm lint" }]): FactoryConfig {
  return {
    targetRepo: pair.source,
    baseBranch: "main",
    checks,
    maxParallelTasks: 2,
    reworkLimit: 2,
    githubRepo: "octo/demo",
    timeoutMinutes: { plan: 1, agent: 1, review: 1, install: 1, check: 1 },
  };
}

export function ticketOf(id = 7): Ticket {
  return { id, title: "Greet in Vietnamese", body: "Say xin chao", status: "running", completion: null, createdAt: new Date(), updatedAt: new Date() };
}

export function taskOf(overrides: Partial<Task> = {}): Task {
  return {
    id: 11,
    ticketId: 7,
    seq: 1,
    title: "Change the greeting",
    spec: "Make greeting say xin chao",
    dependsOn: [],
    status: "coding",
    reworkCount: 0,
    branch: "factory/ticket-7/task-1",
    prNumber: null,
    lastFailure: null,
    result: null,
    cleanupPending: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

export function claudeResult(result: string, structured?: unknown): string {
  return JSON.stringify({ type: "result", subtype: "success", is_error: false, result, structured_output: structured });
}

export function ok(stdout = ""): ContainerResult {
  return { exitCode: 0, stdout, stderr: "", timedOut: false };
}

export function workspaceOf(spec: ContainerSpec): string {
  const mount = spec.mounts.find((entry) => entry.container === "/workspace");
  if (!mount) throw new Error("no /workspace mount");
  return mount.host;
}

export interface RecordedRequest {
  method: string;
  path: string;
  body: unknown;
}

interface FakePr {
  number: number;
  state: "open" | "closed";
  merged: boolean;
  merge_commit_sha: string | null;
  head: { ref: string; sha: string };
}

export interface FakeGitHub {
  url: string;
  onMerge: (() => Promise<number | null>) | null;
  requests: RecordedRequest[];
  pulls: FakePr[];
  statuses: { sha: string; state: string; context: string }[];
  close(): Promise<void>;
}

export async function startFakeGitHub(headSha: (branch: string) => Promise<string>): Promise<FakeGitHub> {
  const requests: RecordedRequest[] = [];
  const pulls: FakePr[] = [];
  const statuses: FakeGitHub["statuses"] = [];
  const fake: FakeGitHub = {
    url: "",
    onMerge: null,
    requests,
    pulls,
    statuses,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", async () => {
      const url = new URL(request.url ?? "/", "http://localhost");
      const text = Buffer.concat(chunks).toString("utf8");
      const body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      requests.push({ method: request.method ?? "", path: url.pathname + url.search, body });
      const send = (status: number, json?: unknown) => {
        response.writeHead(status, { "content-type": "application/json" }).end(json === undefined ? "" : JSON.stringify(json));
      };
      const path = url.pathname.replace(/^\/repos\/octo\/demo/, "");
      const prMatch = /^\/pulls\/(\d+)(\/merge)?$/.exec(path);
      const pr = prMatch ? pulls.find((entry) => entry.number === Number(prMatch[1])) : undefined;
      if (request.method === "GET" && path === "/pulls") {
        const head = (url.searchParams.get("head") ?? "").split(":")[1];
        return send(200, pulls.filter((entry) => entry.state === "open" && entry.head.ref === head));
      }
      if (request.method === "POST" && path === "/pulls") {
        const ref = String(body?.head);
        const created: FakePr = { number: 100 + pulls.length, state: "open", merged: false, merge_commit_sha: null, head: { ref, sha: await headSha(ref) } };
        pulls.push(created);
        return send(201, created);
      }
      if (pr && request.method === "GET" && !prMatch?.[2]) {
        pr.head.sha = pr.merged ? pr.head.sha : await headSha(pr.head.ref);
        return send(200, pr);
      }
      if (pr && request.method === "PUT" && prMatch?.[2]) {
        const refused = (await fake.onMerge?.()) ?? null;
        if (refused !== null) return send(refused, { message: "Base branch was modified. Review and try the merge again." });
        pr.merged = true;
        pr.state = "closed";
        pr.merge_commit_sha = "squash-" + pr.number;
        return send(200, { sha: pr.merge_commit_sha, merged: true });
      }
      if (pr && request.method === "PATCH") {
        pr.state = "closed";
        return send(200, pr);
      }
      if (request.method === "POST" && /^\/issues\/\d+\/comments$/.test(path)) return send(201, { id: 1 });
      const statusMatch = /^\/statuses\/(\w+)$/.exec(path);
      if (request.method === "POST" && statusMatch?.[1]) {
        statuses.unshift({ sha: statusMatch[1], state: String(body?.state), context: String(body?.context) });
        return send(201, {});
      }
      const listMatch = /^\/commits\/(\w+)\/statuses$/.exec(path);
      if (request.method === "GET" && listMatch) return send(200, statuses.filter((entry) => entry.sha === listMatch[1]));
      if (request.method === "DELETE" && path.startsWith("/git/refs/heads/")) return send(204);
      send(404, { message: "Not Found" });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  fake.url = "http://127.0.0.1:" + port;
  return fake;
}
