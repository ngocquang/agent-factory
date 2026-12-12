<div align="center">

<img src="public/logo.svg" width="96" height="96" alt="Agent Factory logo">

# Agent Factory

**Write a ticket. Get merged pull requests.**

An autonomous software factory: Claude Code plans, codes, and reviews each task in a sandboxed Docker container.<br>
Your own checks gate every merge.

[![Next.js 16](https://img.shields.io/badge/Next.js-16-000?logo=nextdotjs)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Claude Code](https://img.shields.io/badge/Claude_Code-agent-d97757?logo=claude&logoColor=white)](https://code.claude.com)
[![MySQL 8.4](https://img.shields.io/badge/MySQL-8.4-4479a1?logo=mysql&logoColor=white)](https://www.mysql.com)
[![Docker](https://img.shields.io/badge/Docker-sandboxed-2496ed?logo=docker&logoColor=white)](https://www.docker.com)
[![Tests](https://img.shields.io/badge/tests-147_passing-2ea44f)](test)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow)](LICENSE)

[Demo](#demo) · [How it works](#how-it-works) · [Quick start](#quick-start) · [Set up](#set-up) · [Security model](#security-model)

</div>

---

## Demo

One ticket, from creation to a merged pull request, at 2x speed:

[![Agent Factory demo: create a ticket and watch it run to Done](docs/media/ticket-demo.gif)](docs/media/ticket-demo.mp4)

## Highlights

| | |
| --- | --- |
| 🧠 **Plans for you** | Claude Code splits one ticket into small tasks that run in parallel. |
| 🛠️ **Codes in a sandbox** | Each task runs in its own Docker container, with no route to your database. |
| 🔍 **Reviews its own work** | A second Claude Code run reviews every diff before CI starts. |
| ✅ **Gates on your checks** | Lint, test, and build commands from `factory.config.json` must pass before a merge. |
| 🔁 **Fixes its mistakes** | A failed review or check sends the task back for rework, up to a limit you set. |
| 🔒 **Locked-down network** | An egress proxy lets agents reach only `api.anthropic.com` and `registry.npmjs.org`. |
| 📺 **Live dashboard** | Watch every ticket, task, and event on a canvas as it moves to Done. |
| 🧪 **Fake mode** | Try the whole dashboard with no tokens: `FAKE_ADAPTERS=1`. |

> [!WARNING]
> The worker runs Claude Code with all permissions bypassed inside the container. It pushes branches, opens pull requests, and merges them on its own. Use a repository where that is acceptable, for example [agent-factory-demo](https://github.com/ngocquang/agent-factory-demo).

## How it works

```mermaid
flowchart LR
	T([📝 Ticket]) --> P[🧠 Plan<br>Claude Code]
	P --> T1[Task 1]
	P --> T2[Task 2]
	P --> Tn[Task n]
	T1 & T2 & Tn --> C[🛠️ Code<br>Docker sandbox]
	C --> R[🔍 Review<br>2nd Claude run]
	R --> CI[✅ Checks<br>lint · test · build]
	CI --> M([🚀 Squash-merge<br>on GitHub])
	R -. fails .-> C
	CI -. fails .-> C
```

| Part | Where it runs | What it does |
| --- | --- | --- |
| Next.js app | `127.0.0.1:3000` | Dashboard and API for tickets, tasks, and events. |
| Worker | `127.0.0.1:3100` | Picks tickets, runs each step, and sends events to the app. |
| MySQL 8.4 | Docker, `127.0.0.1:3337` | Stores tickets, tasks, and events. |
| Agent containers | Docker, image `agent-factory-agent:latest` | Run Claude Code, `pnpm install`, and your checks. |
| Egress proxy | Docker, container `agent-factory-egress` | Lets agent containers reach only the hosts in [`docker/egress/allowlist.txt`](docker/egress/allowlist.txt). |

A task moves through these states:

```mermaid
flowchart LR
	queued --> coding --> in_review --> in_ci --> merging --> done
	in_review -- review fails --> rework
	in_ci -- checks fail --> rework
	rework -- under reworkLimit --> coding
	rework -- limit reached --> reverted
```

## Quick start

Clone, install, and run. The first run tells you exactly what is missing:

```sh
git clone https://github.com/ngocquang/agent-factory.git
cd agent-factory
pnpm install
./run-dev.sh   # checks your machine and tells you what is missing
```

On the first run, the script creates `.env.local` for you. Fill in the tokens ([steps 3 to 5](#3-get-the-claude-token)), or add `FAKE_ADAPTERS=1` to try the dashboard without tokens. Run `./run-dev.sh` again, open <http://localhost:3000>, and select **Create ticket**.

## Requirements

- macOS or Linux with `bash`, `git`, and `lsof`.
- Node.js 24 or 26. The project was built with Node.js 26.
- pnpm 12. The agent image uses pnpm 12.15.0.
- Docker with Compose v2: Docker Desktop, OrbStack, or Colima.
- A Claude plan that includes Claude Code: Pro, Max, Ultra, Team, or Enterprise.
- A GitHub account that owns the target repository, or that an organization lets you create tokens for.

## Set up

### 1. Install the dependencies

```sh
git clone https://github.com/ngocquang/agent-factory.git
cd agent-factory
pnpm install
```

### 2. Prepare the target repository

The target repository is the repository that the factory changes. It must meet these conditions:

- It is on GitHub, and you have a local clone of it. The factory clones from the local clone and pushes to GitHub.
- The local clone has an `origin` remote on GitHub. The factory reads the GitHub repository from that remote.
- The local clone has `origin/HEAD`. The factory merges into that branch. A normal `git clone` sets it. If it is missing, run `git remote set-head origin --auto` in the clone.
- It is a pnpm project with a `pnpm-lock.yaml`. Each CI run starts with `pnpm install --frozen-lockfile`.
- Its checks pass without network access, except to `registry.npmjs.org`.
- Its default branch has no branch protection rule that requires an approving review. The factory merges by itself.

If the target repository has verification skills in `.claude/skills`, the coding agent runs the ones that cover its change. A verification skill has a name that starts with `verify-`, or it checks the code with formal verification, such as TLA+. The agent container has Java 17, `tla2tools.jar`, Chromium, and `agent-browser`, so a skill can run TLA+ or drive the app in a headless browser. The browser reaches only `localhost` and the hosts in the egress allowlist. The agent skips a skill that needs a missing tool and says so in its summary.

To try the factory, fork [agent-factory-demo](https://github.com/ngocquang/agent-factory-demo) and clone your fork:

```sh
git clone https://github.com/<you>/agent-factory-demo.git ~/code/agent-factory-demo
```

Then set the checks for your repository in [`factory.config.json`](factory.config.json). The checks in this repository match agent-factory-demo.

| Field | Meaning |
| --- | --- |
| `checks` | Commands that must pass before a merge. Each command runs in its own agent container. |
| `maxParallelTasks` | The number of tasks that run at the same time. |
| `reworkLimit` | The number of rework rounds before the factory gives up on a task. |
| `timeoutMinutes` | Optional. Limits for `plan`, `agent`, `review`, `install`, and `check`. The defaults are 15, 45, 15, 15, and 20 minutes. |

### 3. Get the Claude token

The worker gives the agent containers a Claude Code OAuth token. It does not use an Anthropic API key.

1. Install Claude Code on your computer: `npm install -g @anthropic-ai/claude-code`.
2. Run `claude setup-token`.
3. Sign in to your Claude account in the browser, and approve the access.
4. Copy the token that the terminal shows. Claude Code does not save it for you.
5. Put the token in `.env.local` as `CLAUDE_CODE_OAUTH_TOKEN`.

The token is valid for one year. Work by the factory counts against the usage limits of your Claude plan. For details, see [Claude Code authentication](https://code.claude.com/docs/en/authentication).

### 4. Get the GitHub token

Use a fine-grained personal access token for the target repository only. Do not use a classic token. Preflight refuses a token that does not start with `github_pat_`.

1. Open [New fine-grained personal access token](https://github.com/settings/personal-access-tokens/new).
2. Enter a name and an expiration date.
3. Set **Resource owner** to the account or organization that owns the target repository.
4. Under **Repository access**, select **Only select repositories**, and then select the target repository.
5. Under **Permissions**, set these repository permissions:

	| Permission | Access | The factory uses it to |
	| --- | --- | --- |
	| Contents | Read and write | Push branches, merge pull requests, and delete merged branches. |
	| Pull requests | Read and write | Open, read, comment on, and close pull requests. |
	| Commit statuses | Read and write | Set and read the `factory/ci` status. |
	| Metadata | Read-only | GitHub adds it to every token. |

6. Do not give the **Workflows** permission. The factory refuses changes under `.github/`, and the token must not be able to change CI.
7. Select **Generate token**, and copy the token.
8. Put the token in `.env.local` as `GITHUB_TOKEN`.

If the owner is an organization, an organization owner may need to approve the token before it works.

### 5. Configure `.env.local`

Copy the example file, and then fill it in:

```sh
cp .env.example .env.local
```

| Variable | Value |
| --- | --- |
| `CLAUDE_CODE_OAUTH_TOKEN` | The token from step 3. |
| `GITHUB_TOKEN` | The token from step 4. |
| `DATABASE_URL` | Keep the example value. It points to the MySQL container from `docker-compose-mysql.yml`. |
| `WEBHOOK_SECRET` | A random value of 16 characters or more. Make one with `openssl rand -hex 32`. |
| `FACTORY_TARGET_REPO` | The path of the local clone from step 2. A leading `~` means your home directory. |
| `APP_URL` | `http://localhost:3000`. The port must match the port of the app. |
| `WORKER_URL` | `http://localhost:3100`. The port must match the port of the worker. |

Check the file:

```sh
pnpm preflight
```

Preflight lists every problem it finds, with a fix for each one. It checks these items:

- Every variable has a value. In fake mode, the two tokens can stay empty.
- `WEBHOOK_SECRET` is not `change-me`, and it has 16 characters or more.
- `DATABASE_URL` starts with `mysql://`.
- The ports in `APP_URL` and `WORKER_URL` match `APP_PORT` and `WORKER_PORT`.
- `GITHUB_TOKEN` is a fine-grained token, and `CLAUDE_CODE_OAUTH_TOKEN` is not an API key.
- `FACTORY_TARGET_REPO` is the root of a git clone with a GitHub `origin` and an `origin/HEAD`.
- `factory.config.json` is valid.
- GitHub accepts `GITHUB_TOKEN`. For a private target repository, the token must also be able to read it. Preflight does not check the write permissions.

## Start the factory

Start Docker first. Then run:

```sh
./run-dev.sh
```

The script guides a first run. It does these steps in order:

1. It checks the tools: `git`, `lsof`, Node.js 24 or later, pnpm 12, and a running Docker with Compose v2.
2. It checks the project files. If `.env.local` is missing, it creates it from `.env.example` with a random `WEBHOOK_SECRET`. If `node_modules` is missing, it runs `pnpm install`.
3. If something is missing, it lists every problem with a fix for each one, and stops.
4. It runs `pnpm preflight`, and it stops if preflight finds a problem.
5. It starts MySQL with `docker compose -f docker-compose-mysql.yml up -d --wait`.
6. It builds the agent image with `pnpm agent:image` if the image is missing. The first build takes several minutes.
7. It stops every process that listens on port 3000 or 3100, and runs the database migrations.
8. It starts the Next.js app and the worker. Press **Ctrl+C** to stop both.

> [!CAUTION]
> `run-dev.sh` stops other programs that listen on port 3000 or 3100. To use other ports, set `APP_PORT` and `WORKER_PORT`, and change `APP_URL` and `WORKER_URL` in `.env.local` to match: `APP_PORT=4000 WORKER_PORT=4100 ./run-dev.sh`.

Open <http://localhost:3000>, and select **Create ticket**. The worker picks the ticket within a few seconds.

### Start the parts one by one

Use these commands if you want each part in its own terminal:

```sh
pnpm preflight
docker compose -f docker-compose-mysql.yml up -d --wait
pnpm agent:image
pnpm dev
```

Then run the worker in a second terminal:

```sh
pnpm dev:worker
```

### Try the dashboard without tokens

Fake mode replaces Claude Code, GitHub, and the agent containers with fakes. Each task passes review and CI at once. Fake mode still needs MySQL, and `FACTORY_TARGET_REPO` must still point to a clone with a GitHub `origin` and an `origin/HEAD`.

1. Add `FAKE_ADAPTERS=1` to `.env.local`.
2. Start MySQL: `docker compose -f docker-compose-mysql.yml up -d --wait`.
3. Run `pnpm dev` in one terminal and `pnpm dev:worker` in another.

Remove `FAKE_ADAPTERS=1` to go back to real mode.

## Other commands

| Command | What it does |
| --- | --- |
| `pnpm test` | Runs the tests. MySQL must run. The tests drop and create the `agent_factory_test` database. |
| `pnpm typecheck` | Runs the TypeScript compiler without output. |
| `pnpm ci:check` | Runs the checks from `factory.config.json` on the base branch, in agent containers. It sets no GitHub status. |
| `pnpm smoke` | Runs one real ticket end to end. It opens a real pull request and then closes it. Add `--merge` to merge a green run. |
| `pnpm egress:check` | Probes which hosts an agent container can reach. |

## Security model

- Agent containers run on an internal Docker network. They reach the internet only through the egress proxy.
- The egress proxy allows HTTPS on port 443 to the hosts in `docker/egress/allowlist.txt`: `api.anthropic.com` and `registry.npmjs.org`.
- The MySQL port listens on `127.0.0.1` only. Agent containers have no route to it.
- Containers run with all capabilities dropped and with `no-new-privileges`.
- The factory refuses to push a change that touches CI files, such as `.github/`, or that contains the value of a token.
- `CLAUDE_CODE_OAUTH_TOKEN` never enters an agent container. The egress proxy holds it and relays Claude Code's `/v1/` API calls to `api.anthropic.com`. Each Claude container gets only a random relay secret that the worker makes at start. The relay refuses any caller without that secret, so check containers cannot spend your Claude plan.
- `GITHUB_TOKEN` stays in the worker, on your computer.
- Before each push, the factory also refuses a change that contains a token value. This check is a second line of defence, not the main control.

## Project layout

| Path | Contents |
| --- | --- |
| [`app/`](app) | Next.js dashboard and API routes. |
| [`src/`](src) | Domain model, database, services, and config shared by the app and the worker. |
| [`worker/`](worker) | Orchestrator and adapters for Claude Code, Docker, and GitHub. |
| [`docker/`](docker) | Agent image and egress proxy. |
| [`scripts/`](scripts) | Preflight, migrations, CI check, smoke test, and egress probe. |
| [`test/`](test) | Vitest suites. |

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Cannot find the default branch` | Run `git remote set-head origin --auto` in the target clone. |
| `GitHub refused GITHUB_TOKEN` | The token is wrong or expired. Make a new one with step 4. |
| `GITHUB_TOKEN cannot read <repo>` | Edit the token on GitHub. Check the resource owner and the repository access. |
| The dashboard answers `{"error":"bad_host"}` | Open the app at the host and port in `APP_URL`. |
| `Docker image agent-factory-agent:latest is missing` | Run `pnpm agent:image`. |
| `docker compose` fails because port 3337 is in use | Stop the other MySQL container on that port, or change the port in `docker-compose-mysql.yml` and in `DATABASE_URL`. |

## License

Agent Factory is released under the [MIT License](LICENSE).
