import { readFile } from 'node:fs/promises';

const required = [
  'FR-1', 'FR-2', 'FR-3', 'FR-4', 'FR-5', 'FR-6', 'FR-7', 'FR-8', 'FR-9', 'FR-10',
  'DET-1', 'DET-2', 'DET-3', 'DET-4', 'DET-5', 'DET-6', 'DET-7', 'DET-8',
  'SEC-1', 'SEC-2', 'SEC-3', 'SEC-4', 'SEC-5', 'SEC-6', 'SEC-7', 'SEC-8',
  'EVAL-1', 'EVAL-2', 'EVAL-3', 'EVAL-4',
];

async function main(): Promise<void> {
  const text = await readFile(new URL('../docs/TRACEABILITY.md', import.meta.url), 'utf8');
  const missing = required.filter((id) => !new RegExp(`\\|\\s*${id}\\s*\\|`).test(text));

  if (missing.length > 0) {
    console.error(`Missing traceability rows: ${missing.join(', ')}`);
    process.exit(1);
  }

  console.log(`Traceability OK: ${required.length} requirements mapped.`);
}

main();
