import { resolve } from "node:path";
import { loadValidatedConfig } from "../src/config/config";
import { assertImage, createDockerRunner, ensureEgress } from "../worker/adapters/docker";
import { createGitHubClient } from "../worker/adapters/github";
import { EGRESS_DIR, createRealAdapters } from "../worker/adapters/real";

const config = await loadValidatedConfig();
await assertImage();
await ensureEgress(EGRESS_DIR);
const github = {
  ...createGitHubClient({ repo: config.githubRepo, token: "unused", apiUrl: "http://127.0.0.1:9" }),
  setStatus: async (sha: string, state: string, description: string) => {
    console.log("status " + state + " on " + sha.slice(0, 12) + ": " + description);
  },
};
const token = process.env.GITHUB_TOKEN || null;
const remoteUrl = token ? "https://github.com/" + config.githubRepo + ".git" : config.targetRepo;
console.log("CI check of " + config.baseBranch + " from " + remoteUrl);
const adapters = createRealAdapters({
  config,
  dataDir: resolve(process.env.FACTORY_DATA_DIR ?? "data"),
  remoteUrl,
  githubToken: token,
  github,
  runContainer: createDockerRunner(),
  relaySecret: null,
});
const started = Date.now();
const outcome = await adapters.ci.run({
  task: {
    id: 0,
    ticketId: 0,
    seq: 0,
    title: "CI check of " + config.baseBranch,
    spec: "",
    dependsOn: [],
    status: "in_ci",
    reworkCount: 0,
    branch: "factory/ci-check",
    prNumber: null,
    lastFailure: null,
    result: null,
    cleanupPending: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  checks: config.checks,
  ensureActive: async () => {},
});
console.log(JSON.stringify({ kind: outcome.kind, checks: "checks" in outcome ? outcome.checks : [] }, null, 2));
if (outcome.kind !== "passed") console.log(outcome.failure);
console.log("took " + Math.round((Date.now() - started) / 1000) + "s");
