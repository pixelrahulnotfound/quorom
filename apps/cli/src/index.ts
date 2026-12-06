#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFile, writeFile, chmod, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ApiError, QuorumClient } from './client.js';
import { clearConfig, loadConfig, saveConfig } from './config.js';

export const EXIT = { ok: 0, error: 1, block: 2, needsHuman: 3 } as const;

export function exitCodeForVerdict(verdict: string | null | undefined): number {
  switch (verdict) {
    case 'pass':
    case 'warn':
      return EXIT.ok;
    case 'block':
      return EXIT.block;
    case 'needs_human':
      return EXIT.needsHuman;
    default:
      return EXIT.error;
  }
}

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: NodeJS.ProcessEnv;
  cwd: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const HELP = `quorum — pre-merge review for AI-written code

Usage:
  quorum review [--diff <file> | --staged | --base <ref>] [--json] [--timeout <s>] [--api-url <url>] [--key <key>]
  quorum status <reviewId>
  quorum explain <findingId>
  quorum policy simulate --diff <file>
  quorum auth login --api-url <url> --key <key>
  quorum auth logout
  quorum hook install [--force]
  quorum --help

Exit codes: 0 pass/warn, 2 block, 3 needs_human, 1 error.
Set QUORUM_SKIP=1 to bypass the hook (audited).`;

export async function runCli(argv: string[], io: CliIo): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    io.stdout(`${HELP}\n`);
    return EXIT.ok;
  }
  const flags = parseFlags(rest);
  const config = await loadConfig();
  const apiUrl = stringFlag(flags['api-url']) ?? config.apiUrl;
  const apiKey = stringFlag(flags.key) ?? config.apiKey;
  const client = new QuorumClient({ apiUrl, apiKey, fetchImpl: io.fetchImpl });

  try {
    switch (command) {
      case 'review':
        return await reviewCommand(client, flags, io);
      case 'status':
        return await statusCommand(client, rest[0], io);
      case 'explain':
        return await explainCommand(client, rest[0], io);
      case 'policy':
        return await policyCommand(client, rest, flags, io);
      case 'auth':
        return await authCommand(rest, flags, io);
      case 'hook':
        return await hookCommand(rest, flags, io);
      default:
        io.stderr(`quorum: unknown command "${command}"\n`);
        return EXIT.error;
    }
  } catch (error) {
    if (error instanceof ApiError) {
      io.stderr(`quorum: API ${error.status}: ${error.message}\n`);
      return EXIT.error;
    }
    io.stderr(`quorum: ${error instanceof Error ? error.message : String(error)}\n`);
    return EXIT.error;
  }
}

async function reviewCommand(client: QuorumClient, flags: Record<string, string | boolean>, io: CliIo): Promise<number> {
  if (io.env.QUORUM_SKIP === '1') {
    await client.recordBypass('QUORUM_SKIP=1').catch(() => undefined);
    io.stderr('quorum: skipped by QUORUM_SKIP=1 (bypass recorded when the API is reachable)\n');
    return EXIT.ok;
  }
  const diff = await readDiff(flags, io);
  if (!diff.trim()) {
    io.stderr('quorum: no diff to review\n');
    return EXIT.ok;
  }
  const timeoutMs = Number(flags.timeout ?? 300) * 1000;
  const created = await client.createReview({
    diff,
    repoFullName: stringFlag(flags.repo),
    baseSha: stringFlag(flags.base),
    headSha: stringFlag(flags.head),
  });
  io.stderr(`quorum: review ${created.reviewId} queued\n`);
  const review = await waitForReview(client, created.reviewId, timeoutMs, io);
  if (!review) {
    io.stderr(`quorum: timed out after ${Math.round(timeoutMs / 1000)}s; review continues at ${created.reviewId}\n`);
    return EXIT.error;
  }
  if (review.review.status !== 'succeeded') {
    io.stderr(`quorum: review ${review.review.status}${review.review.error ? `: ${review.review.error}` : ''}\n`);
    return EXIT.error;
  }
  const artifact = (await client.getArtifact(created.reviewId)) as { artifact: ArtifactLike };
  if (flags.json) {
    io.stdout(`${JSON.stringify(artifact.artifact, null, 2)}\n`);
    io.stderr(`${humanSummary(artifact.artifact)}\n`);
  } else {
    io.stdout(`${humanSummary(artifact.artifact)}\n${humanFindings(artifact.artifact)}\n`);
  }
  return exitCodeForVerdict(artifact.artifact.verdict);
}

interface ArtifactLike {
  verdict: string;
  summary: string;
  risk: { score: number; band: string };
  findings: Array<{ id: string; severity: string; title: string; path: string; lineStart: number; category: string }>;
  degraded: string[];
}

function humanSummary(artifact: ArtifactLike): string {
  const counts = artifact.findings.reduce<Record<string, number>>((acc, finding) => {
    acc[finding.severity] = (acc[finding.severity] ?? 0) + 1;
    return acc;
  }, {});
  const parts = Object.entries(counts).map(([severity, count]) => `${count} ${severity}`);
  return [
    `Verdict: ${artifact.verdict}`,
    `Risk: ${artifact.risk.score}/100 (${artifact.risk.band})`,
    artifact.summary,
    artifact.findings.length > 0 ? `Findings: ${parts.join(', ')}` : 'Findings: none',
    artifact.degraded.length > 0 ? `Degraded: ${artifact.degraded.join(', ')}` : '',
  ].filter(Boolean).join('\n');
}

function humanFindings(artifact: ArtifactLike): string {
  if (artifact.findings.length === 0) return '';
  return artifact.findings
    .map((finding) => `  [${finding.severity}] ${finding.path}:${finding.lineStart} ${finding.title} (${finding.id})`)
    .join('\n');
}

async function waitForReview(client: QuorumClient, reviewId: string, timeoutMs: number, io: CliIo): Promise<{ review: { status: string; verdict: string | null; error: string | null } } | null> {
  const sleep = io.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const current = await client.getReview(reviewId);
    if (current.review.status === 'succeeded' || current.review.status === 'failed' || current.review.status === 'canceled') return current;
    await sleep(1000);
  }
  return null;
}

async function statusCommand(client: QuorumClient, id: string | undefined, io: CliIo): Promise<number> {
  if (!id) {
    io.stderr('quorum: status requires a review id\n');
    return EXIT.error;
  }
  const review = await client.getReview(id);
  io.stdout(`${JSON.stringify(review, null, 2)}\n`);
  return review.review.status === 'failed' ? EXIT.error : EXIT.ok;
}

async function explainCommand(client: QuorumClient, id: string | undefined, io: CliIo): Promise<number> {
  if (!id) {
    io.stderr('quorum: explain requires a finding id\n');
    return EXIT.error;
  }
  const { finding } = await client.getFinding(id);
  io.stdout(`${JSON.stringify(finding, null, 2)}\n`);
  return EXIT.ok;
}

async function policyCommand(client: QuorumClient, rest: string[], flags: Record<string, string | boolean>, io: CliIo): Promise<number> {
  if (rest[0] !== 'simulate') {
    io.stderr('quorum: policy supports "simulate"\n');
    return EXIT.error;
  }
  const diff = await readDiff(flags, io);
  const result = await client.simulate(diff);
  io.stdout(`${JSON.stringify(result, null, 2)}\n`);
  return EXIT.ok;
}

async function authCommand(rest: string[], flags: Record<string, string | boolean>, io: CliIo): Promise<number> {
  if (rest[0] === 'login') {
    if (typeof flags.key !== 'string' || !flags.key) {
      io.stderr('quorum: auth login requires --key\n');
      return EXIT.error;
    }
    const current = await loadConfig();
    await saveConfig({ apiUrl: typeof flags['api-url'] === 'string' ? flags['api-url'] : current.apiUrl, apiKey: flags.key });
    io.stderr('quorum: credentials saved\n');
    return EXIT.ok;
  }
  if (rest[0] === 'logout') {
    await clearConfig();
    io.stderr('quorum: credentials cleared\n');
    return EXIT.ok;
  }
  io.stderr('quorum: auth supports login|logout\n');
  return EXIT.error;
}

async function hookCommand(rest: string[], flags: Record<string, string | boolean>, io: CliIo): Promise<number> {
  if (rest[0] !== 'install') {
    io.stderr('quorum: hook supports "install"\n');
    return EXIT.error;
  }
  const hookPath = join(io.cwd, '.git', 'hooks', 'pre-push');
  const script = `#!/bin/sh\n# installed by quorum\nexec quorum review --staged\n`;
  try {
    const existing = await readFile(hookPath, 'utf8');
    if (!existing.includes('installed by quorum') && !flags.force) {
      io.stderr(`quorum: ${hookPath} exists; re-run with --force to replace\n`);
      return EXIT.error;
    }
  } catch {
    await mkdir(join(io.cwd, '.git', 'hooks'), { recursive: true });
  }
  await writeFile(hookPath, script, { mode: 0o755 });
  await chmod(hookPath, 0o755).catch(() => undefined);
  io.stderr(`quorum: installed ${hookPath}\n`);
  return EXIT.ok;
}

async function readDiff(flags: Record<string, string | boolean>, io: CliIo): Promise<string> {
  if (typeof flags.diff === 'string') return readFile(flags.diff, 'utf8');
  if (flags.stdin) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString('utf8');
  }
  const args = ['diff', '--no-color'];
  if (flags.staged) args.push('--cached');
  if (typeof flags.base === 'string') args.push(flags.base);
  const result = spawnSync('git', args, { cwd: io.cwd, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr?.trim() || 'git diff failed');
  return result.stdout;
}

function stringFlag(value: string | boolean | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function parseFlags(args: string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (!arg.startsWith('--')) continue;
    const [rawKey, inline] = arg.slice(2).split('=', 2);
    if (inline !== undefined) {
      flags[rawKey!] = inline;
      continue;
    }
    const next = args[index + 1];
    if (next && !next.startsWith('--')) {
      flags[rawKey!] = next;
      index += 1;
    } else {
      flags[rawKey!] = true;
    }
  }
  return flags;
}

const isDirect = process.argv[1]?.endsWith('/index.ts') || process.argv[1]?.endsWith('/index.js') || process.argv[1]?.endsWith('/quorum');
if (isDirect) {
  runCli(process.argv.slice(2), {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    env: process.env,
    cwd: process.cwd(),
  }).then((code) => process.exit(code));
}
