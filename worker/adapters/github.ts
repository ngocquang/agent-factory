import { z } from "zod";

export interface GitHubClientOptions {
  repo: string;
  token: string;
  apiUrl?: string;
}

export class GitHubError extends Error {
  constructor(
    readonly status: number,
    what: string,
    detail: string,
  ) {
    super("GitHub " + what + " failed with " + status + ": " + detail.slice(0, 500));
    this.name = "GitHubError";
  }
}

const prSchema = z.object({
  number: z.number().int().positive(),
  state: z.string(),
  merged: z.boolean().optional(),
  merge_commit_sha: z.string().nullable().optional(),
  head: z.object({ ref: z.string(), sha: z.string() }),
});
export type PullRequest = z.infer<typeof prSchema>;

export type CommitState = "pending" | "success" | "failure" | "error";
export const CI_CONTEXT = "factory/ci";

export function createGitHubClient(options: GitHubClientOptions) {
  const apiUrl = options.apiUrl ?? "https://api.github.com";
  const owner = options.repo.split("/")[0] ?? "";
  const base = apiUrl + "/repos/" + options.repo;

  async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: unknown }> {
    const response = await fetch(base + path, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        authorization: "Bearer " + options.token,
        "x-github-api-version": "2022-11-28",
        "user-agent": "agent-factory",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, json: text ? (JSON.parse(text) as unknown) : null };
  }

  async function expect(what: string, method: string, path: string, body?: unknown): Promise<unknown> {
    const { status, json } = await call(method, path, body);
    if (status < 200 || status >= 300) throw new GitHubError(status, what, JSON.stringify(json));
    return json;
  }

  return {
    async findOpenPr(branch: string): Promise<number | null> {
      const query = "?state=open&head=" + encodeURIComponent(owner + ":" + branch);
      const list = z.array(prSchema).parse(await expect("list pull requests", "GET", "/pulls" + query));
      return list[0]?.number ?? null;
    },
    async createPr(input: { title: string; body: string; head: string; base: string }): Promise<number> {
      return prSchema.parse(await expect("create pull request", "POST", "/pulls", input)).number;
    },
    async getPr(prNumber: number): Promise<PullRequest> {
      return prSchema.parse(await expect("get pull request", "GET", "/pulls/" + prNumber));
    },
    async comment(prNumber: number, body: string): Promise<void> {
      await expect("comment", "POST", "/issues/" + prNumber + "/comments", { body });
    },
    async setStatus(sha: string, state: CommitState, description: string): Promise<void> {
      await expect("set commit status", "POST", "/statuses/" + sha, {
        state,
        context: CI_CONTEXT,
        description: description.slice(0, 140),
      });
    },
    async statusOf(sha: string): Promise<CommitState | null> {
      const json = await expect("get commit statuses", "GET", "/commits/" + sha + "/statuses");
      const statuses = z.array(z.object({ context: z.string(), state: z.string() })).parse(json);
      const latest = statuses.find((status) => status.context === CI_CONTEXT);
      return (latest?.state as CommitState | undefined) ?? null;
    },
    async squashMerge(prNumber: number, sha: string): Promise<string> {
      const json = await expect("merge pull request", "PUT", "/pulls/" + prNumber + "/merge", {
        merge_method: "squash",
        sha,
      });
      return z.object({ sha: z.string() }).parse(json).sha;
    },
    async closePr(prNumber: number): Promise<void> {
      await expect("close pull request", "PATCH", "/pulls/" + prNumber, { state: "closed" });
    },
    async deleteBranch(branch: string): Promise<void> {
      const { status, json } = await call("DELETE", "/git/refs/heads/" + branch.split("/").map(encodeURIComponent).join("/"));
      if (status === 204 || status === 404 || status === 422) return;
      throw new GitHubError(status, "delete branch", JSON.stringify(json));
    },
  };
}

export type GitHubClient = ReturnType<typeof createGitHubClient>;
