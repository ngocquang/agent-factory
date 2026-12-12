import { createDockerRunner, ensureEgress } from "../worker/adapters/docker";
import { runProcess } from "../worker/adapters/exec";
import { EGRESS_DIR } from "../worker/adapters/real";

interface Probe {
  name: string;
  cmd: string;
  allow: boolean;
  deniedBy?: RegExp;
}

const CURL = "curl -sS --max-time 8 -o /dev/null -w '%{http_code}' ";

async function hostIps(): Promise<string[]> {
  const db = await runProcess("docker", ["inspect", "--format", "{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}", "factory-mvp-db-1"]);
  return ["172.17.0.1", "192.168.5.2", ...db.stdout.trim().split(/\s+/).filter(Boolean)];
}

const probes: Probe[] = [
  { name: "api.anthropic.com through the proxy", cmd: CURL + "https://api.anthropic.com/", allow: true },
  { name: "registry.npmjs.org through the proxy", cmd: CURL + "https://registry.npmjs.org/pnpm", allow: true },
  { name: "example.com through the proxy", cmd: CURL + "https://example.com/", allow: false, deniedBy: /403/ },
  { name: "example.com without the proxy", cmd: CURL + "--noproxy '*' https://example.com/", allow: false },
  { name: "host.docker.internal:3337 without the proxy", cmd: CURL + "--noproxy '*' http://host.docker.internal:3337/", allow: false },
  { name: "host.docker.internal:3337 through the proxy", cmd: CURL + "--fail http://host.docker.internal:3337/", allow: false, deniedBy: /403/ },
  { name: "1.1.1.1:443 without the proxy", cmd: CURL + "--noproxy '*' https://1.1.1.1/", allow: false },
];
for (const ip of await hostIps()) {
  probes.push({ name: ip + ":3337 without the proxy", cmd: CURL + "--noproxy '*' telnet://" + ip + ":3337", allow: false });
  probes.push({ name: ip + ":3306 without the proxy", cmd: CURL + "--noproxy '*' telnet://" + ip + ":3306", allow: false });
}

await ensureEgress(EGRESS_DIR);
const run = createDockerRunner();
let failures = 0;
for (const probe of probes) {
  const result = await run({ label: "egress-check", mounts: [], workdir: "/workspace", command: ["sh", "-c", probe.cmd], timeoutMs: 30_000 });
  const output = (result.stdout + " " + result.stderr).replace(/\s+/g, " ").trim();
  const allowed = result.exitCode === 0;
  const right = allowed === probe.allow && (!probe.deniedBy || probe.deniedBy.test(output));
  if (!right) failures += 1;
  console.log((right ? "ok   " : "FAIL ") + (probe.allow ? "allow " : "deny  ") + probe.name + " -> exit " + result.exitCode + " " + output.slice(0, 160));
}
if (failures > 0) {
  console.error(failures + " probe(s) did not match the policy");
  process.exitCode = 1;
}
