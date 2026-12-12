import type { Brief } from '../types';
import { Clock, FileCode, Layers } from '../icons';

export function BriefCard({ brief, persona }: { brief: Brief; persona: string }) {
  return (
    <section className="brief">
      <header className="brief-head">
        <span className="eyebrow">HUMAN BRIEF</span>
        <span className="chip">{persona}</span>
      </header>
      <h3>{brief.headline}</h3>
      <p className="brief-why">{brief.whyItMatters}</p>

      <div className="brief-grid">
        <div className="brief-block">
          <h4>What changed</h4>
          <ul>
            {brief.whatChanged.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div className="brief-block">
          <h4>Where to look</h4>
          <ul className="brief-focus">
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
        </div>
      </div>

      <div className="brief-block">
        <h4>Questions to answer</h4>
        <ol>
          {brief.suggestedQuestions.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </div>

      <footer className="brief-meta">
        <span>
          <Layers size={14} /> {brief.blastRadius.symbols} symbols across {brief.blastRadius.files} files
        </span>
        <span>
          <Clock size={14} /> about {brief.estimatedReviewMinutes} minutes
        </span>
        {brief.blastRadius.notable.length > 0 ? (
          <span>
            <FileCode size={14} /> {brief.blastRadius.notable.join(', ')}
          </span>
        ) : null}
      </footer>
    </section>
  );
}
