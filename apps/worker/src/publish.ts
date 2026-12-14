import type { GitHubAppClient } from '@quorum/github';
import type { ReviewSession, Run, Store } from '@quorum/db';
import type { ReviewResult } from '@quorum/shared';

export const COMMENT_MARKER = '<!-- quorum:review -->';

type Severity = string;

export interface PublishDeps {
  store: Store;
  client: GitHubAppClient;
  webBaseUrl?: string;
}

export interface PublishOutcome {
  degraded: string[];
  checkRunId: number | null;
  commentId: number | null;
  reviewId: number | null;
}

function annotationLevel(severity: Severity): 'failure' | 'warning' | 'notice' {
  if (severity === 'critical' || severity === 'high') return 'failure';
  if (severity === 'medium') return 'warning';
  return 'notice';
}

function conclusionFor(result: ReviewResult, verdict: string): 'success' | 'failure' | 'neutral' | 'action_required' {
  if (verdict === 'block' || result.status === 'error') return 'failure';
  if (verdict === 'needs_human') return 'action_required';
  if (verdict === 'warn' || result.findings.length > 0) return 'neutral';
  return 'success';
}

function riskEmoji(band: string): string {
  return band === 'critical' ? '🔴' : band === 'high' ? '🟠' : band === 'medium' ? '🟡' : '🟢';
}

export function buildCheckSummary(run: Run, result: ReviewResult): string {
  const lines: string[] = [];
  lines.push(`**Verdict:** ${result.status} · **Risk:** ${riskEmoji(result.risk.band)} ${result.risk.band} (${result.risk.score}/100)`);
  lines.push('');
  if (result.summary) lines.push(result.summary);
  lines.push('');
  const counts = new Map<string, number>();
  for (const finding of result.findings) counts.set(finding.severity, (counts.get(finding.severity) ?? 0) + 1);
  if (counts.size > 0) {
    lines.push(`**Findings:** ${[...counts.entries()].map(([severity, count]) => `${count} ${severity}`).join(' · ')}`);
    lines.push('');
    for (const finding of result.findings.slice(0, 10)) {
      lines.push(`- \`${finding.path}:${finding.lineStart}\` — ${finding.title} _(${finding.severity})_`);
    }
    if (result.findings.length > 10) lines.push(`- …and ${result.findings.length - 10} more`);
  } else {
    lines.push('No issues found. ✅');
  }
  if (result.degraded.length > 0) {
    lines.push('');
    lines.push(`> Degraded: ${result.degraded.join(', ')}`);
  }
  return lines.join('\n').slice(0, 60_000);
}

export function buildCommentBody(result: ReviewResult, webBaseUrl?: string): string {
  const lines: string[] = [COMMENT_MARKER];
  lines.push(`## ${riskEmoji(result.risk.band)} Quorum review — ${result.status}`);
  lines.push('');
  if (result.summary) lines.push(result.summary, '');
  if (result.findings.length === 0) {
    lines.push('No issues found in this revision.');
  } else {
    lines.push('<details><summary>Findings</summary>', '');
    for (const finding of result.findings.slice(0, 25)) {
      lines.push(`- **${finding.severity}** \`${finding.path}:${finding.lineStart}\` — ${finding.title}`);
    }
    lines.push('', '</details>');
  }
  if (webBaseUrl) lines.push('', `[Open in Quorum](${webBaseUrl.replace(/\/$/, '')})`);
  return lines.join('\n').slice(0, 60_000);
}

/**
 * Publishes a completed review back to the pull request: a check run with
 * annotations, an inline review for findings that can be anchored to the diff,
 * and a summary issue comment. Failures are captured per surface so a partial
 * GitHub outage degrades the publication instead of losing the review.
 */
export async function publishGithubReview(
  deps: PublishDeps,
  run: Run,
  session: ReviewSession,
  result: ReviewResult,
  verdict: string,
): Promise<PublishOutcome> {
  const degraded: string[] = [];
  const { store, client } = deps;
  const outcome: PublishOutcome = { degraded, checkRunId: null, commentId: null, reviewId: null };

  if (session.source !== 'github' || !session.prNumber) {
    return outcome;
  }

  const existing = await store.getPublication(run.tenantId, run.id).catch(() => null);
  const annotations = result.findings
    .filter((finding) => finding.path && finding.lineStart >= 1)
    .slice(0, 50)
    .map((finding) => ({
      path: finding.path,
      startLine: Math.max(1, finding.lineStart),
      endLine: Math.max(finding.lineStart, finding.lineEnd),
      level: annotationLevel(finding.severity),
      message: `${finding.body}${finding.suggestion ? `\n\nSuggestion: ${finding.suggestion}` : ''}`.slice(0, 4000),
      title: finding.title.slice(0, 120),
    }));

  const checkInput = {
    repo: session.repoFullName,
    headSha: session.headSha,
    status: 'completed' as const,
    conclusion: conclusionFor(result, verdict),
    title: `Quorum review: ${result.status}`,
    summary: buildCheckSummary(run, result),
    externalId: run.id,
    ...(deps.webBaseUrl ? { detailsUrl: `${deps.webBaseUrl.replace(/\/$/, '')}/runs/${run.id}` } : {}),
    annotations,
  };

  try {
    if (existing?.checkRunId) {
      await client.updateCheckRun(existing.checkRunId, checkInput);
      outcome.checkRunId = existing.checkRunId;
    } else {
      outcome.checkRunId = await client.createCheckRun(checkInput);
    }
  } catch (error) {
    degraded.push('github_check_run');
    console.warn('[worker] check run publish failed', error instanceof Error ? error.message : error);
  }

  const inlineComments = result.findings
    .filter((finding) => finding.path && finding.lineEnd >= 1)
    .slice(0, 30)
    .map((finding) => ({
      path: finding.path,
      line: Math.max(1, finding.lineEnd),
      side: finding.side === 'LEFT' ? ('LEFT' as const) : ('RIGHT' as const),
      body: `**${finding.severity.toUpperCase()}** — ${finding.title}\n\n${finding.body}${finding.suggestion ? `\n\n\`\`\`suggestion\n${finding.suggestion}\n\`\`\`` : ''}`.slice(0, 8000),
    }));

  if (inlineComments.length > 0) {
    try {
      outcome.reviewId = await client.createReview({
        repo: session.repoFullName,
        number: session.prNumber,
        commitSha: session.headSha,
        body: result.summary.slice(0, 4000),
        comments: inlineComments,
      });
    } catch (error) {
      degraded.push('github_inline_review');
      console.warn('[worker] inline review publish failed', error instanceof Error ? error.message : error);
    }
  }

  try {
    const body = buildCommentBody(result, deps.webBaseUrl);
    outcome.commentId = await client.postIssueComment({ repo: session.repoFullName, number: session.prNumber }, body);
  } catch (error) {
    degraded.push('github_comment');
    console.warn('[worker] summary comment publish failed', error instanceof Error ? error.message : error);
  }

  const status = degraded.length === 0 ? 'published' : 'degraded';
  try {
    await store.putPublication(run.tenantId, run.id, {
      checkRunId: outcome.checkRunId ?? existing?.checkRunId ?? null,
      reviewId: outcome.reviewId ?? existing?.reviewId ?? null,
      commentId: outcome.commentId ?? existing?.commentId ?? null,
      status,
      error: degraded.length > 0 ? degraded.join(',') : null,
    });
  } catch (error) {
    console.warn('[worker] publication record failed', error instanceof Error ? error.message : error);
  }

  return outcome;
}
