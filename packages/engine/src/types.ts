import type {
  ContextBundle,
  Finding,
  ImpactReport,
  RepoPrimer,
  ReviewPolicy,
  TasteProfile,
  TenantSettings,
} from '@quorum/shared';

export interface PrMeta {
  id: number;
  number: number;
  title: string;
  body: string;
  authorLogin: string;
  state: 'open' | 'closed' | 'merged' | 'draft';
  baseRef: string;
  headRef: string;
  baseSha: string;
  headSha: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  htmlUrl: string;
  repoFullName: string;
  draft: boolean;
  labels: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DiffLine {
  type: 'add' | 'del' | 'context';
  content: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  enclosingSymbol?: string;
  lines: DiffLine[];
}

export interface DiffFile {
  path: string;
  oldPath?: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
  isBinary: boolean;
}

export interface ParsedDiff {
  files: DiffFile[];
  raw: string;
}

export interface Identity {
  id: string;
  githubLogin: string;
  atlassianAccountId?: string | null;
  displayName?: string | null;
  isBot: boolean;
  linkStatus: 'asserted' | 'confirmed';
}

export interface OrgNode {
  id: string;
  type: 'person' | 'team' | 'role';
  name: string;
  parentId?: string | null;
  identityId?: string | null;
  profileId?: string | null;
  attrs?: Record<string, unknown>;
}

export interface ProfileRecord {
  id: string;
  scope: 'person' | 'team' | 'org';
  ownerIdentityId?: string | null;
  name: string;
  consentStatus: 'none' | 'requested' | 'granted' | 'revoked';
  displayMode: 'role' | 'attributed';
  activeVersionId?: string | null;
  activeVersion?: number | null;
  body: TasteProfile | null;
}

export interface ReviewComment {
  id: string;
  path: string;
  line?: number;
  body: string;
  author: string;
}

export interface ReviewInput {
  runId: string;
  tenantId: string;
  pr: PrMeta;
  diff: ParsedDiff;
  codeowners: string | null;
  repoPolicy: unknown | null;
  orgPolicy: ReviewPolicy;
  org: {
    nodes: OrgNode[];
    identities: Identity[];
    profiles: ProfileRecord[];
  };
  impact: ImpactReport | null;
  primer: RepoPrimer | null;
  context: ContextBundle | null;
  contextDegraded: boolean;
  settings: TenantSettings;
  llmEnabled: boolean;
  priorFindings?: Finding[];
  humanComments?: ReviewComment[];
  novelty?: number;
  isFirstTimeAuthor?: boolean;
  now?: Date;
}

export interface StageLog {
  runId: string;
  stage: string;
  ms: number;
  tokensIn: number;
  tokensOut: number;
  usd: number;
  degraded?: string[];
}

export interface Fact {
  id: string;
  kind: 'diff' | 'codegraph' | 'jira' | 'confluence' | 'twg' | 'deepwiki' | 'taste_rule' | 'exemplar' | 'prior_finding';
  text: string;
}

export interface HunkRange {
  path: string;
  newStart: number;
  newEnd: number;
}
