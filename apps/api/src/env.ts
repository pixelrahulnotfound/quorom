import { loadRuntimeConfig, type RuntimeConfig } from '@quorum/shared/server';

/**
 * The API and worker share a single documented configuration surface. Every
 * environment variable the product reads is declared in
 * `packages/shared/src/server.ts` so the deploy, tests, and both services stay
 * in sync.
 */
export type Env = RuntimeConfig;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return loadRuntimeConfig(source);
}

export function githubAppConfigured(env: Env): boolean {
  return Boolean(env.GITHUB_APP_ID && env.GITHUB_PRIVATE_KEY);
}

export function billingConfigured(env: Env): boolean {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_TEAM_PRICE_ID);
}

export function oauthConfigured(env: Env): boolean {
  return Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
}
