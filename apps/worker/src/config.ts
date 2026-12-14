import { loadRuntimeConfig, type RuntimeConfig } from '@quorum/shared/server';

export type WorkerConfig = RuntimeConfig;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): WorkerConfig {
  return loadRuntimeConfig(source);
}

export function githubAppConfigured(config: WorkerConfig): boolean {
  return Boolean(config.GITHUB_APP_ID && config.GITHUB_PRIVATE_KEY);
}
