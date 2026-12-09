import { useCallback, useEffect, useState } from 'react';
import { API_URL, TENANT, getDemoStatus, loadDemo, runDemo, waitForRun } from './api';
import type { DemoLoad, DemoStatus } from './types';
import { RiskPanel } from './components/RiskPanel';
import { ChainTimeline } from './components/ChainTimeline';
import { FindingsPanel } from './components/FindingsPanel';
import { BriefCard } from './components/BriefCard';
import { ArtifactPanel } from './components/ArtifactPanel';
import {
  formatMoney,
  formatNumber,
  verdictLabel,
  verdictTone,
} from './lib/format';

type Phase = 'loading' | 'idle' | 'running' | 'ready' | 'error';
type Tab = 'hierarchy' | 'findings' | 'brief' | 'artifact';

function describeError(error: unknown): string {
  const detail = error instanceof Error ? error.message : 'Unknown error';
  return `Could not reach the review service at ${API_URL}. Start the remote with pnpm dev:remote, then retry. (${detail})`;
}

export default function App() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [meta, setMeta] = useState<DemoLoad | null>(null);
  const [status, setStatus] = useState<DemoStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('hierarchy');

  const latest = status?.latest ?? null;
  const result = latest?.result ?? null;
  const briefLevel = result?.chain.find((level) => level.brief);
  const busy = phase === 'loading' || phase === 'running';

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const loaded = await loadDemo();
        if (!active) return;
        setMeta(loaded);
        const next = await getDemoStatus();
        if (!active) return;
        setStatus(next);
        setPhase('ready');
        if (next.latest && (next.latest.status === 'queued' || next.latest.status === 'running')) {
          const settled = await waitForRun();
          if (active) setStatus(settled);
        }
      } catch (err) {
        if (!active) return;
        setError(describeError(err));
        setPhase('error');
      }
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const run = useCallback(async () => {
    setPhase('running');
    setError(null);
    setTab('hierarchy');
    try {
      const loaded = await loadDemo();
      setMeta(loaded);
      await runDemo();
      const settled = await waitForRun();
      setStatus(settled);
      setPhase('ready');
    } catch (err) {
      setError(describeError(err));
      setPhase('error');
    }
  }, []);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const loaded = await loadDemo();
      setMeta(loaded);
      setStatus(await getDemoStatus());
      setPhase('ready');
    } catch (err) {
      setError(describeError(err));
      setPhase('error');
    }
  }, []);

  const stats = [
    { label: 'FINDINGS', value: result ? String(result.findings.length) : '—' },
    { label: 'RISK', value: result ? String(result.risk.score) : '—' },
    { label: 'LEVELS', value: result ? String(result.chain.length) : '—' },
    { label: 'DEGRADED', value: result ? String(result.degraded.length) : '—' },
  ];

  const tabs: { id: Tab; label: string }[] = [
    { id: 'hierarchy', label: 'Hierarchy' },
    { id: 'findings', label: result ? `Findings (${result.findings.length})` : 'Findings' },
    { id: 'brief', label: 'Brief' },
    { id: 'artifact', label: 'Artifact' },
  ];

  return (
    <div className="page">
      <header className="nav">
        <div className="nav-inner">
          <a className="brand" href="/">
            <span className="brand-mark" aria-hidden="true" />
            Quorum
          </a>
          <nav className="nav-links" aria-label="Sections">
            <a href="#review">Review</a>
            <a href="#hierarchy">Hierarchy</a>
            <a href="#artifact">Artifact</a>
          </nav>
          <div className="nav-actions">
            <span className={`nav-status ${phase === 'error' ? 'is-offline' : ''}`}>
              <span className="dot" aria-hidden="true" />
              {phase === 'error' ? 'offline' : TENANT}
            </span>
            <button className="btn btn-primary" onClick={() => void run()} disabled={busy}>
              {busy ? 'Running' : 'Run review'}
            </button>
          </div>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-inner">
            <div className="hero-copy">
              <span className="eyebrow eyebrow-dark">REVIEW CONTROL PLANE</span>
              <h1>Review follows the chain of command.</h1>
              <p className="hero-sub">
                Peer, lead, domain owner, and security each review the same pull request. Every
                finding carries the evidence behind it.
              </p>
              <div className="hero-actions">
                <button className="btn btn-primary btn-lg" onClick={() => void run()} disabled={busy}>
                  {phase === 'running' ? 'Running review' : 'Run the demo review'}
                </button>
                <button className="btn btn-ghost btn-lg" onClick={() => void refresh()} disabled={busy}>
                  Refresh
                </button>
              </div>
              {error ? <p className="error-banner">{error}</p> : null}
            </div>

            <div className="hero-stage">
              {result ? (
                <RiskPanel risk={result.risk} />
              ) : (
                <div className="risk-panel risk-panel-empty">
                  <div className="risk-head">
                    <span className="eyebrow eyebrow-dark">RISK</span>
                  </div>
                  <div className="risk-score">—</div>
                  <p className="meta">Run the demo to score the shop-api pull request.</p>
                </div>
              )}
            </div>
          </div>

          <div className="stats" aria-label="Run stats">
            {stats.map((stat) => (
              <div className="stat" key={stat.label}>
                <span className="stat-value">{stat.value}</span>
                <span className="stat-label">{stat.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="content-band" id="review">
          <div className="light-card">
            {result && latest ? (
              <>
                <div className="card-head">
                  <div>
                    <span className="eyebrow">DEMO PULL REQUEST</span>
                    <h2>
                      {latest.repo}#{latest.prNumber}
                    </h2>
                    <p className="meta">
                      {meta ? `${meta.files} files` : 'fixture branch'} · run {latest.status} · check{' '}
                      {result.checkConclusion}
                    </p>
                  </div>
                  <div className="card-head-right">
                    <span className={`pill tone-${verdictTone(result.status)}`}>
                      {verdictLabel(result.status)}
                    </span>
                    {meta ? (
                      <a className="btn btn-dark btn-sm" href={meta.prUrl} target="_blank" rel="noreferrer">
                        Open pull request
                      </a>
                    ) : null}
                  </div>
                </div>

                <div className="tabs" role="tablist">
                  {tabs.map((item) => (
                    <button
                      key={item.id}
                      role="tab"
                      aria-selected={tab === item.id}
                      className={`tab ${tab === item.id ? 'is-active' : ''}`}
                      onClick={() => setTab(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="tab-body" id="hierarchy">
                  {tab === 'hierarchy' ? (
                    <div className="tab-grid">
                      <ChainTimeline chain={result.chain} />
                      <aside className="side-notes">
                        <div className="side-card">
                          <span className="eyebrow">RUN SUMMARY</span>
                          <p>{result.summary}</p>
                          <dl>
                            <div>
                              <dt>Check</dt>
                              <dd>{result.checkConclusion}</dd>
                            </div>
                            <div>
                              <dt>Degraded</dt>
                              <dd>{result.degraded.length ? result.degraded.join(', ') : 'none'}</dd>
                            </div>
                            <div>
                              <dt>Tokens</dt>
                              <dd>
                                {formatNumber(result.tokensIn)} in / {formatNumber(result.tokensOut)} out
                              </dd>
                            </div>
                            <div>
                              <dt>Cost</dt>
                              <dd>{formatMoney(result.costUsd)}</dd>
                            </div>
                          </dl>
                        </div>
                        {result.impact && result.impact.changedSymbols.length > 0 ? (
                          <div className="side-card">
                            <span className="eyebrow">CHANGED SYMBOLS</span>
                            <ul className="symbol-list">
                              {result.impact.changedSymbols.map((symbol) => (
                                <li key={symbol.id}>
                                  <code>{symbol.name}</code>
                                  <span>{symbol.change.replace(/_/g, ' ')}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </aside>
                    </div>
                  ) : null}

                  {tab === 'findings' ? <FindingsPanel findings={result.findings} /> : null}

                  {tab === 'brief' ? (
                    briefLevel?.brief ? (
                      <BriefCard brief={briefLevel.brief} persona={briefLevel.persona} />
                    ) : (
                      <p className="empty-note">This run did not escalate to a human brief.</p>
                    )
                  ) : null}

                  <div id="artifact">
                    {tab === 'artifact' ? <ArtifactPanel artifact={result} /> : null}
                  </div>
                </div>
              </>
            ) : (
              <div className="empty-state">
                <span className="eyebrow">START HERE</span>
                <h2>No review yet</h2>
                <p>
                  Load the shop-api pull request and run the deterministic review. The seed diff
                  contains a committed key, a removed order lookup, and a new refund path.
                </p>
                <button className="btn btn-primary btn-lg" onClick={() => void run()} disabled={busy}>
                  {phase === 'loading' ? 'Loading' : 'Run the demo review'}
                </button>
              </div>
            )}
          </div>
        </section>

        <section className="dark-band">
          <div className="dark-band-inner">
            <span className="eyebrow eyebrow-dark">WHAT THIS RUN SHOWS</span>
            <div className="feature-row">
              <div className="feature">
                <h3>Deterministic checks first</h3>
                <p>
                  A committed secret and a removed exported symbol both fail without a model. The
                  verdict is reproducible.
                </p>
              </div>
              <div className="feature">
                <h3>Escalation with a reason</h3>
                <p>
                  Risk sends the change to L4. The security and architecture guild leaves a brief
                  for the human reviewer.
                </p>
              </div>
              <div className="feature">
                <h3>Evidence on every finding</h3>
                <p>
                  Each finding cites the diff line or the caller outside the diff that makes it
                  true.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>Quorum · Apache-2.0 · self-hosted prototype</span>
          <a href="https://github.com/pixelrahulnotfound/quorom">Repository</a>
        </div>
      </footer>
    </div>
  );
}
