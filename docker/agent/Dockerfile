FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

ARG PNPM_VERSION=12.15.0
ARG CLAUDE_CODE_VERSION=2.1.345
ARG TLA_VERSION=v1.7.4
ARG AGENT_BROWSER_VERSION=0.43.0

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git openjdk-17-jre-headless chromium fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g "pnpm@${PNPM_VERSION}" "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" "agent-browser@${AGENT_BROWSER_VERSION}" \
  && npm cache clean --force

RUN git config --system --add safe.directory '*' \
  && mkdir -p /pnpm-store /workspace \
  && chown node:node /pnpm-store /workspace

ADD --chown=node:node --checksum=sha256:936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88 \
  https://github.com/tlaplus/tlaplus/releases/download/${TLA_VERSION}/tla2tools.jar /opt/tla/tla2tools.jar

ENV TLA2TOOLS_JAR=/opt/tla/tla2tools.jar \
  DISABLE_AUTOUPDATER=1 \
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
  AGENT_BROWSER_EXECUTABLE_PATH=/usr/bin/chromium \
  AGENT_BROWSER_ARGS=--no-sandbox,--disable-dev-shm-usage \
  AGENT_BROWSER_NO_VERSION_CHECK=1

USER node
WORKDIR /workspace
