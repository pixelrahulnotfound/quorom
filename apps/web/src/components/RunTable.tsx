import type { RunRecord } from '../types';
import { Link } from '../router';
import {
  formatNumber,
  prUrl,
  statusLabel,
  statusTone,
  timeAgo,
  verdictLabel,
  verdictTone,
} from '../lib/format';
import { ArrowUpRight, PullRequest } from '../icons';
import { EmptyState } from './app/ui';

export function RunTable({ runs, empty }: { runs: RunRecord[]; empty?: string }) {
  if (runs.length === 0) {
    return (
      <EmptyState
        title="No reviews yet"
        body={empty ?? 'Run the demo review to fill the workspace, or request a review from a linked pull request.'}
      />
    );
  }

  return (
    <div className="table-wrap">
      <table className="run-table">
        <thead>
          <tr>
            <th>Pull request</th>
            <th>Status</th>
            <th>Verdict</th>
            <th>Risk</th>
            <th>Findings</th>
            <th>Updated</th>
            <th aria-label="Open" />
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id}>
              <td>
                <div className="run-pr">
                  <PullRequest size={15} />
                  <div>
                    <Link to={`/app/reviews/${run.id}`}>
                      {run.repo}#{run.prNumber}
                    </Link>
                    <span>
                      {run.trigger.replace(/_/g, ' ')}
                      {run.reason ? ` · ${run.reason}` : ''}
                    </span>
                  </div>
                </div>
              </td>
              <td>
                <span className={`pill tone-${statusTone(run.status)}`}>{statusLabel(run.status)}</span>
              </td>
              <td>
                {run.result ? (
                  <span className={`pill tone-${verdictTone(run.result.status)}`}>
                    {verdictLabel(run.result.status)}
                  </span>
                ) : (
                  <span className="muted">—</span>
                )}
              </td>
              <td>
                {run.result ? (
                  <span className={`risk-inline tone-text-${run.result.risk.band}`}>
                    {run.result.risk.score}
                    <em>{run.result.risk.band}</em>
                  </span>
                ) : (
                  <span className="muted">—</span>
                )}
              </td>
              <td>{run.result ? formatNumber(run.result.findings.length) : '—'}</td>
              <td className="muted">{timeAgo(run.updatedAt)}</td>
              <td>
                <div className="row-actions">
                  <a
                    className="icon-btn"
                    href={prUrl(run.repo, run.prNumber)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open pull request on GitHub"
                  >
                    <ArrowUpRight size={16} />
                  </a>
                  <Link className="icon-btn" to={`/app/reviews/${run.id}`} aria-label="Open review">
                    <span aria-hidden>→</span>
                  </Link>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
