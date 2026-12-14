import type { ZodType } from 'zod';
import type { ImpactReport } from '@quorum/shared';
import type { ParsedDiff, PrMeta, ReviewComment } from './types';

export type LLMStage =
  | 'triage'
  | 'classify'
  | 'distill'
  | 'persona'
  | 'adjudicate'
  | 'verify'
  | 'primer'
  | 'brief'
  | 'concierge'
  | 'precheck';

export interface LLMUsage {
  in: number;
  out: number;
  usd: number;
}

export interface LLMRequest<T> {
  stage: LLMStage;
  model: 'fast' | 'review';
  system: string;
  user: string;
  schema: ZodType<T, any, any>;
  maxOutputTokens: number;
  temperature: number;
  cacheKey?: string;
  signal?: AbortSignal;
}

export interface LLMPort {
  generateJson<T>(request: LLMRequest<T>): Promise<{ data: T; usage: LLMUsage }>;
}

export interface PullRequestRef {
  repo: string;
  number: number;
}

export interface MinedComment {
  id: string;
  url: string;
  path: string;
  body: string;
  diffHunk?: string;
  createdAt: string;
  repo: string;
}

export interface GitHostPort {
  getPullRequest(ref: PullRequestRef): Promise<PrMeta>;
  getDiff(ref: PullRequestRef): Promise<ParsedDiff>;
  listReviewComments(ref: PullRequestRef): Promise<ReviewComment[]>;
  getFile(repo: string, path: string, ref: string): Promise<string | null>;
  createCheckRun(input: {
    repo: string;
    headSha: string;
    status: 'queued' | 'in_progress' | 'completed';
    conclusion?: 'success' | 'failure' | 'neutral' | 'action_required';
    title: string;
    summary: string;
    detailsUrl?: string;
    externalId?: string;
    annotations?: Array<{ path: string; startLine: number; endLine: number; level: 'failure' | 'warning' | 'notice'; message: string; title: string }>;
  }): Promise<number>;
  createReview(input: {
    repo: string;
    number: number;
    commitSha: string;
    body: string;
    comments: Array<{ path: string; line: number; side: 'RIGHT' | 'LEFT'; body: string }>;
  }): Promise<number>;
  postIssueComment(ref: PullRequestRef, body: string): Promise<number>;
  updateComment(id: number, body: string): Promise<void>;
  resolveThread(threadNodeId: string): Promise<void>;
  listUserReviewComments(repo: string, login: string, sinceISO: string, max: number): AsyncIterable<MinedComment>;
}

export interface SymbolRef {
  id: string;
  name: string;
  kind?: string;
  path: string;
  startLine?: number;
  endLine?: number;
  exported?: boolean;
  signature?: string;
}

export interface CodeGraphPort {
  ensureIndex(input: {
    repoDir: string;
    commitSha: string;
    timeoutS: number;
  }): Promise<{ ok: boolean; tool: { name: string; version: string }; files: number; symbols: number; ms: number }>;
  symbolsInFile(path: string): Promise<SymbolRef[]>;
  callers(symbolId: string, depth?: number): Promise<SymbolRef[]>;
  callees(symbolId: string, depth?: number): Promise<SymbolRef[]>;
  impact(symbolId: string, options?: { depth?: number; cap?: number }): Promise<SymbolRef[]>;
  search(query: string, limit?: number): Promise<SymbolRef[]>;
  context(topicOrSymbol: string): Promise<string>;
  affectedTests(files: string[]): Promise<string[]>;
}

export interface RepoKnowledgePort {
  status(repo: string): Promise<'indexed' | 'not_indexed' | 'unavailable'>;
  structure(repo: string): Promise<string[]>;
  page(repo: string, topic: string): Promise<string>;
  ask(repo: string, question: string, options: { timeoutMs: number }): Promise<{ answer: string }>;
}

export interface ClockPort {
  now(): Date;
}

export interface ImpactPort {
  analyze(input: {
    repo: string;
    headSha: string;
    diff: ParsedDiff;
    installationToken?: string;
  }): Promise<ImpactReport | null>;
}
