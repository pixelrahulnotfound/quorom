import type { ChainLevel } from '../types';
import { chainStatusLabel, chainTone } from '../lib/format';

interface Props {
  chain: ChainLevel[];
}

export function ChainTimeline({ chain }: Props) {
  return (
    <ol className="chain">
      {chain.map((level) => (
        <li className="chain-row" key={`${level.level}-${level.persona}`}>
          <div className={`chain-node tone-${chainTone(level.status)}`}>{level.level}</div>
          <div className="chain-body">
            <div className="chain-top">
              <span className="eyebrow">L{level.level}</span>
              <span className={`pill tone-${chainTone(level.status)}`}>
                {chainStatusLabel(level.status)}
              </span>
              {level.brief ? <span className="tag">human brief</span> : null}
            </div>
            <h3>{level.persona}</h3>
            <p className="meta">
              {level.mode.replace(/_/g, ' ')} · {level.findings.length} findings
            </p>
            {level.summary ? <p className="chain-summary">{level.summary}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
