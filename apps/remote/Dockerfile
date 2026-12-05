FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@11.13.1 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/remote/package.json apps/remote/package.json
COPY apps/forge/package.json apps/forge/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/engine/package.json packages/engine/package.json
COPY evals/package.json evals/package.json
RUN pnpm install --frozen-lockfile

COPY apps/remote apps/remote
COPY packages/shared packages/shared
COPY packages/engine packages/engine

EXPOSE 8787
CMD ["pnpm", "--filter", "@quorum/remote", "start"]
