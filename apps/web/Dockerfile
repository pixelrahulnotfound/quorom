FROM node:22-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@11.13.1 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/web apps/web
COPY packages packages
RUN pnpm install --frozen-lockfile

ARG VITE_QUORUM_API_URL=""
ENV VITE_QUORUM_API_URL=${VITE_QUORUM_API_URL}
RUN pnpm --filter @quorum/web build

FROM caddy:2-alpine
COPY --from=build /app/apps/web/dist /srv
COPY infra/Caddyfile /etc/caddy/Caddyfile
EXPOSE 80 443
