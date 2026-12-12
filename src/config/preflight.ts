import { isFakeMode, loadValidatedConfig } from "./config";

export interface Problem {
  what: string;
  fix: string;
}

const FIX = {
  CLAUDE_CODE_OAUTH_TOKEN: 'Run "claude setup-token" and paste the token. See the README section "Get the Claude token".',
  GITHUB_TOKEN: 'Create a fine-grained token for the target repository. See the README section "Get the GitHub token".',
  DATABASE_URL: "Copy the value from .env.example.",
  WEBHOOK_SECRET: 'Set a random value, for example the output of "openssl rand -hex 32".',
  APP_URL: "Copy the value from .env.example.",
  WORKER_URL: "Copy the value from .env.example.",
  FACTORY_TARGET_REPO: 'Set the path of your local clone of the target repository. See the README section "Prepare the target repository".',
} as const;

type EnvName = keyof typeof FIX;

const WEBHOOK_SECRET_MIN = 16;

function checkUrl(name: "APP_URL" | "WORKER_URL", value: string, port: string, portVar: string): Problem | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { what: name + " is not a URL: " + value, fix: FIX[name] };
  }
  if (url.port !== port) {
    return {
      what: name + " uses port " + (url.port || "(none)") + ", but the service listens on port " + port + ".",
      fix: "Set " + name + " to http://localhost:" + port + ", or set " + portVar + " to the port in " + name + ".",
    };
  }
  return null;
}

async function checkGitHub(repo: string, token: string, fetchFn: typeof fetch): Promise<Problem | null> {
  let status: number;
  try {
    const response = await fetchFn("https://api.github.com/repos/" + repo, {
      headers: { accept: "application/vnd.github+json", authorization: "Bearer " + token, "user-agent": "tutorial-factory" },
      signal: AbortSignal.timeout(10_000),
    });
    status = response.status;
  } catch (error) {
    return { what: "Cannot reach api.github.com: " + (error as Error).message, fix: "Check the network connection, then run again." };
  }
  if (status === 401) {
    return { what: "GitHub refused GITHUB_TOKEN. The token is wrong or expired.", fix: FIX.GITHUB_TOKEN };
  }
  if (status === 403 || status === 404) {
    return {
      what: "GITHUB_TOKEN cannot read " + repo + ".",
      fix: "Edit the token on GitHub. Set the resource owner to the owner of " + repo + ", and add " + repo + " under Repository access.",
    };
  }
  if (status < 200 || status >= 300) return { what: "GitHub answered " + status + " for " + repo + ".", fix: "Run again later." };
  return null;
}

export async function preflight(env: NodeJS.ProcessEnv, fetchFn: typeof fetch = fetch): Promise<Problem[]> {
  const fake = isFakeMode(env);
  const value = (name: EnvName) => env[name]?.trim() ?? "";
  const required: EnvName[] = ["DATABASE_URL", "WEBHOOK_SECRET", "APP_URL", "WORKER_URL", "FACTORY_TARGET_REPO"];
  if (!fake) required.push("CLAUDE_CODE_OAUTH_TOKEN", "GITHUB_TOKEN");
  const problems: Problem[] = required
    .filter((name) => !value(name))
    .map((name) => ({ what: name + " is empty in .env.local.", fix: FIX[name] }));
  const add = (problem: Problem | null) => {
    if (problem) problems.push(problem);
  };

  const secret = value("WEBHOOK_SECRET");
  if (secret && (secret === "change-me" || secret.length < WEBHOOK_SECRET_MIN)) {
    add({ what: "WEBHOOK_SECRET is the example value or shorter than " + WEBHOOK_SECRET_MIN + " characters.", fix: FIX.WEBHOOK_SECRET });
  }
  const database = value("DATABASE_URL");
  if (database && !database.startsWith("mysql://")) {
    add({ what: "DATABASE_URL does not start with mysql://.", fix: FIX.DATABASE_URL });
  }
  if (value("APP_URL")) add(checkUrl("APP_URL", value("APP_URL"), env.APP_PORT ?? "3000", "APP_PORT"));
  if (value("WORKER_URL")) add(checkUrl("WORKER_URL", value("WORKER_URL"), env.WORKER_PORT ?? "3100", "WORKER_PORT"));

  const githubToken = value("GITHUB_TOKEN");
  if (!fake && githubToken && !githubToken.startsWith("github_pat_")) {
    add({ what: "GITHUB_TOKEN is not a fine-grained token. A fine-grained token starts with github_pat_.", fix: FIX.GITHUB_TOKEN });
  }
  if (!fake && value("CLAUDE_CODE_OAUTH_TOKEN").startsWith("sk-ant-api")) {
    add({ what: "CLAUDE_CODE_OAUTH_TOKEN holds an API key. The worker accepts only the OAuth token.", fix: FIX.CLAUDE_CODE_OAUTH_TOKEN });
  }

  if (!value("FACTORY_TARGET_REPO")) return problems;
  let githubRepo: string;
  try {
    githubRepo = (await loadValidatedConfig(env)).githubRepo;
  } catch (error) {
    add({ what: (error as Error).message, fix: 'See the README section "Prepare the target repository".' });
    return problems;
  }
  if (!fake && githubToken.startsWith("github_pat_")) add(await checkGitHub(githubRepo, githubToken, fetchFn));
  return problems;
}
