import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

const targetRepo = mkdtempSync(join(tmpdir(), "factory-target-"));
execFileSync("git", ["init", "--quiet", targetRepo]);
execFileSync("git", ["-C", targetRepo, "remote", "add", "origin", "https://github.com/octo/demo.git"]);
execFileSync("git", ["-C", targetRepo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk"]);

const env = {
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? "mysql://root:docker@127.0.0.1:3337/agent_factory_test",
  APP_URL: "http://127.0.0.1:3000",
  WEBHOOK_SECRET: "test-secret",
  FACTORY_TARGET_REPO: targetRepo,
};
Object.assign(process.env, env);

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/global-setup.ts"],
    fileParallelism: false,
    hookTimeout: 30000,
    env,
  },
});
