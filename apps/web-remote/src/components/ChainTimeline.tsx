import type { ReviewResult } from '../types';
import { chainLabel, chainTone, modeLabel } from '../lib/format';
import { CircleDot } from '../icons';

export function ChainTimeline({ chain }: { chain: ReviewResult['chain'] }) {
  return (
    <ol className="chain">
      {chain.map((level) => (
        <li key={`${level.level}-${level.persona}`} className={`chain-row is-${chainTone(level.status)}`}>
          <span className="chain-marker" aria-hidden>
            <CircleDot size={16} />
          </span>
          <div className="chain-main">
            <div className="chain-head">
              <span className="chain-level">L{level.level}</span>
              <strong>{level.persona}</strong>
              <span className={`pill tone-${chainTone(level.status)}`}>{chainLabel(level.status)}</span>
              {level.brief ? <span className="chip">Brief attached</span> : null}
            </div>
            <div className="chain-meta">
              <span>{modeLabel(level.mode)}</span>
              <span className="dot-sep" aria-hidden>
                ·
              </span>
              <span>
                {level.findings.length} {level.findings.length === 1 ? 'finding' : 'findings'}
              </span>
            </div>
            {level.summary ? <p className="chain-summary">{level.summary}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
