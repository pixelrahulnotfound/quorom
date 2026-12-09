import type { ReviewResult } from '../types';
import { bandTone } from '../lib/format';

interface Props {
  risk: ReviewResult['risk'];
}

export function RiskPanel({ risk }: Props) {
  return (
    <div className="risk-panel">
      <div className="risk-head">
        <span className="eyebrow eyebrow-dark">RISK</span>
        <span className={`pill tone-${bandTone(risk.band)}`}>{risk.band}</span>
      </div>
      <div className="risk-score">
        {risk.score}
        <span>/100</span>
      </div>
      <div className="risk-track" aria-hidden="true">
        <div className="risk-fill" style={{ width: `${Math.min(100, risk.score)}%` }} />
      </div>
      <ul className="factor-list">
        {risk.topFactors.map((factor) => (
          <li key={factor}>{factor}</li>
        ))}
      </ul>
    </div>
  );
}
