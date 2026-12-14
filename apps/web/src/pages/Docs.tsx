import { MarketingLayout } from '../components/MarketingLayout';
import { Link } from '../router';
import { ArrowRight, ArrowUpRight, Book, Check, Plug, Terminal } from '../icons';

const NAV = [
  { id: 'getting-started', label: 'Getting started' },
  { id: 'cli', label: 'CLI' },
  { id: 'api', label: 'API' },
  { id: 'forge', label: 'Forge app' },
  { id: 'configuration', label: 'Configuration' },
  { id: 'faq', label: 'FAQ' },
];

const ENDPOINTS = [
  ['GET', '/healthz', 'Liveness'],
  ['GET', '/v1/selftest', 'Store, queue, and integration checks'],
  ['GET', '/v1/prs', 'Linked pull requests'],
  ['GET', '/v1/runs', 'Run history'],
  ['GET', '/v1/runs/:id', 'Run status, result, and findings'],
  ['POST', '/v1/runs', 'Create a review'],
  ['POST', '/v1/runs/:id/cancel', 'Cancel a queued or running review'],
  ['POST', '/v1/findings/:id/feedback', 'Agree, disagree, or mark a false positive'],
  ['POST', '/v1/findings/:id/dismiss', 'Dismiss a finding'],
  ['GET/PUT', '/v1/policy', 'Read or write the review policy'],
  ['GET/PUT', '/v1/settings', 'Read or write tenant settings'],
  ['GET', '/v1/metrics/overview', 'Run, finding, cost, and degradation totals'],
];

export function DocsPage() {
  return (
    <MarketingLayout>
      <div className="container docs-head">
        <span className="eyebrow">DOCUMENTATION</span>
        <h1>Everything you need to run a review.</h1>
        <p>
          Quorum has three surfaces: a self-hosted control plane, a Forge app for Jira, and a
          remote that serves the web workspace. The same review artifact comes out of all of them.
        </p>
      </div>

      <div className="container docs-layout">
        <aside className="docs-nav">
          <span className="sidebar-label">On this page</span>
          {NAV.map((item) => (
            <a key={item.id} href={`#${item.id}`}>
              {item.label}
            </a>
          ))}
          <div className="docs-nav-card">
            <Book size={17} />
            <strong>Start with the demo</strong>
            <p>The seeded shop-api review needs no accounts or keys.</p>
            <Link to="/app" className="btn btn-primary btn-sm">
              Open workspace <ArrowRight size={14} />
            </Link>
          </div>
        </aside>

        <div className="docs-body">
          <section id="getting-started" className="docs-section">
            <span className="eyebrow">GETTING STARTED</span>
            <h2>Run it locally in two terminals.</h2>
            <p>
              Node 20+ and pnpm 11 are required. The remote keeps demo state in memory, so a restart
              clears the run history.
            </p>
            <pre className="code-block">
              <span className="eyebrow">LEGACY DEMO API · apps/remote · NOT USED BY THE DASHBOARD</span>
              <code>
{`pnpm install
pnpm dev:demo-remote   # terminal 1, port 8787
pnpm dev:web           # terminal 2, port 5173`}
              </code>
            </pre>
            <p>
              Open <code>http://localhost:5173</code>, sign in to the <code>demo-cloud</code>{' '}
              workspace, and run the demo review.
            </p>
            <div className="docs-callout">
              <Check size={16} />
              <span>
                The remote defaults to demo mode. Dev auth is on for local calls, so requests carry
                a workspace header instead of a personal token.
              </span>
            </div>

            <h3>Self-hosted control plane</h3>
            <p>
              The production path uses Postgres and a worker. It is the same engine with a durable
              store and queue.
            </p>
            <pre className="code-block">
              <code>
{`docker compose -f infra/docker-compose.yml up -d postgres
pnpm migrate
pnpm start:api      # terminal 1
pnpm start:worker   # terminal 2`}
              </code>
            </pre>
          </section>

          <section id="cli" className="docs-section">
            <span className="eyebrow">CLI</span>
            <h2>Block a commit before it leaves your machine.</h2>
            <p>
              The CLI reads a diff, calls the API, and exits with a code your hook can use. It never
              mutates the repository.
            </p>
            <pre className="code-block">
              <code>
{`export QUORUM_API_URL=http://localhost:8080
export QUORUM_API_KEY=qk_...

pnpm exec tsx apps/cli/src/index.ts review --diff change.diff --json`}
              </code>
            </pre>
            <div className="exit-grid">
              <div>
                <code>0</code>
                <span>pass or warn</span>
              </div>
              <div>
                <code>2</code>
                <span>block</span>
              </div>
              <div>
                <code>3</code>
                <span>needs human</span>
              </div>
              <div>
                <code>1</code>
                <span>error</span>
              </div>
            </div>
            <p>
              Set <code>QUORUM_SKIP=1</code> to bypass a hook and record a{' '}
              <code>review.bypassed</code> audit event when the API is reachable.
            </p>
          </section>

          <section id="api" className="docs-section">
            <span className="eyebrow">API</span>
            <h2>A small surface around one artifact.</h2>
            <p>
              Every review returns a versioned <code>quorum.review/1</code> document with the
              verdict, risk breakdown, chain, findings, usage, and impact report.
            </p>
            <div className="endpoint-table">
              {ENDPOINTS.map(([method, path, note]) => (
                <div key={path} className="endpoint-row">
                  <code className="method">{method}</code>
                  <code>{path}</code>
                  <span>{note}</span>
                </div>
              ))}
            </div>
            <pre className="code-block">
              <code>
{`curl -X POST localhost:8787/v1/demo/load \\
  -H 'x-quorum-dev-tenant: demo-cloud'

curl -X POST localhost:8787/v1/demo/run \\
  -H 'x-quorum-dev-tenant: demo-cloud'

curl localhost:8787/v1/demo/status \\
  -H 'x-quorum-dev-tenant: demo-cloud'`}
              </code>
            </pre>
          </section>

          <section id="forge" className="docs-section">
            <span className="eyebrow">FORGE APP</span>
            <h2>Bring the review into Jira.</h2>
            <p>
              The Forge app adds a workspace, a setup self-test, and an issue panel. Resolvers call
              the remote through <code>invokeRemote</code>.
            </p>
            <ol className="docs-steps">
              <li>Run <code>forge register</code> and set the app id in the manifest.</li>
              <li>Host the remote at a public HTTPS URL and set it under <code>remotes[0].baseUrl</code>.</li>
              <li>Run <code>forge deploy</code> and <code>forge install --upgrade</code>.</li>
              <li>Open the app and run the setup self-test.</li>
            </ol>
            <div className="docs-callout docs-callout-warn">
              <Plug size={16} />
              <span>
                The Forge platform calls the remote server-side. Localhost will not work without a
                tunnel or a deployed remote.
              </span>
            </div>
            <p>
              Non-production <code>rovo:agentConnector</code> testing requires evaluator accounts to
              be added as app contributors.
            </p>
          </section>

          <section id="configuration" className="docs-section">
            <span className="eyebrow">CONFIGURATION</span>
            <h2>Policy decides. Settings tune.</h2>
            <p>
              The policy controls levels, escalation triggers, gates, and budgets. Tenant settings
              control model use, redaction, output volume, retention, and demo mode.
            </p>
            <div className="config-grid">
              <div className="config-card">
                <Terminal size={18} />
                <h3>Policy</h3>
                <ul>
                  <li>Risk threshold and blast radius triggers</li>
                  <li>Per-level mode, focus, and blocking</li>
                  <li>Fail on blocker or major</li>
                  <li>Comment, nit, and cost budgets</li>
                </ul>
                <Link to="/app/policies" className="text-link">
                  Open the policy editor <ArrowRight size={14} />
                </Link>
              </div>
              <div className="config-card">
                <Plug size={18} />
                <h3>Settings</h3>
                <ul>
                  <li>Model on or off, with BYO key reference</li>
                  <li>DeepWiki and private endpoint use</li>
                  <li>Redaction patterns and context size</li>
                  <li>Display mode and check run name</li>
                </ul>
                <Link to="/app/settings" className="text-link">
                  Open settings <ArrowRight size={14} />
                </Link>
              </div>
            </div>
            <p>
              Required remote variables in production: <code>FORGE_APP_ID</code>,{' '}
              <code>FORGE_JWKS_URL</code>, <code>GITHUB_APP_ID</code>,{' '}
              <code>GITHUB_PRIVATE_KEY</code>, <code>GITHUB_WEBHOOK_SECRET</code>,{' '}
              <code>ANTHROPIC_API_KEY</code>, <code>ANTHROPIC_MODEL</code>, and{' '}
              <code>RELAY_SECRET_B64</code>.
            </p>
          </section>

          <section id="faq" className="docs-section">
            <span className="eyebrow">FAQ</span>
            <h2>Questions teams ask first.</h2>
            <div className="faq">
              <details>
                <summary>Does Quorum need a model key?</summary>
                <p>
                  No. Deterministic checks catch removed symbols, stale callers, secrets, missing
                  migrations, and missing tests without a model. The model explains findings when
                  one is configured.
                </p>
              </details>
              <details>
                <summary>Can a model invent a blocker?</summary>
                <p>
                  No. Model output is grounded against the diff and evidence. A model finding cannot
                  create a blocker on its own.
                </p>
              </details>
              <details>
                <summary>Where is the review data stored?</summary>
                <p>
                  In the remote it is in memory. In the self-hosted control plane it is Postgres with
                  forced row-level security and tenant-scoped queries.
                </p>
              </details>
              <details>
                <summary>What happens when risk is high?</summary>
                <p>
                  Policy escalates the run to the human level. The last agent level writes a brief
                  with focus areas and questions instead of a verdict.
                </p>
              </details>
              <details>
                <summary>Can I run it on private repositories?</summary>
                <p>
                  Yes. The GitHub App installation determines repository access, and the remote can
                  be deployed inside your own network.
                </p>
              </details>
              <details>
                <summary>Is the demo data real?</summary>
                <p>
                  It is a synthetic shop-api repository with planted defects. The engine is the same
                  one used on real diffs.
                </p>
              </details>
            </div>
          </section>

          <div className="docs-foot">
            <span>Still stuck?</span>
            <a href="https://github.com/pixelrahulnotfound/quorom/issues" className="text-link">
              Open an issue <ArrowUpRight size={14} />
            </a>
          </div>
        </div>
      </div>
    </MarketingLayout>
  );
}
