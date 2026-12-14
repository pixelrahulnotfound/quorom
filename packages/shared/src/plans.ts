import { z } from 'zod';

export const PLAN_TIERS = ['open_source', 'team', 'enterprise'] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  priceMonthlyUsd: number | null;
  includedSeats: number;
  maxPrivateRepos: number | null;
  maxMonthlyReviews: number | null;
  rateLimitPerMinute: number;
  trialDays: number;
  features: {
    privateRepos: boolean;
    githubAppPublishing: boolean;
    policySimulator: boolean;
    byokLlm: boolean;
    auditExport: boolean;
    sso: boolean;
  };
}

export const PLAN_CATALOG: Record<PlanTier, PlanDefinition> = {
  open_source: {
    id: 'open_source',
    name: 'Open source',
    priceMonthlyUsd: 0,
    includedSeats: 3,
    maxPrivateRepos: 0,
    maxMonthlyReviews: 200,
    rateLimitPerMinute: 60,
    trialDays: 0,
    features: {
      privateRepos: false,
      githubAppPublishing: true,
      policySimulator: true,
      byokLlm: true,
      auditExport: false,
      sso: false,
    },
  },
  team: {
    id: 'team',
    name: 'Team',
    priceMonthlyUsd: 24,
    includedSeats: 5,
    maxPrivateRepos: 50,
    maxMonthlyReviews: 5000,
    rateLimitPerMinute: 240,
    trialDays: 14,
    features: {
      privateRepos: true,
      githubAppPublishing: true,
      policySimulator: true,
      byokLlm: true,
      auditExport: true,
      sso: false,
    },
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    priceMonthlyUsd: null,
    includedSeats: 50,
    maxPrivateRepos: null,
    maxMonthlyReviews: null,
    rateLimitPerMinute: 1200,
    trialDays: 30,
    features: {
      privateRepos: true,
      githubAppPublishing: true,
      policySimulator: true,
      byokLlm: true,
      auditExport: true,
      sso: true,
    },
  },
};

export function planFor(raw: string | null | undefined): PlanDefinition {
  if (raw === 'team' || raw === 'business') return PLAN_CATALOG.team;
  if (raw === 'enterprise') return PLAN_CATALOG.enterprise;
  return PLAN_CATALOG.open_source;
}

export const SubscriptionStatusSchema = z.enum([
  'trialing',
  'active',
  'past_due',
  'canceled',
  'unpaid',
]);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatusSchema>;

export const ByokProviderSchema = z.enum(['anthropic', 'openai', 'openai-compatible']);
export type ByokProvider = z.infer<typeof ByokProviderSchema>;
