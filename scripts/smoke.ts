import { loadValidatedConfig } from "../src/config/config";
import type { Task, Ticket } from "../src/domain/model";
import { createRealAdaptersFromEnv } from "../worker/adapters/real";

const merge = process.argv.includes("--merge");
const body =
  process.argv.slice(2).filter((arg) => arg !== "--merge").join(" ") ||
  "Add one line to README.md that says the factory smoke test ran. Change nothing else.";
const config = await loadValidatedConfig();
const adapters = await createRealAdaptersFromEnv(config);
const now = new Date();
const stamp = Date.now();
const branch = "factory/smoke-" + stamp;
const ensureActive = async () => {};
const ticket: Ticket = { id: 900000 + (stamp % 99999), title: "Factory smoke test", body, status: "running", completion: null, createdAt: now, updatedAt: now };

console.log("plan: asking Claude to split the ticket");
const plan = await adapters.planner.plan(ticket);
console.log(JSON.stringify(plan, null, 2));
const first = plan[0];
if (!first) throw new Error("The planner returned no task");

let task: Task = {
  id: stamp,
  ticketId: ticket.id,
  seq: 1,
  title: first.title,
  spec: first.spec,
  dependsOn: [],
  status: "coding",
  reworkCount: 0,
  branch,
  prNumber: null,
  lastFailure: null,
  result: null,
  cleanupPending: false,
  createdAt: now,
  updatedAt: now,
};
console.log("agent: running Claude Code on " + task.branch);
const change = await adapters.agent.run({ ticket, task, failure: null, ensureActive });
task = { ...task, prNumber: change.prNumber, status: "in_review" };
console.log("agent: PR #" + change.prNumber + "\n" + (change.summary ?? "(no summary)"));

const verdict = await adapters.reviewer.review({ ticket, task });
console.log("review: " + JSON.stringify(verdict));

const ci = await adapters.ci.run({ task, checks: config.checks, ensureActive });
console.log("ci: " + JSON.stringify(ci, null, 2));

if (merge && verdict.verdict === "pass" && ci.kind === "passed") {
  console.log("merge: " + JSON.stringify(await adapters.github.merge({ prNumber: change.prNumber, ensureActive })));
} else {
  await adapters.github.closePr({ prNumber: change.prNumber, branch });
  console.log("closed PR #" + change.prNumber + (merge ? " because review or CI did not pass" : "; pass --merge to squash-merge a green run"));
}
