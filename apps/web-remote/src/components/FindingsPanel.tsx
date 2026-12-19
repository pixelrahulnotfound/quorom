import { useState } from 'react';
import type { Finding } from '../types';
import { severityTone } from '../lib/format';

const ORDER: Record<Finding['severity'], number> = { blocker: 0, major: 1, minor: 2, nit: 3 };

export function FindingsPanel({
  findings,
  onDismiss,
  onFeedback,
}: {
  findings: Finding[];
  onDismiss?: (id: string) => Promise<void> | void;
  onFeedback?: (id: string, signal: 'agree' | 'disagree' | 'false_positive') => Promise<void> | void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const sorted = [...findings].sort((a, b) => {
    const bySeverity = ORDER[a.severity] - ORDER[b.severity];
    if (bySeverity !== 0) return bySeverity;
    if (a.path !== b.path) return a.path.localeCompare(b.path);
    return a.lineStart - b.lineStart;
  });

  if (sorted.length === 0) {
    return <p className="empty-note">No findings in this review.</p>;
  }

  async function run(id: string, action: () => Promise<void> | void) {
    setBusy(id);
    try {
      await action();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="findings">
      {sorted.map((finding) => (
        <article key={finding.id} className={`finding finding-${severityTone(finding.severity)}`}>
          <header className="finding-head">
            <span className={`pill tone-${severityTone(finding.severity)}`}>{finding.severity}</span>
            <span className="finding-category">{finding.category}</span>
            <span className="finding-path">
              {finding.path}:{finding.lineStart}
              {finding.lineEnd > finding.lineStart ? `–${finding.lineEnd}` : ''}
            </span>
            <span className="finding-level">L{finding.level}</span>
            {finding.status !== 'open' ? <span className="chip">{finding.status}</span> : null}
          </header>

          <h4>{finding.title}</h4>
          <p>{finding.body}</p>
          {finding.suggestion ? (
            <pre className="finding-suggestion">
              <code>{finding.suggestion}</code>
            </pre>
          ) : null}

          <div className="finding-evidence">
            {finding.evidence.map((item) => (
              <span key={`${item.kind}-${item.ref}`} className="evidence-chip">
                <em>{item.kind}</em>
                {item.ref}
                {item.detail ? <span>{item.detail}</span> : null}
              </span>
            ))}
          </div>

          {onDismiss || onFeedback ? (
            <div className="finding-actions">
              {onFeedback ? (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost-dark btn-xs"
                    disabled={busy === finding.id}
                    onClick={() => void run(finding.id, () => onFeedback(finding.id, 'agree'))}
                  >
                    Agree
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost-dark btn-xs"
                    disabled={busy === finding.id}
                    onClick={() => void run(finding.id, () => onFeedback(finding.id, 'disagree'))}
                  >
                    Disagree
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost-dark btn-xs"
                    disabled={busy === finding.id}
                    onClick={() => void run(finding.id, () => onFeedback(finding.id, 'false_positive'))}
                  >
                    False positive
                  </button>
                </>
              ) : null}
              {onDismiss ? (
                <button
                  type="button"
                  className="btn btn-ghost-dark btn-xs finding-dismiss"
                  disabled={busy === finding.id}
                  onClick={() => void run(finding.id, () => onDismiss(finding.id))}
                >
                  {busy === finding.id ? 'Saving' : 'Dismiss'}
                </button>
              ) : null}
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}
