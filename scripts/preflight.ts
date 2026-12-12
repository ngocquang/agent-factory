import { preflight } from "../src/config/preflight";

const problems = await preflight(process.env);
if (problems.length === 0) {
  console.log("Preflight passed.");
} else {
  console.error("Preflight failed. Fix these problems in .env.local or factory.config.json, then run again:\n");
  problems.forEach((problem, index) => console.error(index + 1 + ". " + problem.what + "\n   Fix: " + problem.fix + "\n"));
  process.exitCode = 1;
}
