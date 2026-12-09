import type { Brief, Finding, ReviewResult } from '@quorum/shared';

export type { Brief, Finding, ReviewResult };

export interface RunRecord {
  id: string;
  repo: string;
  prNumber: number;
  status: string;
  result: ReviewResult | null;
  error: string | null;
  createdAt: string;
}

export interface DemoLoad {
  tenantId: string;
  repo: string;
  prNumber: number;
  files: number;
  prUrl: string;
}

export interface DemoStatus {
  runs: RunRecord[];
  latest: RunRecord | null;
}

export type ChainLevel = ReviewResult['chain'][number];
