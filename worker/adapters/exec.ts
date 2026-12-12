import { spawn } from "node:child_process";

export interface ExecOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  input?: string;
  timeoutMs?: number;
  onTimeout?: () => void;
}

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export function runProcess(command: string, args: readonly string[], options: ExecOptions = {}): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: (options.env ?? process.env) as NodeJS.ProcessEnv });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let timedOut = false;
    const timer =
      options.timeoutMs === undefined
        ? null
        : setTimeout(() => {
            timedOut = true;
            options.onTimeout?.();
            child.kill("SIGKILL");
          }, options.timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", (error) => {
      if (timer) clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({
        code: code ?? -1,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
        timedOut,
      });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(options.input ?? "");
  });
}

export function tail(text: string, maxLines = 60, maxChars = 4000): string {
  const lines = text.trimEnd().split("\n");
  const kept = lines.slice(-maxLines).join("\n");
  return kept.length > maxChars ? kept.slice(-maxChars) : kept;
}

function base64AtEveryOffset(text: string): string[] {
  return [0, 1, 2].map((offset) => {
    const bytes = Buffer.concat([Buffer.alloc(offset), Buffer.from(text)]);
    const encoded = bytes.toString("base64");
    return encoded.slice(Math.ceil((offset * 8) / 6), Math.floor((bytes.length * 8) / 6));
  });
}

export function secretForms(secrets: readonly (string | null | undefined)[]): string[] {
  return secrets
    .filter((secret): secret is string => Boolean(secret && secret.length >= 8))
    .flatMap((secret) => [secret, ...base64AtEveryOffset(secret), ...base64AtEveryOffset("x-access-token:" + secret)]);
}

export function redactor(secrets: readonly (string | null | undefined)[]): (text: string) => string {
  const forms = secretForms(secrets);
  return (text) => forms.reduce((acc, secret) => acc.split(secret).join("***"), text);
}
