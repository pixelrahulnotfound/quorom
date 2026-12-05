import type { DiffFile, DiffHunk, ParsedDiff } from './types';
import { isLockfilePath, isTestPath, matchesAnyGlob } from './glob';

export function parseDiff(raw: string): ParsedDiff {
  const lines = raw.split('\n');
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldLine = 0;
  let newLine = 0;
  let oldPath: string | undefined;
  let newPath: string | undefined;

  const flush = () => {
    if (current) {
      if (!current.path) current.path = newPath ?? oldPath ?? 'unknown';
      files.push(current);
    }
    current = null;
    hunk = null;
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      flush();
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      oldPath = m?.[1];
      newPath = m?.[2];
      current = {
        path: newPath ?? oldPath ?? 'unknown',
        oldPath,
        status: 'modified',
        additions: 0,
        deletions: 0,
        hunks: [],
        isBinary: false,
      };
      continue;
    }
    if (!current) continue;

    if (!hunk) {
      if (line.startsWith('new file mode')) {
        current.status = 'added';
        continue;
      }
      if (line.startsWith('deleted file mode')) {
        current.status = 'deleted';
        continue;
      }
      if (line.startsWith('rename from ')) {
        current.oldPath = line.slice('rename from '.length).trim();
        current.status = 'renamed';
        continue;
      }
      if (line.startsWith('rename to ')) {
        current.path = line.slice('rename to '.length).trim();
        continue;
      }
      if (line.startsWith('Binary files') || line === 'GIT binary patch') {
        current.isBinary = true;
        continue;
      }
      if (line.startsWith('--- ')) {
        const p = line.slice(4).trim();
        if (p === '/dev/null') current.status = 'added';
        else current.oldPath = p.replace(/^a\//, '');
        continue;
      }
      if (line.startsWith('+++ ')) {
        const p = line.slice(4).trim();
        if (p === '/dev/null') current.status = 'deleted';
        else current.path = p.replace(/^b\//, '');
        continue;
      }
    }

    if (line.startsWith('@@ ')) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@\s?(.*)$/.exec(line);
      if (!m) continue;
      oldLine = Number(m[1]);
      newLine = Number(m[3]);
      hunk = {
        header: line,
        oldStart: oldLine,
        oldLines: Number(m[2] ?? 1),
        newStart: newLine,
        newLines: Number(m[4] ?? 1),
        enclosingSymbol: m[5]?.trim() || undefined,
        lines: [],
      };
      current.hunks.push(hunk);
      continue;
    }

    if (!hunk) continue;
    const first = line[0];
    if (first === '+') {
      hunk.lines.push({ type: 'add', content: line.slice(1), newLine });
      current.additions += 1;
      newLine += 1;
    } else if (first === '-') {
      hunk.lines.push({ type: 'del', content: line.slice(1), oldLine });
      current.deletions += 1;
      oldLine += 1;
    } else if (first === ' ') {
      hunk.lines.push({ type: 'context', content: line.slice(1), oldLine, newLine });
      oldLine += 1;
      newLine += 1;
    }
  }
  flush();
  return { files, raw };
}

export function changedPaths(diff: ParsedDiff): string[] {
  return diff.files.map((f) => f.path);
}

export function filterDiff(diff: ParsedDiff, ignorePaths: string[]): ParsedDiff {
  const files = diff.files.filter((f) => !matchesAnyGlob(f.path, ignorePaths));
  return { files, raw: diff.raw };
}

export interface LocSummary {
  loc: number;
  prodLoc: number;
  testLoc: number;
  files: DiffFile[];
}

export function diffLoc(diff: ParsedDiff, ignorePaths: string[] = []): LocSummary {
  let loc = 0;
  let prodLoc = 0;
  let testLoc = 0;
  const files: DiffFile[] = [];
  for (const file of diff.files) {
    if (matchesAnyGlob(file.path, ignorePaths)) continue;
    files.push(file);
    const changed = file.additions + file.deletions;
    loc += changed;
    if (isTestPath(file.path)) testLoc += changed;
    else prodLoc += changed;
  }
  return { loc, prodLoc, testLoc, files };
}

export interface ChangedLine {
  path: string;
  line: number;
  content: string;
}

export function addedLines(diff: ParsedDiff): ChangedLine[] {
  const out: ChangedLine[] = [];
  for (const file of diff.files) {
    for (const hunk of file.hunks) {
      for (const line of hunk.lines) {
        if (line.type === 'add' && line.newLine !== undefined) {
          out.push({ path: file.path, line: line.newLine, content: line.content });
        }
      }
    }
  }
  return out;
}

export function removedLines(diff: ParsedDiff): ChangedLine[] {
  const out: ChangedLine[] = [];
  for (const file of diff.files) {
    for (const hunk of file.hunks) {
      for (const line of hunk.lines) {
        if (line.type === 'del' && line.oldLine !== undefined) {
          out.push({ path: file.path, line: line.oldLine, content: line.content });
        }
      }
    }
  }
  return out;
}

export function hunkRanges(diff: ParsedDiff): Array<{ path: string; start: number; end: number; side: 'RIGHT' | 'LEFT' }> {
  const out: Array<{ path: string; start: number; end: number; side: 'RIGHT' | 'LEFT' }> = [];
  for (const file of diff.files) {
    for (const hunk of file.hunks) {
      out.push({
        path: file.path,
        start: hunk.newStart,
        end: hunk.newStart + Math.max(hunk.newLines, 1) - 1,
        side: 'RIGHT',
      });
      out.push({
        path: file.path,
        start: hunk.oldStart,
        end: hunk.oldStart + Math.max(hunk.oldLines, 1) - 1,
        side: 'LEFT',
      });
    }
  }
  return out;
}

export function isInsideHunk(
  diff: ParsedDiff,
  path: string,
  lineStart: number,
  lineEnd: number,
  side: 'RIGHT' | 'LEFT' = 'RIGHT',
): boolean {
  for (const file of diff.files) {
    if (file.path !== path && file.oldPath !== path) continue;
    for (const hunk of file.hunks) {
      const start = side === 'RIGHT' ? hunk.newStart : hunk.oldStart;
      const count = side === 'RIGHT' ? hunk.newLines : hunk.oldLines;
      const end = start + Math.max(count, 1) - 1;
      if (lineStart <= end && lineEnd >= start) return true;
    }
  }
  return false;
}

export function enclosingSymbol(diff: ParsedDiff, path: string, line: number): string | undefined {
  const file = diff.files.find((f) => f.path === path || f.oldPath === path);
  if (!file) return undefined;
  let best: string | undefined;
  for (const hunk of file.hunks) {
    const end = hunk.newStart + Math.max(hunk.newLines, 1) - 1;
    if (line >= hunk.newStart && line <= end) best = hunk.enclosingSymbol;
  }
  return best;
}

export function countAddedBranches(diff: ParsedDiff): number {
  const re = /\b(if|else if|for|while|switch|case|catch|\?\s|&&|\|\|)\b/;
  let count = 0;
  for (const line of addedLines(diff)) {
    if (re.test(line.content)) count += 1;
  }
  return count;
}

export function isTrivialChange(
  diff: ParsedDiff,
  ignorePaths: string[],
): { trivial: boolean; reason?: string } {
  const files = diff.files.filter((f) => !matchesAnyGlob(f.path, ignorePaths));
  if (files.length === 0) return { trivial: true, reason: 'no reviewable files' };
  const meaningful = files.filter((f) => !isLockfilePath(f.path));
  if (meaningful.length === 0) return { trivial: true, reason: 'lockfile-only' };

  const docsOnly = meaningful.every((f) => /\.(md|mdx|txt|rst)$/i.test(f.path) || f.path.startsWith('docs/'));
  if (docsOnly) return { trivial: true, reason: 'docs-only' };

  const normalize = (line: string) => line.replace(/\s+/g, '');
  let changed = 0;
  let formattingOnly = true;
  for (const file of meaningful) {
    for (const hunk of file.hunks) {
      const removed = hunk.lines.filter((l) => l.type === 'del').map((l) => l.content);
      const added = hunk.lines.filter((l) => l.type === 'add').map((l) => l.content);
      changed += removed.length + added.length;
      const normalizedRemoved = removed.map(normalize).sort().join('\n');
      const normalizedAdded = added.map(normalize).sort().join('\n');
      if (normalizedRemoved !== normalizedAdded) formattingOnly = false;
    }
  }
  if (changed > 0 && formattingOnly) return { trivial: true, reason: 'formatting-only' };
  return { trivial: false };
}

export function topFilesByLoc(diff: ParsedDiff, ignorePaths: string[], limit: number): DiffFile[] {
  return diff.files
    .filter((f) => !matchesAnyGlob(f.path, ignorePaths))
    .slice()
    .sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions))
    .slice(0, limit);
}
