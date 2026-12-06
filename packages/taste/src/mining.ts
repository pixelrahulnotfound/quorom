import { createHash } from 'node:crypto';
import type { Category, EvidenceRef, Severity, TasteExemplar, TasteRule } from './schema.js';

export interface MinedCommentLike {
  id: string;
  body: string;
  author: string;
  isBot?: boolean;
  path: string;
  diffHunk?: string;
  createdAt: string;
  url: string;
  language?: string;
}

export interface MiningOptions {
  maxItems?: number;
  maxExemplars?: number;
}

const NOISE = /^(lgtm|lgtm!|\+1|thanks|thank you|nit|ping|bump|done)\.?$/i;
const CATEGORY_KEYWORDS: Array<[Category, RegExp]> = [
  ['security', /secret|token|password|auth|injection|xss|csrf|permission|credential|encrypt/i],
  ['data-migration', /migration|migrate|backfill|schema change|reversible|down\s*migration/i],
  ['api-contract', /breaking|api contract|response shape|public api|version|deprecat|endpoint/i],
  ['concurrency', /race|deadlock|lock|concurren|thread|async|await|transaction/i],
  ['performance', /performance|slow|n\+1|o\(n|memory|cache|latency|expensive/i],
  ['tests', /test|coverage|fixture|spec|mock|assert/i],
  ['observability', /log|metric|trace|monitor|alert|observability/i],
  ['naming', /rename|naming|name should|call it|typo/i],
  ['docs', /doc|comment|readme|jsdoc|documentation/i],
  ['dependencies', /dependenc|package|version bump|lockfile|cve/i],
  ['architecture', /architect|design|layer|coupling|boundary|abstraction/i],
  ['correctness', /bug|wrong|incorrect|broken|null|undefined|error|exception|edge case|off.by.one/i],
  ['readability', /readab|simplif|duplicat|complex|refactor|extract|early return/i],
];

export function categoryFor(body: string): Category {
  for (const [category, pattern] of CATEGORY_KEYWORDS) {
    if (pattern.test(body)) return category;
  }
  return 'style';
}

export function severityHint(body: string): Severity {
  if (/security|secret|credential|must not|data loss|breaking|crash/i.test(body)) return 'major';
  if (/should|please|consider|nit/i.test(body)) return 'minor';
  return 'nit';
}

function jaccard(a: string, b: string): number {
  const left = new Set(a.toLowerCase().split(/\W+/).filter(Boolean));
  const right = new Set(b.toLowerCase().split(/\W+/).filter(Boolean));
  if (left.size === 0 && right.size === 0) return 1;
  let intersection = 0;
  for (const word of left) if (right.has(word)) intersection += 1;
  return intersection / (left.size + right.size - intersection);
}

export function filterComments(comments: MinedCommentLike[], maxItems = 800): MinedCommentLike[] {
  const kept: MinedCommentLike[] = [];
  for (const comment of comments) {
    if (comment.isBot) continue;
    const body = comment.body.trim();
    if (body.length < 20) continue;
    if (NOISE.test(body)) continue;
    if (kept.some((existing) => jaccard(existing.body, body) >= 0.8)) continue;
    kept.push(comment);
    if (kept.length >= maxItems) break;
  }
  return kept;
}

export interface StyleStats {
  nitpickiness: number;
  strictness: number;
  verbosity: number;
  questionRate: number;
  patchSuggestionRate: number;
}

export function styleStats(comments: MinedCommentLike[]): StyleStats {
  if (comments.length === 0) {
    return { nitpickiness: 0, strictness: 0, verbosity: 0, questionRate: 0, patchSuggestionRate: 0 };
  }
  const n = comments.length;
  return {
    nitpickiness: comments.filter((c) => severityHint(c.body) === 'nit').length / n,
    strictness: comments.filter((c) => /must|blocker|security|breaking|do not/i.test(c.body)).length / n,
    verbosity: Math.min(1, comments.reduce((sum, c) => sum + c.body.length, 0) / n / 400),
    questionRate: comments.filter((c) => c.body.includes('?')).length / n,
    patchSuggestionRate: comments.filter((c) => /```|suggest|instead|replace with/i.test(c.body)).length / n,
  };
}

function keyIdea(body: string): string {
  return body
    .replace(/\s+/g, ' ')
    .replace(/[`*_>#-]/g, '')
    .trim()
    .split(' ')
    .slice(0, 12)
    .join(' ')
    .toLowerCase();
}

function statementFrom(body: string): string {
  const first = body.replace(/\s+/g, ' ').trim();
  const imperative = first.charAt(0).toUpperCase() + first.slice(1);
  return imperative.length <= 200 ? imperative : `${imperative.slice(0, 197)}...`;
}

/**
 * Deterministic distillation. A fast LLM may enrich classification later, but
 * this function must always produce evidence-backed candidates that require
 * owner approval. Confidence follows the published formula and is penalized
 * by contradictory evidence in the same cluster.
 */
export function distill(comments: MinedCommentLike[], options: MiningOptions = {}): {
  rules: TasteRule[];
  exemplars: TasteExemplar[];
  stats: StyleStats;
} {
  const filtered = filterComments(comments, options.maxItems ?? 800);
  const clusters = new Map<string, MinedCommentLike[]>();
  for (const comment of filtered) {
    const category = categoryFor(comment.body);
    let matchedKey: string | null = null;
    for (const [key, cluster] of clusters) {
      if (!key.startsWith(`${category}|`)) continue;
      if (jaccard(cluster[0]!.body, comment.body) >= 0.3) {
        matchedKey = key;
        break;
      }
    }
    const key = matchedKey ?? `${category}|${keyIdea(comment.body)}`;
    const cluster = clusters.get(key) ?? [];
    cluster.push(comment);
    clusters.set(key, cluster);
  }

  const rules: TasteRule[] = [];
  const exemplars: TasteExemplar[] = [];
  let ruleIndex = 0;
  for (const [key, cluster] of clusters) {
    if (cluster.length < 2) continue;
    const category = key.split('|')[0] as Category;
    const severity = severityHint(cluster[0]!.body);
    const contradictions = cluster.filter((c) => contradiction(c.body, cluster[0]!.body)).length;
    const confidence = Math.max(0.05, Math.min(0.95, 0.25 + 0.15 * cluster.length - (contradictions > 0 ? 0.2 : 0)));
    const evidence: EvidenceRef[] = cluster.slice(0, 4).map((c) => ({ kind: 'comment', ref: c.url, excerpt: c.body.slice(0, 240), date: c.createdAt }));
    rules.push({
      id: `rule_${++ruleIndex}`,
      category,
      statement: statementFrom(cluster[0]!.body),
      defaultSeverity: severity,
      confidence: Math.round(confidence * 1000) / 1000,
      frequency: cluster.length,
      status: 'candidate',
      evidence,
      ownerApproved: false,
    });
    if (exemplars.length < (options.maxExemplars ?? 300)) {
      exemplars.push({
        id: `ex_${exemplars.length + 1}`,
        body: cluster[0]!.body.slice(0, 600),
        diffContext: cluster[0]!.diffHunk?.slice(0, 600),
        category,
        evidence: evidence.slice(0, 1),
      });
    }
  }

  return { rules, exemplars, stats: styleStats(filtered) };
}

function contradiction(a: string, b: string): boolean {
  const negative = /(don't|do not|never|avoid|no need)/i;
  return negative.test(a) !== negative.test(b) && jaccard(a, b) > 0.3;
}

export function fingerprintRule(rule: TasteRule): string {
  return createHash('sha1').update(`${rule.category}|${rule.statement.toLowerCase()}`).digest('hex');
}
