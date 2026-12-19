import { useState } from 'react';
import { SAMPLE_REVIEW } from '../content';
import { Check, ChevronRight, CircleDot } from '../icons';

const TABS = ['Review', 'Chain', 'Brief'] as const;
type Tab = (typeof TABS)[number];

export function ReviewPreview() {
  const [tab, setTab] = useState<Tab>('Review');
  const finding = SAMPLE_REVIEW.findings[0];

  return (
    <div className="preview" aria-label="Example Quorum review">
      <div className="preview-chrome">
        <span className="chrome-dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        <span className="chrome-url">quorum.dev/app/reviews/run_8f2a</span>
        <span className="chrome-live">
          <span className="live-dot" aria-hidden />
          live
        </span>
      </div>

      <div className="preview-head">
        <div className="preview-title">
          <span className="preview-repo">
            {SAMPLE_REVIEW.repo}#{SAMPLE_REVIEW.prNumber}
          </span>
          <strong>{SAMPLE_REVIEW.title}</strong>
        </div>
        <span className="pill tone-bad">{SAMPLE_REVIEW.verdict}</span>
      </div>

      <div className="preview-metrics">
        <div className="preview-metric">
          <span>RISK</span>
          <strong>{SAMPLE_REVIEW.risk}</strong>
          <em>{SAMPLE_REVIEW.band}</em>
        </div>
        <div className="preview-metric">
          <span>FINDINGS</span>
          <strong>{SAMPLE_REVIEW.findings.length}</strong>
          <em>2 levels</em>
        </div>
        <div className="preview-metric">
          <span>FILES</span>
          <strong>{SAMPLE_REVIEW.files}</strong>
          <em>reviewed</em>
        </div>
        <div className="preview-metric">
          <span>CHECK</span>
          <strong className="is-small">{SAMPLE_REVIEW.check}</strong>
          <em>policy gate</em>
        </div>
      </div>

      <div className="preview-tabs" role="tablist" aria-label="Review sections">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={tab === item}
            className={`preview-tab ${tab === item ? 'is-active' : ''}`}
            onClick={() => setTab(item)}
          >
            {item}
          </button>
        ))}
      </div>

      <div className="preview-body" role="tabpanel">
        {tab === 'Review' ? (
          <div className="preview-review">
            <p className="preview-summary">{SAMPLE_REVIEW.summary}</p>
            <article className="preview-finding">
              <div className="preview-finding-head">
                <span className="pill tone-warn">{finding.severity}</span>
                <span className="preview-category">{finding.category}</span>
                <span className="preview-path">
                  {finding.path}:{finding.line}
                </span>
              </div>
              <strong>{finding.title}</strong>
              <p>{finding.body}</p>
              <div className="preview-evidence">
                <CircleDot size={13} />
                {finding.evidence}
              </div>
            </article>
            <div className="preview-more">
              <span>
                <Check size={14} /> Evidence attached
              </span>
              <span>
                <ChevronRight size={14} /> 1 more finding
              </span>
            </div>
          </div>
        ) : null}

        {tab === 'Chain' ? (
          <div className="preview-chain">
            {SAMPLE_REVIEW.levels.map((level) => (
              <div key={level.level} className="preview-chain-row">
                <span className="preview-level">L{level.level}</span>
                <span className="preview-persona">
                  <strong>{level.persona}</strong>
                  <em>{level.role}</em>
                </span>
                <span className={`pill tone-${level.status === 'clear' ? 'ok' : level.status === 'blocked' ? 'bad' : 'warn'}`}>
                  {level.status === 'awaiting_human' ? 'Needs human' : level.status}
                </span>
                <span className="preview-chain-findings">{level.findings} findings</span>
              </div>
            ))}
          </div>
        ) : null}

        {tab === 'Brief' ? (
          <div className="preview-brief">
            <span className="preview-brief-label">SECURITY GUILD · L4</span>
            <strong>Refund signature changed while callers still use the old name.</strong>
            <p>
              Two callers outside the diff import the removed export. Deploying this branch will
              fail the build. Update the callers or keep a compatibility shim.
            </p>
            <ul>
              <li>Check internal/refund/service.go:73 before merge.</li>
              <li>The export loop adds one query per order.</li>
              <li>Tests cover the new path but not the renamed helper.</li>
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
