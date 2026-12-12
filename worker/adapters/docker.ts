import { createHash, randomUUID } from "node:crypto";
import { runProcess } from "./exec";

export interface Mount {
  host: string;
  container: string;
  readOnly: boolean;
}

export interface ContainerSpec {
  label: string;
  mounts: Mount[];
  workdir: string;
  command: string[];
  stdin?: string;
  timeoutMs: number;
  env?: Record<string, string>;
  secretEnv?: Record<string, string>;
  pnpmStore?: "rw" | "ro";
}

export interface ContainerResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export type RunContainer = (spec: ContainerSpec) => Promise<ContainerResult>;

export const AGENT_IMAGE = "agent-factory-agent:latest";
export const AGENT_NETWORK = "agent-factory-agent";
export const EGRESS_NETWORK = "agent-factory-egress";
export const EGRESS_CONTAINER = "agent-factory-egress";
export const EGRESS_IMAGE =
  "node:24.22.1-alpine@sha256:06d7adf3e0ef61a13f1d28682726366f97a15aa1888c934d3ecec86c33918b53";
export const PNPM_STORE_VOLUME = "agent-factory-pnpm-store";
const PROXY_URL = "http://" + EGRESS_CONTAINER + ":3128";
export const RELAY_URL = "http://" + EGRESS_CONTAINER + ":3129";
const RELAY_LABEL = "agent-factory.relay";
const NO_PROXY = "localhost,127.0.0.1," + EGRESS_CONTAINER;

export interface ClaudeRelay {
  token: string;
  secret: string;
}

async function docker(args: readonly string[], allowFail = false) {
  const result = await runProcess("docker", args);
  if (result.code !== 0 && !allowFail) {
    throw new Error("docker " + args.slice(0, 2).join(" ") + " failed: " + (result.stderr || result.stdout).trim());
  }
  return result;
}

export async function removeContainer(name: string): Promise<void> {
  await docker(["rm", "--force", name], true);
}

export function dockerRunArgs(name: string, spec: ContainerSpec, image = AGENT_IMAGE): string[] {
  const proxy = { HTTPS_PROXY: PROXY_URL, HTTP_PROXY: PROXY_URL, https_proxy: PROXY_URL, http_proxy: PROXY_URL };
  const env: Record<string, string> = {
    ...proxy,
    NO_PROXY,
    no_proxy: NO_PROXY,
    NODE_USE_ENV_PROXY: "1",
    ...spec.env,
  };
  return [
    "run",
    "--rm",
    "--interactive",
    "--init",
    "--name",
    name,
    "--network",
    AGENT_NETWORK,
    "--dns",
    "127.0.0.1",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--pids-limit",
    "4096",
    ...Object.entries(env).flatMap(([key, value]) => ["--env", key + "=" + value]),
    ...Object.keys(spec.secretEnv ?? {}).flatMap((key) => ["--env", key]),
    ...(spec.pnpmStore
      ? [
          "--env",
          "pnpm_config_store_dir=/pnpm-store",
          "--volume",
          PNPM_STORE_VOLUME + ":/pnpm-store" + (spec.pnpmStore === "ro" ? ":ro" : ""),
        ]
      : []),
    ...spec.mounts.flatMap((mount) => ["--volume", mount.host + ":" + mount.container + (mount.readOnly ? ":ro" : "")]),
    "--workdir",
    spec.workdir,
    image,
    ...spec.command,
  ];
}

export function createDockerRunner(image = AGENT_IMAGE): RunContainer {
  return async (spec) => {
    const name = "agent-factory-" + spec.label + "-" + randomUUID().slice(0, 8);
    try {
      const result = await runProcess("docker", dockerRunArgs(name, spec, image), {
        input: spec.stdin,
        env: { ...process.env, ...spec.secretEnv },
        timeoutMs: spec.timeoutMs,
        onTimeout: () => void removeContainer(name),
      });
      return { exitCode: result.code, stdout: result.stdout, stderr: result.stderr, timedOut: result.timedOut };
    } finally {
      await removeContainer(name);
    }
  };
}

export async function assertImage(image = AGENT_IMAGE): Promise<void> {
  const result = await docker(["image", "inspect", image], true);
  if (result.code !== 0) throw new Error("Docker image " + image + " is missing. Build it with: pnpm agent:image");
}

async function ensureNetwork(name: string, internal: boolean): Promise<void> {
  if ((await docker(["network", "inspect", name], true)).code === 0) return;
  const created = await docker(["network", "create", ...(internal ? ["--internal"] : []), name], true);
  if (created.code !== 0 && !created.stderr.includes("already exists")) {
    throw new Error("docker network create " + name + " failed: " + created.stderr.trim());
  }
}

function relayFingerprint(egressDir: string, relay: ClaudeRelay | undefined): string {
  if (!relay) return "none";
  return createHash("sha256").update(egressDir + "\n" + relay.token + "\n" + relay.secret).digest("hex").slice(0, 32);
}

export async function ensureEgress(egressDir: string, relay?: ClaudeRelay): Promise<void> {
  await ensureNetwork(AGENT_NETWORK, true);
  await ensureNetwork(EGRESS_NETWORK, false);
  const fingerprint = relayFingerprint(egressDir, relay);
  const inspect = await docker(
    ["inspect", "--format", "{{.State.Running}} {{index .Config.Labels \"" + RELAY_LABEL + "\"}} {{range .Mounts}}{{.Source}}{{end}}", EGRESS_CONTAINER],
    true,
  );
  const [, running, label, source] = /^(\S+) (\S*) (.*)$/.exec(inspect.stdout.trim()) ?? [];
  if (inspect.code === 0 && running === "true" && source === egressDir && (!relay || label === fingerprint)) return;
  await removeContainer(EGRESS_CONTAINER);
  const relayEnv = relay ? { FACTORY_CLAUDE_TOKEN: relay.token, FACTORY_RELAY_SECRET: relay.secret } : {};
  const run = await runProcess(
    "docker",
    [
      "run",
      "--detach",
      "--name",
      EGRESS_CONTAINER,
      "--restart",
      "unless-stopped",
      "--user",
      "node",
      "--cap-drop",
      "ALL",
      "--network",
      EGRESS_NETWORK,
      "--label",
      RELAY_LABEL + "=" + fingerprint,
      ...Object.keys(relayEnv).flatMap((key) => ["--env", key]),
      "--volume",
      egressDir + ":/opt/egress:ro",
      EGRESS_IMAGE,
      "node",
      "/opt/egress/proxy.mjs",
    ],
    { env: { ...process.env, ...relayEnv } },
  );
  if (run.code !== 0) throw new Error("docker run " + EGRESS_CONTAINER + " failed: " + (run.stderr || run.stdout).trim());
  await docker(["network", "connect", AGENT_NETWORK, EGRESS_CONTAINER]);
}
