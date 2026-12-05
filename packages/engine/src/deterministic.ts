import type { FindingDraft, ImpactReport, ReviewPolicy } from '@quorum/shared';
import { addedLines, diffLoc } from './diff';
import { isDependencyManifest, isTestPath, matchesAnyGlob } from './glob';
import type { DiffFile, ParsedDiff, PrMeta } from './types';

const SECRET_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: 'AWS access key', re: /AKIA[0-9A-Z]{16}/ },
  { name: 'GitHub token', re: /gh[pousr]_[A-Za-z0-9]{20,}/ },
  { name: 'Slack token', re: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'Stripe live key', re: /(?:sk|rk)_live_[A-Za-z0-9]{16,}/ },
  { name: 'Private key header', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

const DEBUG_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: 'console.log', re: /console\.log\s*\(/ },
  { name: 'debugger statement', re: /\bdebugger\b/ },
  { name: 'Python print', re: /\bprint\s*\(/ },
  { name: 'Go fmt.Println', re: /\bfmt\.Println\s*\(/ },
];

const MIGRATION_PATH = /(^|\/)(migrations?|db\/migrate|schema)(\/|\.|$)/i;

function firstLine(file: DiffFile): number {
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.type === 'add' && line.newLine) return line.newLine;
    }
    return hunk.newStart;
  }
  return 1;
}

function draft(partial: Omit<FindingDraft, 'confidence' | 'side'> & { confidence?: number; side?: 'RIGHT' | 'LEFT' }): FindingDraft {
  return {
    confidence: partial.confidence ?? 0.95,
    side: partial.side ?? 'RIGHT',
    ...partial,
  };
}

export interface DeterministicInput {
  pr: PrMeta;
  diff: ParsedDiff;
  impact: ImpactReport | null;
  policy: ReviewPolicy;
}

export interface DeterministicOutput {
  findings: FindingDraft[];
  notes: string[];
}

export function runDeterministicChecks(input: DeterministicInput): DeterministicOutput {
  const { diff, impact, policy } = input;
  const findings: FindingDraft[] = [];
  const notes: string[] = [];
  const files = diff.files.filter((f) => !matchesAnyGlob(f.path, policy.ignore.paths));
  const loc = diffLoc(diff, policy.ignore.paths);

  if (impact) {
    const callerBySymbol = new Map(impact.callersOutsideDiff.map((c) => [c.symbol, c.callers]));
    const flaggedSymbols = new Set<string>();

    for (const symbol of impact.changedSymbols) {
      const callers = callerBySymbol.get(symbol.name) ?? [];
      if (symbol.change === 'removed' && callers.length > 0) {
        const onlyTests = callers.every((c) => isTestPath(c.path));
        flaggedSymbols.add(symbol.name);
        findings.push(
          draft({
            category: 'correctness',
            severity: onlyTests ? 'major' : 'blocker',
            path: symbol.path,
            lineStart: firstLine(files.find((f) => f.path === symbol.path) ?? { hunks: [] } as unknown as DiffFile),
            lineEnd: firstLine(files.find((f) => f.path === symbol.path) ?? { hunks: [] } as unknown as DiffFile),
            title: `Removed symbol still referenced: ${symbol.name}`,
            body: `\`${symbol.name}\` was removed or renamed in this diff, but ${callers.length} caller(s) outside the diff still reference it (${callers
              .slice(0, 3)
              .map((c) => `\`${c.path}\``)
              .join(', ')}). Update the callers or keep a compatibility shim.`,
            evidence: [
              { kind: 'codegraph', ref: `C:symbol:${symbol.name}`, detail: 'changed symbol removed at PR head' },
              ...callers.slice(0, 3).map((c) => ({ kind: 'codegraph' as const, ref: `C:caller:${c.path}:${c.name}` })),
              { kind: 'diff', ref: `H:${symbol.path}:${firstLine(files.find((f) => f.path === symbol.path) ?? ({ hunks: [] } as unknown as DiffFile))}` },
            ],
          }),
        );
      }

      if (symbol.change === 'signature_changed' && callers.length > 0) {
        flaggedSymbols.add(symbol.name);
        const line = firstLine(files.find((f) => f.path === symbol.path) ?? ({ hunks: [] } as unknown as DiffFile));
        findings.push(
          draft({
            category: 'api-contract',
            severity: 'major',
            path: symbol.path,
            lineStart: line,
            lineEnd: line,
            title: `Signature changed with stale callers: ${symbol.name}`,
            body: `The signature of \`${symbol.name}\` changed and at least one caller outside this diff was not updated (${callers
              .slice(0, 3)
              .map((c) => `\`${c.path}\``)
              .join(', ')}).`,
            evidence: [
              { kind: 'codegraph', ref: `C:symbol:${symbol.name}`, detail: 'signature changed' },
              ...callers.slice(0, 3).map((c) => ({ kind: 'codegraph' as const, ref: `C:caller:${c.path}:${c.name}` })),
              { kind: 'diff', ref: `H:${symbol.path}:${line}` },
            ],
          }),
        );
      }

      if (symbol.exported && symbol.change !== 'added' && impact.publicApiChanged && !flaggedSymbols.has(symbol.name)) {
        flaggedSymbols.add(symbol.name);
        const line = firstLine(files.find((f) => f.path === symbol.path) ?? ({ hunks: [] } as unknown as DiffFile));
        findings.push(
          draft({
            category: 'api-contract',
            severity: 'major',
            path: symbol.path,
            lineStart: line,
            lineEnd: line,
            title: `Public API changed: ${symbol.name}`,
            body: `Exported symbol \`${symbol.name}\` changed. Confirm this is intentional and that a changelog or version bump accompanies the change.`,
            evidence: [
              { kind: 'codegraph', ref: `C:symbol:${symbol.name}`, detail: 'exported symbol changed' },
              { kind: 'diff', ref: `H:${symbol.path}:${line}` },
            ],
          }),
        );
      }

      if (symbol.exported && symbol.change === 'added' && !impact.affectedTests.some((t) => t.toLowerCase().includes(symbol.name.toLowerCase()))) {
        const line = firstLine(files.find((f) => f.path === symbol.path) ?? ({ hunks: [] } as unknown as DiffFile));
        findings.push(
          draft({
            category: 'testing',
            severity: 'minor',
            path: symbol.path,
            lineStart: line,
            lineEnd: line,
            title: `New exported symbol has no referencing test: ${symbol.name}`,
            body: `\`${symbol.name}\` is newly exported but no affected test references it. Add a focused test for the new behavior.`,
            evidence: [
              { kind: 'codegraph', ref: `C:symbol:${symbol.name}`, detail: 'new exported symbol' },
              { kind: 'diff', ref: `H:${symbol.path}:${line}` },
            ],
          }),
        );
      }
    }

    if (impact.impactedSymbolCount >= policy.triggers.blastRadiusSymbols) {
      notes.push(
        `Blast radius ${impact.impactedSymbolCount} symbols across ${impact.impactedFiles.length} files exceeds the ${policy.triggers.blastRadiusSymbols}-symbol threshold.`,
      );
    }
  }

  const added = addedLines(diff);

  for (const file of files) {
    if (MIGRATION_PATH.test(file.path)) {
      const rollback = file.hunks.some((h) =>
        h.lines.some(
          (l) => l.type === 'add' && /\b(down|rollback|revert|DROP|undo)\b/i.test(l.content),
        ),
      );
      const codeChange = files.some((f) => f.path !== file.path && !MIGRATION_PATH.test(f.path) && !isTestPath(f.path));
      if (!rollback) {
        findings.push(
          draft({
            category: 'data-migration',
            severity: 'major',
            path: file.path,
            lineStart: firstLine(file),
            lineEnd: firstLine(file),
            title: 'Migration has no reversible/down step',
            body: `This migration changes the schema without an obvious down/rollback step${codeChange ? '' : ' or a matching application code change'}. Add a reversible path or document why it is irreversible.`,
            evidence: [{ kind: 'diff', ref: `H:${file.path}:${firstLine(file)}` }],
          }),
        );
      }
    }

    if (isDependencyManifest(file.path)) {
      findings.push(
        draft({
          category: 'dependency',
          severity: 'minor',
          path: file.path,
          lineStart: firstLine(file),
          lineEnd: firstLine(file),
          title: 'Dependency manifest changed',
          body: 'A dependency manifest changed. Confirm the new or updated packages are pinned, licensed appropriately and reflected in the lockfile.',
          evidence: [{ kind: 'diff', ref: `H:${file.path}:${firstLine(file)}` }],
        }),
      );
    }

    if (file.additions > 120 && !isTestPath(file.path)) {
      findings.push(
        draft({
          category: 'design',
          severity: 'minor',
          path: file.path,
          lineStart: firstLine(file),
          lineEnd: firstLine(file),
          title: 'Large addition in a single file',
          body: `${file.additions} added lines in one file. Consider splitting this into smaller, reviewable units.`,
          evidence: [{ kind: 'diff', ref: `H:${file.path}:${firstLine(file)}` }],
        }),
      );
    }
  }

  for (const line of added) {
    if (isTestPath(line.path)) continue;
    for (const secret of SECRET_PATTERNS) {
      if (secret.re.test(line.content) && !/example|placeholder|redacted|xxxx/i.test(line.content)) {
        findings.push(
          draft({
            category: 'security',
            severity: 'blocker',
            confidence: 0.99,
            path: line.path,
            lineStart: line.line,
            lineEnd: line.line,
            title: `Possible committed secret (${secret.name})`,
            body: 'A high-confidence secret pattern was added. Remove it from the diff, rotate the credential and use a secret manager.',
            evidence: [{ kind: 'diff', ref: `H:${line.path}:${line.line}`, detail: 'added line matches secret detector' }],
          }),
        );
      }
    }

    for (const debug of DEBUG_PATTERNS) {
      if (debug.re.test(line.content)) {
        findings.push(
          draft({
            category: 'readability',
            severity: 'nit',
            confidence: 0.9,
            path: line.path,
            lineStart: line.line,
            lineEnd: line.line,
            title: `Debug leftover: ${debug.name}`,
            body: `Remove the ${debug.name} debug statement before merging.`,
            evidence: [{ kind: 'diff', ref: `H:${line.path}:${line.line}` }],
          }),
        );
        break;
      }
    }
  }

  if (loc.loc > 0) {
    notes.push(`Reviewed ${loc.loc} changed lines across ${loc.files.length} files.`);
  }

  return { findings, notes };
}
