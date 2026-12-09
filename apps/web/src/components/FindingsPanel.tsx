import type { Finding } from '../types';
import { sortFindings } from '../lib/format';

interface Props {
  findings: Finding[];
}

export function FindingsPanel({ findings }: Props) {
  if (findings.length === 0) {
    return <p className="empty-note">No findings on this run.</p>;
  }

  return (
    <div className="findings">
      {sortFindings(findings).map((finding) => (
        <article className="finding" key={finding.id}>
          <header className="finding-head">
            <span className={`pill sev-${finding.severity}`}>{finding.severity}</span>
            <span className="eyebrow">{finding.category}</span>
            <span className="level-tag">L{finding.level}</span>
          </header>
          <p className="finding-path">
            {finding.path}:{finding.lineStart}
          </p>
          <h3>{finding.title}</h3>
          <p className="finding-body">{finding.body}</p>
          {finding.suggestion ? (
            <p className="finding-suggestion">Suggestion: {finding.suggestion}</p>
          ) : null}
          <div className="evidence">
            {finding.evidence.map((item) => (
              <span className="evidence-chip" key={`${item.kind}-${item.ref}`}>
                <span>{item.kind}</span>
                <b>{item.ref}</b>
              </span>
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}
