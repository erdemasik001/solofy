# Build from the repository root:
#   docker build -f packages/verifier/Dockerfile -t solofy-verifier .
# Read packages/verifier/README.md before running it: it needs the host's Docker socket.

FROM rust:1.89-bookworm AS solana-verify
RUN cargo install solana-verify --version 0.5.2 --locked

FROM node:22-bookworm-slim AS app
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/verifier packages/verifier
RUN pnpm install --frozen-lockfile --filter "@solofy/verifier..." \
  && pnpm --filter "@solofy/verifier..." build

FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git \
  && rm -rf /var/lib/apt/lists/*
# Only the Docker client: builds run as sibling containers on the host's daemon.
COPY --from=docker:29-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=solana-verify /usr/local/cargo/bin/solana-verify /usr/local/bin/solana-verify
COPY --from=app /app /app
WORKDIR /app
ENTRYPOINT ["node", "packages/verifier/dist/main.js"]
