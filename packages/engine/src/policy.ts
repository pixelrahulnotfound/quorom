import {
  PolicyLevelSchema,
  ReviewPolicySchema,
  type PolicyLevel,
  type ReviewPolicy,
} from '@quorum/shared';
import { matchesGlob } from './glob';
import { DEFAULT_SENSITIVE_PATHS } from './risk';

export const DEFAULT_IGNORE_PATHS = [
  '**/*.lock',
  '**/package-lock.json',
  '**/pnpm-lock.yaml',
  '**/yarn.lock',
  '**/dist/**',
  '**/vendor/**',
  '**/*.min.*',
  '**/generated/**',
];

export const DEFAULT_POLICY: ReviewPolicy = {
  version: 1,
  levels: [
    {
      level: 1,
      id: 'l1-peer',
      name: 'Peer',
      mode: 'agent_review',
      reviewerSource: { kind: 'peer', selection: 'least_recent' },
      fallbackProfile: 'team_house_style',
      focus: ['correctness', 'error-handling', 'testing', 'readability', 'naming', 'docs'],
      enterWhen: 'always',
      humanRequired: false,
      blocking: true,
      maxComments: 8,
    },
    {
      level: 2,
      id: 'l2-lead',
      name: 'Team lead',
      mode: 'agent_review',
      reviewerSource: { kind: 'manager_of_author', hops: 1 },
      fallbackProfile: 'team_house_style',
      focus: ['design', 'consistency', 'scope', 'api-contract', 'performance', 'dependency'],
      enterWhen: ['risk_high', 'large_change', 'prior_level_blocker', 'first_time_author'],
      humanRequired: false,
      blocking: true,
      maxComments: 6,
    },
    {
      level: 3,
      id: 'l3-owner',
      name: 'Domain owner',
      mode: 'agent_review',
      reviewerSource: { kind: 'codeowners', maxOwners: 2 },
      fallbackProfile: 'team_house_style',
      focus: ['api-contract', 'data-migration', 'concurrency', 'observability'],
      enterWhen: ['sensitive_path', 'public_api', 'blast_radius'],
      humanRequired: false,
      blocking: true,
      maxComments: 5,
    },
    {
      level: 4,
      id: 'l4-guild',
      name: 'Security & architecture guild',
      mode: 'agent_brief_for_human',
      reviewerSource: { kind: 'node', nodeId: 'guild-security' },
      fallbackProfile: 'org_house_style',
      focus: ['security', 'privacy', 'design'],
      enterWhen: ['sensitive_path', 'risk_high'],
      humanRequired: true,
      blocking: false,
      maxComments: 3,
    },
  ],
  triggers: {
    riskAtLeast: 60,
    blastRadiusSymbols: 40,
    largeChangeLoc: 600,
    lowConfidenceBelow: 0.5,
    sensitivePaths: DEFAULT_SENSITIVE_PATHS,
  },
  trivial: { docsOnly: true, formattingOnly: true, stopAtLevel: 1 },
  gates: {
    checkRunName: 'Quorum',
    failOn: 'blocker',
    requireHumanAckForHumanLevels: true,
    agentApprovalCountsAsReview: false,
    failClosedOnEngineError: false,
  },
  budgets: { commentBudget: 15, nitBudget: 3, perRunCostCapUsd: 1.5, maxChangedLoc: 1500 },
  ignore: { paths: DEFAULT_IGNORE_PATHS },
  reviewDrafts: false,
};

const MODE_ORDER: Record<PolicyLevel['mode'], number> = {
  skip: 0,
  agent_review: 1,
  agent_brief_for_human: 2,
};

export function moreReviewMode(a: PolicyLevel['mode'], b: PolicyLevel['mode']): PolicyLevel['mode'] {
  return MODE_ORDER[a] >= MODE_ORDER[b] ? a : b;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function mergePolicyTightenOnly(
  org: ReviewPolicy,
  repoRaw: unknown,
  log: (message: string) => void = () => {},
): ReviewPolicy {
  if (!isRecord(repoRaw)) return org;
  const repo = repoRaw as Partial<ReviewPolicy>;
  const merged: ReviewPolicy = structuredClone(org);

  if (Array.isArray(repo.levels)) {
    const partialLevel = PolicyLevelSchema.partial().required({ level: true });
    for (const rawLevel of repo.levels) {
      const parsed = partialLevel.safeParse(rawLevel);
      if (!parsed.success) {
        log(`ignoring invalid repo policy level: ${parsed.error.message}`);
        continue;
      }
      const level = parsed.data;
      const existing = merged.levels.find((l) => l.level === level.level);
      if (!existing) {
        const full = PolicyLevelSchema.safeParse(rawLevel);
        if (!full.success) {
          log(`ignoring incomplete new repo policy level ${level.level}: ${full.error.message}`);
          continue;
        }
        merged.levels.push(full.data);
        continue;
      }
      if (level.mode) existing.mode = moreReviewMode(existing.mode, level.mode);
      if (typeof level.humanRequired === 'boolean') existing.humanRequired = existing.humanRequired || level.humanRequired;
      if (typeof level.blocking === 'boolean') existing.blocking = existing.blocking || level.blocking;
      if (level.focus) existing.focus = Array.from(new Set([...existing.focus, ...level.focus]));
      if (level.enterWhen) {
        if (existing.enterWhen !== 'always' && level.enterWhen !== 'always') {
          existing.enterWhen = Array.from(new Set([...existing.enterWhen, ...level.enterWhen]));
        } else {
          existing.enterWhen = 'always';
        }
      }
      if (typeof level.maxComments === 'number') {
        existing.maxComments = Math.min(existing.maxComments, level.maxComments);
      }
    }
  }

  const repoTriggers = repo.triggers;
  if (isRecord(repoTriggers)) {
    if (typeof repoTriggers.riskAtLeast === 'number') {
      merged.triggers.riskAtLeast = Math.min(merged.triggers.riskAtLeast, repoTriggers.riskAtLeast);
    }
    if (typeof repoTriggers.blastRadiusSymbols === 'number') {
      merged.triggers.blastRadiusSymbols = Math.min(
        merged.triggers.blastRadiusSymbols,
        repoTriggers.blastRadiusSymbols,
      );
    }
    if (typeof repoTriggers.largeChangeLoc === 'number') {
      merged.triggers.largeChangeLoc = Math.min(merged.triggers.largeChangeLoc, repoTriggers.largeChangeLoc);
    }
    if (typeof repoTriggers.lowConfidenceBelow === 'number') {
      merged.triggers.lowConfidenceBelow = Math.min(
        merged.triggers.lowConfidenceBelow,
        repoTriggers.lowConfidenceBelow,
      );
    }
    if (Array.isArray(repoTriggers.sensitivePaths)) {
      const byGlob = new Map(merged.triggers.sensitivePaths.map((p) => [p.glob, p]));
      for (const raw of repoTriggers.sensitivePaths) {
        if (!isRecord(raw) || typeof raw.glob !== 'string' || typeof raw.weight !== 'number') {
          log('ignoring invalid repo sensitive path');
          continue;
        }
        const existing = byGlob.get(raw.glob);
        if (existing) {
          existing.weight = Math.max(existing.weight, raw.weight);
          if (raw.forceLevel) {
            existing.forceLevel = Math.max(existing.forceLevel ?? 1, raw.forceLevel) as 1 | 2 | 3 | 4;
          }
        } else {
          byGlob.set(raw.glob, raw as { glob: string; weight: number; forceLevel?: 1 | 2 | 3 | 4 });
        }
      }
      merged.triggers.sensitivePaths = Array.from(byGlob.values());
    }
  }

  const repoBudgets = repo.budgets;
  if (isRecord(repoBudgets)) {
    if (typeof repoBudgets.commentBudget === 'number') {
      merged.budgets.commentBudget = Math.min(merged.budgets.commentBudget, repoBudgets.commentBudget);
    }
    if (typeof repoBudgets.nitBudget === 'number') {
      merged.budgets.nitBudget = Math.min(merged.budgets.nitBudget, repoBudgets.nitBudget);
    }
    if (typeof repoBudgets.perRunCostCapUsd === 'number') {
      merged.budgets.perRunCostCapUsd = Math.min(merged.budgets.perRunCostCapUsd, repoBudgets.perRunCostCapUsd);
    }
    if (typeof repoBudgets.maxChangedLoc === 'number') {
      merged.budgets.maxChangedLoc = Math.min(merged.budgets.maxChangedLoc, repoBudgets.maxChangedLoc);
    }
  }

  const repoGates = repo.gates;
  if (isRecord(repoGates)) {
    if (repoGates.failOn === 'major') merged.gates.failOn = 'major';
    if (repoGates.requireHumanAckForHumanLevels === true) merged.gates.requireHumanAckForHumanLevels = true;
    if (repoGates.agentApprovalCountsAsReview === false) merged.gates.agentApprovalCountsAsReview = false;
    if (repoGates.failClosedOnEngineError === true) merged.gates.failClosedOnEngineError = true;
  }

  if (isRecord(repo.ignore) && Array.isArray(repo.ignore.paths)) {
    const sensitiveGlobs = merged.triggers.sensitivePaths.map((p) => p.glob);
    const union = Array.from(new Set([...merged.ignore.paths, ...repo.ignore.paths.filter((p) => typeof p === 'string')]));
    merged.ignore.paths = union.filter((p) => !sensitiveGlobs.some((glob) => matchesGlob(p, glob)));
  }

  if (repo.reviewDrafts === true) merged.reviewDrafts = true;

  const validated = ReviewPolicySchema.safeParse(merged);
  if (!validated.success) {
    log(`merged policy invalid, keeping org policy: ${validated.error.message}`);
    return org;
  }
  return validated.data;
}

export function policyPreset(name: 'strict' | 'balanced' | 'light'): ReviewPolicy {
  const policy = structuredClone(DEFAULT_POLICY);
  if (name === 'strict') {
    policy.triggers.riskAtLeast = 40;
    policy.triggers.blastRadiusSymbols = 25;
    policy.triggers.largeChangeLoc = 300;
    policy.budgets.commentBudget = 20;
    policy.levels = policy.levels.map((l) => ({ ...l, humanRequired: l.level >= 3 ? true : l.humanRequired }));
  } else if (name === 'light') {
    policy.triggers.riskAtLeast = 75;
    policy.triggers.blastRadiusSymbols = 80;
    policy.triggers.largeChangeLoc = 1000;
    policy.budgets.commentBudget = 8;
    policy.levels = policy.levels.map((l) => (l.level >= 3 ? { ...l, mode: 'skip' as const } : l));
  }
  return policy;
}
