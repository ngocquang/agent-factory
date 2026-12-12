import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { githubRepoFromRemote, loadConfig } from "../src/config/config";

const configPath = resolve(import.meta.dirname, "../factory.config.json");
const load = (targetRepo: string | undefined) => () =>
  loadConfig({ ...process.env, FACTORY_CONFIG: configPath, FACTORY_TARGET_REPO: targetRepo });

describe("loadConfig targetRepo", () => {
  it("refuses to start without FACTORY_TARGET_REPO and says where to set it, because the config file no longer names a repo", () => {
    expect(load(undefined)).toThrow(/FACTORY_TARGET_REPO is not set.*\.env\.local/);
  });

  it("expands a leading ~ so .env.local can name the target repo without a user-specific home path", () => {
    expect(load("~/no-such-factory-repo")).toThrow(join(homedir(), "no-such-factory-repo"));
  });

  it("keeps a ~ that is not a home prefix as part of the path", () => {
    expect(load("/srv/~repo")).toThrow("/srv/~repo");
  });

  it("takes githubRepo and baseBranch from the origin remote, so one setting picks the clone, the GitHub repo, and the branch to merge into", () => {
    const config = load(process.env.FACTORY_TARGET_REPO)();
    expect(config.githubRepo).toBe("octo/demo");
    expect(config.baseBranch).toBe("trunk");
  });
});

describe("githubRepoFromRemote", () => {
  it.each([
    ["git@github.com:octo/demo.git", "octo/demo"],
    ["https://github.com/octo/demo.git", "octo/demo"],
    ["https://github.com/octo/demo", "octo/demo"],
    ["https://x-access-token@github.com/octo/demo.git\n", "octo/demo"],
    ["ssh://git@github.com/octo/demo.js.git", "octo/demo.js"],
  ])("reads %s as %s", (url, repo) => {
    expect(githubRepoFromRemote(url)).toBe(repo);
  });

  it("rejects a remote that is not on GitHub, because the worker talks only to the GitHub API", () => {
    expect(githubRepoFromRemote("git@gitlab.com:octo/demo.git")).toBeNull();
    expect(githubRepoFromRemote("/srv/repos/demo.git")).toBeNull();
  });
});
