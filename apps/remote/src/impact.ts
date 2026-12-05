import type { ImpactReport } from '@quorum/shared';
import { DEMO_IMPACT } from '@quorum/engine';
import type { ImpactPort } from '@quorum/engine';

const EXPORT_PATTERN =
  /export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/;

export class HeuristicImpact implements ImpactPort {
  async analyze(input: Parameters<ImpactPort['analyze']>[0]): Promise<ImpactReport | null> {
    if (input.repo === 'quorum-demo/shop-api') return structuredClone(DEMO_IMPACT);
    if (input.diff.files.length === 0) return null;
    const symbols = new Map<string, ImpactReport['changedSymbols'][number]>();
    for (const file of input.diff.files) {
      for (const hunk of file.hunks) {
        for (const line of hunk.lines) {
          if (line.type === 'context') continue;
          const match = EXPORT_PATTERN.exec(line.content);
          if (!match) continue;
          const name = match[1]!;
          const id = `${file.path}:${name}`;
          const existing = symbols.get(id);
          const change = line.type === 'add' ? 'added' : 'removed';
          if (!existing) {
            symbols.set(id, { id, name, kind: 'export', path: file.path, exported: true, change });
          } else if (existing.change !== change) {
            existing.change = 'modified';
          }
        }
      }
    }
    const changedSymbols = [...symbols.values()];
    const changedFiles = input.diff.files.map((file) => file.path);
    return {
      changedSymbols,
      callersOutsideDiff: [],
      impactedSymbolCount: changedSymbols.length,
      impactedFiles: changedFiles,
      crossModuleEdges: 0,
      publicApiChanged: changedSymbols.some((symbol) => symbol.exported),
      affectedTests: [],
      testsInDiff: changedFiles.filter((path) => /(^|\/)(test|tests|__tests__)\//.test(path)),
      notable: [],
      truncated: false,
      tool: { name: 'heuristic-export-scan', version: '1' },
      durationMs: 0,
    };
  }
}
