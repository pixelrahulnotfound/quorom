import type { Brief } from '../types';
import { formatNumber } from '../lib/format';

interface Props {
  brief: Brief;
  persona: string;
}

export function BriefCard({ brief, persona }: Props) {
  return (
    <article className="brief">
      <span className="eyebrow">{persona}</span>
      <h3>{brief.headline}</h3>
      <p className="brief-lede">{brief.whyItMatters}</p>

      <div className="brief-grid">
        <section>
          <h4>What changed</h4>
          <ul>
            {brief.whatChanged.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section>
          <h4>Focus areas</h4>
          <ul>
            {brief.focusAreas.map((item) => (
              <li key={`${item.path}-${item.question}`}>
                <code>
                  {item.path}
                  {item.line ? `:${item.line}` : ''}
                </code>
                <span>{item.question}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h4>Questions to answer</h4>
          <ul>
            {brief.suggestedQuestions.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section>
          <h4>Blast radius</h4>
          <p className="brief-stat">
            {formatNumber(brief.blastRadius.symbols)} symbols ·{' '}
            {formatNumber(brief.blastRadius.files)} files
          </p>
          <ul>
            {brief.blastRadius.notable.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      </div>

      <p className="meta">About {brief.estimatedReviewMinutes} minutes of review</p>
    </article>
  );
}
