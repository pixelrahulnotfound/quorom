import type { RiskBreakdown } from '../types';
import { bandTone, classNames } from '../lib/format';

const COMPONENTS: { key: keyof RiskBreakdown['components']; label: string }[] = [
  { key: 'blast', label: 'Blast radius' },
  { key: 'sensitivity', label: 'Sensitivity' },
  { key: 'size', label: 'Change size' },
  { key: 'complexity', label: 'Complexity' },
  { key: 'testGap', label: 'Test gap' },
  { key: 'novelty', label: 'Novelty' },
];

export function RiskPanel({ risk }: { risk: RiskBreakdown }) {
  const max = Math.max(1, ...Object.values(risk.components));

  return (
    <div className="risk-panel">
      <div className="risk-top">
        <div className="risk-score-block">
          <span className="eyebrow">RISK SCORE</span>
          <div className="risk-score-line">
            <strong>{risk.score}</strong>
            <span>/ 100</span>
          </div>
          <span className={`pill tone-${bandTone(risk.band)}`}>{risk.band}</span>
        </div>
        <div className="risk-factors">
          <span className="eyebrow">TOP FACTORS</span>
          <ul>
            {risk.topFactors.map((factor) => (
              <li key={factor}>{factor}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className="risk-components">
        {COMPONENTS.map((component) => {
          const value = risk.components[component.key];
          return (
            <div key={component.key} className="risk-component">
              <span>{component.label}</span>
              <span className="risk-track">
                <span
                  className={classNames('risk-fill', value / max > 0.66 ? 'is-hot' : value / max > 0.33 ? 'is-warm' : '')}
                  style={{ width: `${Math.max(2, Math.round((value / max) * 100))}%` }}
                />
              </span>
              <em>{Math.round(value)}</em>
            </div>
          );
        })}
      </div>
    </div>
  );
}
