import { MarketingLayout } from '../components/MarketingLayout';
import { Link } from '../router';
import { SECURITY_POINTS } from '../content';
import { ArrowRight, Check, Lock, Shield, Terminal } from '../icons';

export function SecurityPage() {
  return (
    <MarketingLayout>
      <div className="container security-head">
        <span className="eyebrow">SECURITY</span>
        <h1>Review code without handing over the repository.</h1>
        <p>
          Quorum reads diffs, parses them, and sends only the context a review needs. The pipeline
          never executes repository code.
        </p>
      </div>

      <div className="container security-pillars">
        {SECURITY_POINTS.map((point, index) => (
          <article key={point.title} className="security-pillar">
            <span className="security-index">0{index + 1}</span>
            <h2>{point.title}</h2>
            <p>{point.body}</p>
          </article>
        ))}
      </div>

      <section className="section section-band">
        <div className="container security-two">
          <div>
            <span className="eyebrow">DATA HANDLING</span>
            <h2>What leaves the process, and when.</h2>
            <ol className="data-steps">
              <li>
                <strong>Read the diff.</strong> Files, hunks, and symbols are parsed locally. No
                shell, no build, no test execution.
              </li>
              <li>
                <strong>Redact first.</strong> Secrets, tokens, and email addresses are removed from
                the context bundle. The patterns are tenant settings.
              </li>
              <li>
                <strong>Ground the model.</strong> Only the review context is sent. Model output is
                checked against the diff before it becomes a finding.
              </li>
              <li>
                <strong>Store the artifact.</strong> The result is a versioned review document tied
                to the tenant. Retention is configurable.
              </li>
            </ol>
          </div>

          <div className="security-side">
            <div className="security-side-card">
              <Shield size={20} />
              <h3>Tenant isolation</h3>
              <p>
                Postgres row-level security with a non-superuser app role. Every query is scoped to
                the tenant.
              </p>
            </div>
            <div className="security-side-card">
              <Lock size={20} />
              <h3>Keys</h3>
              <p>
                API keys are stored as SHA-256 hashes and carry scopes. Webhooks are HMAC-SHA256
                verified and deduplicated by delivery id.
              </p>
            </div>
            <div className="security-side-card">
              <Terminal size={20} />
              <h3>Self-hosted option</h3>
              <p>
                Deploy the control plane inside your own network. The Forge remote can stay behind
                your ingress.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="privacy">
        <div className="container legal-grid">
          <div>
            <span className="eyebrow">PRIVACY</span>
            <h2>Data we keep</h2>
            <p>
              The production API stores review diffs, findings, usage, and audit events in the
              configured Postgres database. Quorum has no hosted production service yet; the
              legacy demo backend is in-memory and is not the production path.
            </p>
            <p>
              No analytics script runs in the workspace. The Forge app stores only the configuration
              needed to resolve a tenant.
            </p>
          </div>
          <div>
            <span className="eyebrow">TERMS</span>
            <h2>Open source core</h2>
            <p>
              The repository is Apache-2.0. You can inspect, fork, and self-host it. A hosted SaaS
              has not launched, so commercial service terms are not available yet.
            </p>
            <p id="terms">
              This prototype has not completed a security review. Do not submit production secrets
              or sensitive customer data until your deployment has been reviewed.
            </p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="cta-card cta-card-tight">
            <div className="cta-copy">
              <span className="eyebrow eyebrow-accent">SECURITY REVIEW</span>
              <h2>Need the full threat model?</h2>
              <p>
                We can walk through the review path, data boundaries, and deployment options with
                your security team.
              </p>
            </div>
            <a href="mailto:security@quorum.dev" className="btn btn-primary btn-lg">
              Contact security <ArrowRight size={16} />
            </a>
          </div>
          <div className="security-check">
            <Check size={16} />
            <span>Report a vulnerability at security@quorum.dev. We respond within two business days.</span>
            <Link to="/docs" className="text-link">
              Read the docs
            </Link>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
