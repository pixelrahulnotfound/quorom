import type { ParsedDiff, PrMeta, ReviewComment } from '@quorum/engine';
import { DEMO_CODEOWNERS, DEMO_DIFF, DEMO_PR } from '@quorum/engine';
import type { GitHostPort, MinedComment, PullRequestRef } from '@quorum/engine';

export class FixtureGitHub implements GitHostPort {
  constructor(
    private readonly pr: PrMeta = DEMO_PR,
    private readonly diff: ParsedDiff = DEMO_DIFF,
    private readonly codeowners: string | null = DEMO_CODEOWNERS,
  ) {}

  async getPullRequest(_ref: PullRequestRef): Promise<PrMeta> {
    return structuredClone(this.pr);
  }

  async getDiff(_ref: PullRequestRef): Promise<ParsedDiff> {
    return structuredClone(this.diff);
  }

  async listReviewComments(_ref: PullRequestRef): Promise<ReviewComment[]> {
    return [];
  }

  async getFile(_repo: string, path: string, _ref: string): Promise<string | null> {
    if (path === '.github/CODEOWNERS' || path === 'CODEOWNERS') return this.codeowners;
    return null;
  }

  async createCheckRun(_input: Parameters<GitHostPort['createCheckRun']>[0]): Promise<number> {
    return 1;
  }

  async createReview(_input: Parameters<GitHostPort['createReview']>[0]): Promise<number> {
    return 1;
  }

  async postIssueComment(_ref: PullRequestRef, _body: string): Promise<number> {
    return 1;
  }

  async updateComment(_id: number, _body: string): Promise<void> {
    return;
  }

  async resolveThread(_threadNodeId: string): Promise<void> {
    return;
  }

  async *listUserReviewComments(
    _repo: string,
    _login: string,
    _sinceISO: string,
    _max: number,
  ): AsyncIterable<MinedComment> {
    return;
  }
}
