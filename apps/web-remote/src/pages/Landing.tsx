import { MarketingLayout } from '../components/MarketingLayout';
import { AnnouncementBar } from '../components/SiteHeader';
import { ReviewPreview } from '../components/ReviewPreview';
import { Link } from '../router';
import { HERO_META, HERO_STATS, REVIEW_LEVELS, REVIEW_STEPS, SECURITY_POINTS, SAMPLE_REVIEW } from '../content';
import {
  ArrowRight,
  ArrowUpRight,
  Bolt,
  Check,
  FileCode,
  Gauge,
  Lock,
  PullRequest,
  Shield,
  Spark,
  Terminal,
  Users,
} from '../icons';

export function LandingPage() {
  return (
    <MarketingLayout>
      <AnnouncementBar />

      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy">
            <span className="eyebrow eyebrow-accent">REVIEW CONTROL PLANE</span>
            <h1>
              Review follows the <span className="accent">chain of command.</span>
            </h1>
            <p className="hero-sub">
              Quorum runs every pull request through peer, lead, domain owner, and security review.
              Deterministic checks go first. Every finding carries the evidence that proves it.
            </p>
            <div className="hero-actions">
              <Link to="/app" className="btn btn-primary btn-lg">
                Run the demo review
                <ArrowRight size={17} />
              </Link>
              <Link to="/docs" className="btn btn-ghost btn-lg">
                Read the docs
              </Link>
            </div>
            <div className="hero-meta">
              {HERO_META.map((item) => (
                <span key={item}>
                  <Check size={14} />
                  {item}
                </span>
              ))}
            </div>
          </div>

          <div className="hero-stage">
            <ReviewPreview />
          </div>
        </div>

        <div className="container hero-stats">
          {HERO_STATS.map((stat) => (
            <div key={stat.label} className="stat">
              <strong>{stat.value}</strong>
              <span>{stat.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="section" id="example">
        <div className="container">
          <div className="section-head">
            <span className="eyebrow">EXAMPLE REVIEW</span>
            <h2>A blocked pull request, explained in one screen.</h2>
            <p>
              This is the shape of the review a team sees: a verdict, the chain that produced it,
              findings pinned to lines, and a brief for the human who has to decide.
            </p>
          </div>

          <div className="light-card example-card">
            <div className="example-head">
              <div>
                <span className="eyebrow">DEMO PULL REQUEST</span>
                <h3>
                  {SAMPLE_REVIEW.repo}#{SAMPLE_REVIEW.prNumber} · {SAMPLE_REVIEW.title}
                </h3>
                <p>
                  {SAMPLE_REVIEW.files} files reviewed · {SAMPLE_REVIEW.findings.length} findings ·
                  check {SAMPLE_REVIEW.check}
                </p>
              </div>
              <span className="pill tone-bad">{SAMPLE_REVIEW.verdict}</span>
            </div>

            <div className="example-grid">
              <div className="example-chain">
                {SAMPLE_REVIEW.levels.map((level) => (
                  <div key={level.level} className="example-level">
                    <span className="example-level-id">L{level.level}</span>
                    <div>
                      <strong>{level.persona}</strong>
                      <span>{level.role}</span>
                    </div>
                    <span
                      className={`pill tone-${level.status === 'clear' ? 'ok' : level.status === 'blocked' ? 'bad' : 'warn'}`}
                    >
                      {level.status === 'awaiting_human' ? 'Needs human' : level.status}
                    </span>
                  </div>
                ))}
              </div>

              <div className="example-finding">
                <span className="eyebrow">TOP FINDING</span>
                <div className="example-finding-head">
                  <span className="pill tone-warn">major</span>
                  <span className="finding-category">performance</span>
                  <code>internal/store/export.go:42</code>
                </div>
                <h4>{SAMPLE_REVIEW.findings[0].title}</h4>
                <p>{SAMPLE_REVIEW.findings[0].body}</p>
                <pre className="code-block">
                  <code>
{`@@ Build order export rows @@
  for _, order := range orders {
+     customer, err := s.Customers.Get(ctx, order.CustomerID)
+     if err != nil { return nil, err }
      rows = append(rows, order)
  }`}
                  </code>
                </pre>
              </div>
            </div>

            <div className="example-foot">
              <span>
                <Bolt size={15} /> Deterministic check, no model call.
              </span>
              <span>
                <FileCode size={15} /> Evidence attached to the diff line.
              </span>
              <Link to="/app" className="btn btn-dark btn-sm">
                Run it yourself <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="section section-dark" id="how-it-works">
        <div className="container">
          <div className="section-head">
            <span className="eyebrow eyebrow-accent">HOW REVIEWS WORK</span>
            <h2>From the first review to the last push.</h2>
            <p>
              One pipeline, three moments. The same policy decides who reviews, what blocks a
              merge, and when a human takes over.
            </p>
          </div>

          <div className="steps">
            {REVIEW_STEPS.map((step, index) => (
              <article key={step.label} className="step">
                <span className="step-index">0{index + 1}</span>
                <span className="step-label">{step.label}</span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-head section-head-split">
            <div>
              <span className="eyebrow">THE CHAIN</span>
              <h2>One review, four reviewers.</h2>
              <p>
                Each level has a scope and an escalation trigger. The policy decides which levels
                run, which ones can block, and which ones must be human.
              </p>
            </div>
            <Link to="/docs#configuration" className="btn btn-dark btn-sm">
              Read the policy model <ArrowUpRight size={15} />
            </Link>
          </div>

          <div className="level-grid">
            {REVIEW_LEVELS.map((level) => (
              <article key={level.level} className="level-card">
                <span className="level-badge">{level.level}</span>
                <h3>{level.title}</h3>
                <p>{level.body}</p>
                <span className="level-detail">{level.detail}</span>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section section-band">
        <div className="container">
          <div className="band-head">
            <span className="eyebrow">BUILT FOR REAL REVIEWS</span>
            <h2>Deterministic where it matters. Agentic where it helps.</h2>
          </div>

          <div className="feature-grid">
            <article className="feature-card">
              <span className="feature-icon">
                <Terminal size={18} />
              </span>
              <h3>CLI, API, and A2A</h3>
              <p>
                Block a commit locally with exit code 2, create a review over HTTP, or call the
                agent card from another agent. One artifact shape across all three.
              </p>
            </article>
            <article className="feature-card">
              <span className="feature-icon">
                <PullRequest size={18} />
              </span>
              <h3>GitHub and Jira</h3>
              <p>
                A Forge app for Jira and a GitHub webhook feed the same engine. The review lands
                where the work already is.
              </p>
            </article>
            <article className="feature-card">
              <span className="feature-icon">
                <Gauge size={18} />
              </span>
              <h3>Policy you can edit</h3>
              <p>
                Set the risk threshold, budgets, fail conditions, and which levels require a human.
                Every change is versioned and visible in the workspace.
              </p>
            </article>
            <article className="feature-card">
              <span className="feature-icon">
                <Users size={18} />
              </span>
              <h3>Taste, with consent</h3>
              <p>
                Team conventions are mined from review history, versioned, and applied with
                severity bounds. A taste rule can never create a blocker on its own.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="section" id="security">
        <div className="container security-grid">
          <div className="security-copy">
            <span className="eyebrow">SECURITY</span>
            <h2>Your code stays under your control.</h2>
            <p>
              Quorum is self-hostable. The review pipeline parses diffs, never runs them, and
              redacts secrets before context leaves the process.
            </p>
            <Link to="/security" className="btn btn-dark btn-sm">
              Security and data handling <ArrowUpRight size={15} />
            </Link>
          </div>

          <div className="security-list">
            {SECURITY_POINTS.map((point) => (
              <div key={point.title} className="security-point">
                <span className="security-icon">
                  <Lock size={16} />
                </span>
                <div>
                  <h3>{point.title}</h3>
                  <p>{point.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="cta-card">
            <div className="cta-copy">
              <span className="eyebrow eyebrow-accent">READY WHEN YOU ARE</span>
              <h2>Put the chain on your next pull request.</h2>
              <p>
                Start in the workspace with the seeded shop-api review. No GitHub App, model key,
                or credit card required.
              </p>
              <div className="cta-actions">
                <Link to="/login" className="btn btn-primary btn-lg">
                  Open the workspace <ArrowRight size={17} />
                </Link>
                <Link to="/pricing" className="btn btn-ghost btn-lg">
                  See pricing
                </Link>
              </div>
            </div>
            <div className="cta-aside">
              <div className="cta-aside-row">
                <Shield size={17} />
                <span>Apache-2.0 core</span>
              </div>
              <div className="cta-aside-row">
                <Spark size={17} />
                <span>Deterministic demo</span>
              </div>
              <div className="cta-aside-row">
                <Check size={17} />
                <span>No model required</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
