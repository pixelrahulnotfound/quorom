import { MarketingLayout } from '../components/MarketingLayout';
import { Link } from '../router';
import { PLANS } from '../content';
import { ArrowRight, Check } from '../icons';

export function PricingPage() {
  return (
    <MarketingLayout>
      <div className="container pricing-head">
        <span className="eyebrow">PRICING</span>
        <h1>Start free. Pay for the team when it sticks.</h1>
        <p>
          The review engine is open source. Paid workspaces add policy control, private
          repositories, metrics, and the Jira app. Model usage is billed by your own provider key.
        </p>
      </div>

      <div className="container plan-grid">
        {PLANS.map((plan) => (
          <article key={plan.name} className={`plan-card ${plan.emphasis ? 'is-featured' : ''}`}>
            {plan.emphasis ? <span className="plan-flag">Most teams start here</span> : null}
            <h2>{plan.name}</h2>
            <div className="plan-price">
              <strong>{plan.price}</strong>
              <span>{plan.cadence}</span>
            </div>
            <p>{plan.description}</p>
            <ul className="plan-features">
              {plan.features.map((feature) => (
                <li key={feature}>
                  <Check size={15} />
                  {feature}
                </li>
              ))}
            </ul>
            {plan.href.startsWith('mailto') ? (
              <a href={plan.href} className={`btn ${plan.emphasis ? 'btn-primary' : 'btn-dark'} btn-block`}>
                {plan.cta}
              </a>
            ) : (
              <Link to={plan.href} className={`btn ${plan.emphasis ? 'btn-primary' : 'btn-dark'} btn-block`}>
                {plan.cta}
                <ArrowRight size={15} />
              </Link>
            )}
          </article>
        ))}
      </div>

      <div className="container pricing-note">
        <div>
          <h2>What is a reviewer?</h2>
          <p>
            A reviewer is anyone who can open a review, edit policy, or receive a human brief. The
            CLI and API do not count as seats.
          </p>
        </div>
        <div>
          <h2>Do we need our own model key?</h2>
          <p>
            No. Deterministic review works without a model. If you want explanations, connect an
            Anthropic key or point the runtime at your own gateway.
          </p>
        </div>
        <div>
          <h2>Can we self-host?</h2>
          <p>
            Yes. The Apache-2.0 core runs with Postgres and a worker. Enterprise adds support and
            custom adapters.
          </p>
        </div>
      </div>
    </MarketingLayout>
  );
}
