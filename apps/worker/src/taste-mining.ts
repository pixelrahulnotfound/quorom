import { distill, type MinedCommentLike } from '@quorum/taste';
import type { Json, Store } from '@quorum/db';

export interface MineTasteProfileJob {
  tenantId: string;
  profileId: string;
  repoIds: string[];
  sinceISO: string;
}

export interface ReviewHistorySource {
  listUserReviewComments(repo: string, login: string, sinceISO: string, max: number): AsyncIterable<{
    id: string;
    url: string;
    path: string;
    body: string;
    diffHunk?: string;
    createdAt: string;
    repo: string;
  }>;
}

export async function processTasteMiningJob(
  store: Store,
  source: ReviewHistorySource,
  job: MineTasteProfileJob,
  now = new Date(),
): Promise<{ profileVersionId: string; comments: number; rules: number; exemplars: number }> {
  const profile = await store.getProfile(job.tenantId, job.profileId);
  if (!profile) throw new Error('taste profile not found');
  if (profile.scope === 'person' && profile.consentStatus !== 'granted') {
    throw new Error('person-scoped taste mining requires granted consent');
  }
  if (profile.consentStatus === 'revoked') throw new Error('taste profile consent has been revoked');

  const connectedRepos = await store.listRepos(job.tenantId);
  const selected = connectedRepos.filter((repo) => job.repoIds.includes(repo.id));
  if (selected.length !== job.repoIds.length || selected.length === 0) throw new Error('taste mining references unavailable repositories');

  const comments: MinedCommentLike[] = [];
  for (const repo of selected) {
    const remaining = 800 - comments.length;
    if (remaining <= 0) break;
    for await (const comment of source.listUserReviewComments(repo.fullName, profile.subjectId, job.sinceISO, remaining)) {
      comments.push({
        id: comment.id,
        url: comment.url,
        author: profile.subjectId,
        isBot: /\[bot\]$/i.test(profile.subjectId),
        path: comment.path,
        body: comment.body,
        diffHunk: comment.diffHunk,
        createdAt: comment.createdAt,
      });
      if (comments.length >= 800) break;
    }
  }

  const mined = distill(comments);
  const verbosity = mined.stats.verbosity < 0.33 ? 'terse' : mined.stats.verbosity >= 0.66 ? 'detailed' : 'balanced';
  const body = {
    schema: 'quorum.taste/2',
    id: profile.id,
    tenantId: job.tenantId,
    subject: { kind: profile.subjectKind, id: profile.subjectId, label: profile.subjectId },
    scope: profile.scope,
    consent: { status: profile.consentStatus },
    visibility: profile.visibility,
    displayMode: profile.displayMode,
    version: 1,
    status: 'draft',
    focus: [...new Set(mined.rules.map((rule) => rule.category))],
    rules: mined.rules,
    severityCalibration: {},
    suppressions: [],
    style: { verbosity, tone: 'direct', asksQuestions: mined.stats.questionRate, suggestsPatches: mined.stats.patchSuggestionRate },
    exemplars: mined.exemplars,
    provenance: {
      sources: ['history'],
      commentCount: comments.length,
      repos: selected.map((repo) => repo.fullName),
      from: job.sinceISO,
      to: now.toISOString(),
      minedAt: now.toISOString(),
      model: 'deterministic',
    },
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  const version = await store.putProfileVersion({
    tenantId: job.tenantId,
    profileId: profile.id,
    body,
    status: 'draft',
    rules: mined.rules.map((rule) => ({
      category: rule.category,
      statement: rule.statement,
      severity: rule.defaultSeverity,
      confidence: rule.confidence,
      evidence: rule.evidence as unknown as Json,
    })),
    exemplars: mined.exemplars.map((exemplar) => ({
      body: exemplar.body,
      diffContext: exemplar.diffContext,
      category: exemplar.category,
      evidence: exemplar.evidence as unknown as Json,
    })),
  });
  return { profileVersionId: version.id, comments: comments.length, rules: mined.rules.length, exemplars: mined.exemplars.length };
}
