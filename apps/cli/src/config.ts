import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export interface CliConfig {
  apiUrl: string;
  apiKey?: string;
}

export function configPath(): string {
  return process.env.QUORUM_CONFIG ?? join(homedir(), '.config', 'quorum', 'config.json');
}

export async function loadConfig(): Promise<CliConfig> {
  const defaults: CliConfig = {
    apiUrl: process.env.QUORUM_API_URL ?? 'http://localhost:8080',
    apiKey: process.env.QUORUM_API_KEY,
  };
  try {
    const raw = await readFile(configPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<CliConfig>;
    return { apiUrl: parsed.apiUrl ?? defaults.apiUrl, apiKey: parsed.apiKey ?? defaults.apiKey };
  } catch {
    return defaults;
  }
}

export async function saveConfig(config: CliConfig): Promise<void> {
  const path = configPath();
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

export async function clearConfig(): Promise<void> {
  const path = configPath();
  await writeFile(path, '{}\n', { mode: 0o600 }).catch(() => undefined);
}
