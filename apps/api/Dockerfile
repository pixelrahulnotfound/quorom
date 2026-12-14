FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@11.13.1 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY packages/a2a/package.json packages/a2a/package.json
COPY packages/agent-runtime/package.json packages/agent-runtime/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/engine/package.json packages/engine/package.json
COPY packages/github/package.json packages/github/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/taste/package.json packages/taste/package.json
RUN pnpm install --frozen-lockfile

COPY apps/api apps/api
COPY packages packages
COPY infra/migrations infra/migrations

EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["pnpm", "--filter", "@quorum/api", "start"]
