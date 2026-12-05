import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cache = new Map<string, string>();

export function loadPrompt(name: string): string {
  const cached = cache.get(name);
  if (cached !== undefined) return cached;
  const path = fileURLToPath(new URL(`./${name}.md`, import.meta.url));
  const text = readFileSync(path, 'utf8');
  cache.set(name, text);
  return text;
}

export function preamble(): string {
  return loadPrompt('_untrusted').trim();
}

export function renderPrompt(
  template: string,
  vars: Record<string, string | number | boolean>,
): string {
  const missing: string[] = [];
  const out = template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_match, key: string) => {
    if (!(key in vars)) {
      missing.push(key);
      return '';
    }
    return String(vars[key]);
  });
  if (missing.length > 0) throw new Error(`unresolved prompt variables: ${missing.join(', ')}`);
  return out;
}

export function renderNamedPrompt(
  name: string,
  vars: Record<string, string | number | boolean>,
): string {
  return renderPrompt(loadPrompt(name), { preamble: preamble(), ...vars });
}
