import { describe, expect, it } from 'vitest';
import type { ProfileRecord, Repo, Store } from '@quorum/db';
import { processTasteMiningJob } from '../src/taste-mining.js';

const profile: ProfileRecord = {
  id: 'profile-1', tenantId: 'tenant-1', subjectKind: 'person', subjectId: 'octocat', scope: 'person',
  consentStatus: 'granted', visibility: 'private-owner', displayMode: 'role', activeVersionId: null,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
};
const repo: Repo = {
  id: 'repo-1', tenantId: 'tenant-1', provider: 'github', externalId: '1', fullName: 'acme/app',
  defaultBranch: 'main', isPrivate: true, language: 'TypeScript', indexStatus: 'none', createdAt: '2026-01-01T00:00:00.000Z',
};

describe('taste history mining job', () => {
  it('stores evidence-backed candidate rules as a draft version', async () => {
    const saved: Array<Record<string, unknown>> = [];
    const store = {
      getProfile: async () => profile,
      listRepos: async () => [repo],
      putProfileVersion: async (input: Record<string, unknown>) => {
        saved.push(input);
        return { id: 'version-1', version: 1, status: 'draft' };
      },
    } as unknown as Store;
    const source = {
      async *listUserReviewComments(repoName: string, login: string, _since: string, _max: number) {
        expect(repoName).toBe('acme/app');
        expect(login).toBe('octocat');
        yield { id: '1', url: 'https://github.com/acme/app/pull/1#discussion_r1', path: 'src/auth.ts', body: 'Please add a test for this authentication token handling to prevent regressions.', createdAt: '2026-01-01T00:00:00.000Z', repo: repoName };
        yield { id: '2', url: 'https://github.com/acme/app/pull/2#discussion_r2', path: 'src/auth.ts', body: 'Please add test coverage for token authentication paths to prevent future regressions.', createdAt: '2026-01-02T00:00:00.000Z', repo: repoName };
      },
    };

    const result = await processTasteMiningJob(store, source, {
      tenantId: 'tenant-1', profileId: profile.id, repoIds: [repo.id], sinceISO: '2025-12-01T00:00:00.000Z',
    }, new Date('2026-01-03T00:00:00.000Z'));

    expect(result).toMatchObject({ profileVersionId: 'version-1', comments: 2, rules: 1, exemplars: 1 });
    expect(saved[0]).toMatchObject({ status: 'draft', rules: [{ category: 'security', confidence: expect.any(Number) }], exemplars: [{ category: 'security' }] });
    expect(saved[0]?.body).toMatchObject({ schema: 'quorum.taste/2', consent: { status: 'granted' }, provenance: { sources: ['history'], commentCount: 2 }, rules: [{ status: 'candidate', ownerApproved: false }] });
  });

  it('refuses person history mining without granted consent', async () => {
    const store = {
      getProfile: async () => ({ ...profile, consentStatus: 'requested' }),
      listRepos: async () => [repo],
      putProfileVersion: async () => { throw new Error('must not persist'); },
    } as unknown as Store;
    const source = { async *listUserReviewComments() { throw new Error('must not fetch'); } };

    await expect(processTasteMiningJob(store, source, {
      tenantId: 'tenant-1', profileId: profile.id, repoIds: [repo.id], sinceISO: '2025-12-01T00:00:00.000Z',
    })).rejects.toThrow(/requires granted consent/);
  });
});
