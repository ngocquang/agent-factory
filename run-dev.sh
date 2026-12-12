#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_PORT="${APP_PORT:-3000}"
WORKER_PORT="${WORKER_PORT:-3100}"
NODE_MIN_MAJOR=24
PNPM_MAJOR=12
AGENT_IMAGE="agent-factory-agent:latest"
export NEXT_TELEMETRY_DISABLED=1

if [ -t 1 ]; then
  BOLD=$'\033[1m' DIM=$'\033[2m' RED=$'\033[31m' GREEN=$'\033[32m' YELLOW=$'\033[33m' RESET=$'\033[0m'
else
  BOLD="" DIM="" RED="" GREEN="" YELLOW="" RESET=""
fi

step() { printf '\n%s==> %s%s\n' "$BOLD" "$1" "$RESET"; }
ok() { printf '  %s✓%s %s\n' "$GREEN" "$RESET" "$1"; }
warn() { printf '  %s!%s %s\n' "$YELLOW" "$RESET" "$1"; }

problems=()
problem() {
  problems+=("$1"$'\n'"     Fix: $2")
  printf '  %s✗%s %s\n' "$RED" "$RESET" "$1"
}

stop_if_problems() {
  [ "${#problems[@]}" -eq 0 ] && return 0
  printf '\n%s%s%d problem(s) to fix before the factory can start:%s\n\n' "$BOLD" "$RED" "${#problems[@]}" "$RESET"
  local i=1
  for p in "${problems[@]}"; do
    printf '  %d. %s\n\n' "$i" "$p"
    i=$((i + 1))
  done
  printf 'Fix them, then run %s./run-dev.sh%s again. Full guide: README.md, section "Set up".\n' "$BOLD" "$RESET"
  exit 1
}

has() { command -v "$1" >/dev/null 2>&1; }

free_port() {
  local port="$1"
  local pids
  pids="$(lsof -ti "tcp:$port" -sTCP:LISTEN 2>/dev/null || true)"
  [ -z "$pids" ] && return 0
  warn "Port $port in use by PID(s): $(echo "$pids" | tr '\n' ' '). Stopping them."
  echo "$pids" | xargs kill 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    sleep 0.5
    pids="$(lsof -ti "tcp:$port" -sTCP:LISTEN 2>/dev/null || true)"
    [ -z "$pids" ] && return 0
  done
  warn "Port $port still in use. Sending SIGKILL."
  echo "$pids" | xargs kill -9 2>/dev/null || true
}

cd "$ROOT"

printf '%sAgent Factory%s %s· app :%s · worker :%s%s\n' "$BOLD" "$RESET" "$DIM" "$APP_PORT" "$WORKER_PORT" "$RESET"

step "1/6 Check the tools"
for tool in git lsof; do
  if has "$tool"; then ok "$tool"; else problem "$tool is not installed." "Install $tool with your package manager (macOS: xcode-select --install)."; fi
done

if has node; then
  node_version="$(node -v)"
  node_major="${node_version#v}"
  node_major="${node_major%%.*}"
  if [ "$node_major" -ge "$NODE_MIN_MAJOR" ]; then ok "Node.js $node_version"
  else problem "Node.js $node_version is too old. The factory needs Node.js $NODE_MIN_MAJOR or later." "Install Node.js $NODE_MIN_MAJOR+ from https://nodejs.org or with nvm/fnm."; fi
else
  problem "Node.js is not installed." "Install Node.js $NODE_MIN_MAJOR+ from https://nodejs.org or with nvm/fnm."
fi

if has pnpm; then
  pnpm_version="$(pnpm -v)"
  if [ "${pnpm_version%%.*}" = "$PNPM_MAJOR" ]; then ok "pnpm $pnpm_version"
  else problem "pnpm $pnpm_version is installed. The factory needs pnpm $PNPM_MAJOR." "Run: npm install -g pnpm@$PNPM_MAJOR"; fi
else
  problem "pnpm is not installed." "Run: npm install -g pnpm@$PNPM_MAJOR"
fi

if ! has docker; then
  problem "Docker is not installed." "Install Docker Desktop, OrbStack, or Colima."
elif ! docker info >/dev/null 2>&1; then
  problem "Docker is installed but not running." "Start Docker Desktop, OrbStack, or Colima (colima start)."
elif ! docker compose version >/dev/null 2>&1; then
  problem "Docker Compose v2 is missing." "Update Docker, or install the docker-compose plugin."
else
  ok "Docker is running, with Compose v2"
fi

step "2/6 Check the project files"
if [ -f .env.local ]; then
  ok ".env.local"
else
  cp .env.example .env.local
  if has openssl; then
    secret="$(openssl rand -hex 32)"
    sed -i.bak "s/^WEBHOOK_SECRET=.*/WEBHOOK_SECRET=$secret/" .env.local && rm -f .env.local.bak
  fi
  problem "Created .env.local from .env.example. It needs your tokens." \
    "Fill in CLAUDE_CODE_OAUTH_TOKEN, GITHUB_TOKEN, and FACTORY_TARGET_REPO in .env.local (README steps 3-5).
     To try the dashboard without tokens, add FAKE_ADAPTERS=1 instead."
fi

if [ -d node_modules ]; then
  ok "node_modules"
elif has pnpm; then
  warn "node_modules is missing. Running pnpm install."
  pnpm install --frozen-lockfile
  ok "node_modules"
else
  problem "Dependencies are not installed." "Install pnpm, then run: pnpm install"
fi

stop_if_problems

step "3/6 Check .env.local and factory.config.json (pnpm preflight)"
if ! APP_PORT="$APP_PORT" WORKER_PORT="$WORKER_PORT" pnpm --silent preflight; then
  printf '\nFix the problems above, then run %s./run-dev.sh%s again.\n' "$BOLD" "$RESET"
  exit 1
fi

step "4/6 Start MySQL and the agent image"
docker compose -f docker-compose-mysql.yml up -d --wait
ok "MySQL on 127.0.0.1:3337"

if docker image inspect "$AGENT_IMAGE" >/dev/null 2>&1; then
  ok "Image $AGENT_IMAGE"
else
  warn "Image $AGENT_IMAGE is missing. Building it now. The first build takes several minutes."
  pnpm agent:image
  ok "Image $AGENT_IMAGE"
fi

step "5/6 Free the ports and run the migrations"
free_port "$APP_PORT"
free_port "$WORKER_PORT"
pnpm --silent migrate
ok "Database is up to date"

step "6/6 Start the app and the worker"
pids=()
cleanup() {
  trap - INT TERM EXIT
  kill "${pids[@]}" 2>/dev/null || true
  wait 2>/dev/null || true
}
trap cleanup INT TERM EXIT

pnpm exec next dev -H 127.0.0.1 -p "$APP_PORT" &
pids+=("$!")

WORKER_URL="http://localhost:$WORKER_PORT" node --env-file-if-exists=.env.local --import tsx worker/index.ts &
pids+=("$!")

printf '\n  %sOpen http://localhost:%s and select "Create ticket".%s Press Ctrl+C to stop.\n\n' "$GREEN" "$APP_PORT" "$RESET"

while kill -0 "${pids[0]}" 2>/dev/null && kill -0 "${pids[1]}" 2>/dev/null; do
  sleep 1
done
