import { useEffect, useState } from 'react';
import { AppShell } from '../../components/app/AppShell';
import {
  EmptyState,
  ErrorState,
  Loading,
  NoticeBar,
  PageHeader,
  StatusPill,
} from '../../components/app/ui';
import { RiskPanel } from '../../components/RiskPanel';
import { ChainTimeline } from '../../components/ChainTimeline';
import { FindingsPanel } from '../../components/FindingsPanel';
import { BriefCard } from '../../components/BriefCard';
import { ArtifactPanel } from '../../components/ArtifactPanel';
import { Link, usePath } from '../../router';
import { useApi, useNotice } from '../../hooks';
import {
  cancelRun,
  dismissFinding as dismissFindingApi,
  getRun,
  sendFeedback,
} from '../../api';
import {
  formatMoney,
  formatNumber,
  prUrl,
  statusTone,
  verdictLabel,
  verdictTone,
} from '../../lib/format';
import { ArrowUpRight, Ban, Refresh } from '../../icons';

type Tab = 'overview' | 'findings' | 'brief' | 'artifact';

export function ReviewDetailPage() {
  const path = usePath();
  const id = path.split('/')[3] ?? '';
  const runApi = useApi(() => getRun(id), [id]);
  const { notice, setNotice, clear } = useNotice();
  const [tab, setTab] = useState<Tab>('overview');
  const [canceling, setCanceling] = useState(false);

  const run = runApi.data;
  const result = run?.result ?? null;
  const busy = run?.status === 'queued' || run?.status === 'running';
  const briefLevel = result?.chain.find((level) => level.brief);

  useEffect(() => {
    if (!busy) return;
    const handle = window.setTimeout(() => runApi.reload(), 1500);
    return () => window.clearTimeout(handle);
  }, [busy, run?.status, runApi.reload]);

  async function cancel() {
    setCanceling(true);
    try {
      await cancelRun(id);
      setNotice({ tone: 'info', text: 'Review canceled.' });
      runApi.reload();
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Could not cancel the review.',
      });
    } finally {
      setCanceling(false);
    }
  }

  async function dismiss(findingId: string) {
    try {
      await dismissFindingApi(findingId, 'Dismissed from the workspace');
      setNotice({ tone: 'ok', text: 'Finding dismissed.' });
      runApi.reload();
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Could not dismiss the finding.',
      });
    }
  }

  async function feedback(findingId: string, signal: 'agree' | 'disagree' | 'false_positive') {
    try {
      await sendFeedback(findingId, signal);
      setNotice({ tone: 'ok', text: `Feedback recorded: ${signal.replace(/_/g, ' ')}.` });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Could not record feedback.',
      });
    }
  }

  if (!id) {
    return (
      <AppShell>
        <EmptyState title="Review not found" body="The review id is missing from the URL." />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="detail-back">
        <Link to="/app/reviews" className="text-link">
          ← All reviews
        </Link>
      </div>

      {runApi.loading && !run ? <Loading label="Loading review" /> : null}
      {runApi.error ? <ErrorState message={runApi.error} onRetry={() => runApi.reload()} /> : null}

      {run ? (
        <>
          <PageHeader
            eyebrow={`${run.repo} · ${run.trigger.replace(/_/g, ' ')}`}
            title={`${run.repo}#${run.prNumber}`}
            description={run.reason ?? 'Review created from the workspace.'}
            actions={
              <>
                <StatusPill tone={statusTone(run.status)}>{run.status}</StatusPill>
                {busy ? (
                  <button
                    type="button"
                    className="btn btn-dark btn-sm"
                    onClick={() => void cancel()}
                    disabled={canceling}
                  >
                    <Ban size={15} /> {canceling ? 'Canceling' : 'Cancel'}
                  </button>
                ) : null}
                <button type="button" className="btn btn-dark btn-sm" onClick={() => runApi.reload()}>
                  <Refresh size={15} /> Refresh
                </button>
                <a
                  href={prUrl(run.repo, run.prNumber)}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-ghost-dark btn-sm"
                >
                  Pull request <ArrowUpRight size={14} />
                </a>
              </>
            }
          />

          {notice ? <NoticeBar notice={notice} onClose={clear} /> : null}

          {busy ? (
            <div className="panel running-panel">
              <span className="spinner" aria-hidden />
              <div>
                <strong>The review is {run.status}.</strong>
                <p>This page refreshes while the chain works through the levels.</p>
              </div>
            </div>
          ) : null}

          {run.error ? (
            <div className="panel">
              <h2>Run error</h2>
              <p className="panel-copy">{run.error}</p>
            </div>
          ) : null}

          {result ? (
            <>
              <div className="detail-verdict">
                <StatusPill tone={verdictTone(result.status)}>{verdictLabel(result.status)}</StatusPill>
                <span>
                  Risk {result.risk.score} / 100 · {result.risk.band}
                </span>
                <span>
                  {result.findings.length} findings · check {result.checkConclusion}
                </span>
                <span>
                  {formatNumber(result.tokensIn)} in / {formatNumber(result.tokensOut)} out ·{' '}
                  {formatMoney(result.costUsd)}
                </span>
              </div>

              <div className="tabs" role="tablist">
                {(
                  [
                    ['overview', 'Overview'],
                    ['findings', `Findings (${result.findings.length})`],
                    ['brief', 'Brief'],
                    ['artifact', 'Artifact'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={tab === value}
                    className={`tab ${tab === value ? 'is-active' : ''}`}
                    onClick={() => setTab(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {tab === 'overview' ? (
                <div className="detail-grid">
                  <RiskPanel risk={result.risk} />
                  <section className="panel">
                    <header className="panel-head">
                      <div>
                        <span className="eyebrow">SUMMARY</span>
                        <h2>What the chain decided</h2>
                      </div>
                    </header>
                    <p className="panel-copy">{result.summary}</p>
                    <dl className="meta-list">
                      <div>
                        <dt>Degraded</dt>
                        <dd>{result.degraded.length ? result.degraded.join(', ') : 'none'}</dd>
                      </div>
                      <div>
                        <dt>Context</dt>
                        <dd>{result.contextDegraded ? 'degraded' : 'complete'}</dd>
                      </div>
                      <div>
                        <dt>Impact</dt>
                        <dd>
                          {result.impact
                            ? `${result.impact.changedSymbols.length} symbols, ${result.impact.impactedFiles.length} files`
                            : 'not available'}
                        </dd>
                      </div>
                    </dl>
                  </section>
                  <section className="panel panel-wide">
                    <header className="panel-head">
                      <div>
                        <span className="eyebrow">CHAIN</span>
                        <h2>Level by level</h2>
                      </div>
                    </header>
                    <ChainTimeline chain={result.chain} />
                  </section>
                  {result.impact && result.impact.changedSymbols.length > 0 ? (
                    <section className="panel panel-wide">
                      <header className="panel-head">
                        <div>
                          <span className="eyebrow">IMPACT</span>
                          <h2>Changed symbols</h2>
                        </div>
                      </header>
                      <div className="symbol-grid">
                        {result.impact.changedSymbols.map((symbol) => (
                          <div key={symbol.id} className="symbol-row">
                            <code>{symbol.name}</code>
                            <span>{symbol.change.replace(/_/g, ' ')}</span>
                            <em>{symbol.path}</em>
                          </div>
                        ))}
                      </div>
                    </section>
                  ) : null}
                </div>
              ) : null}

              {tab === 'findings' ? (
                <section className="panel">
                  <header className="panel-head">
                    <div>
                      <span className="eyebrow">FINDINGS</span>
                      <h2>Everything the chain found</h2>
                    </div>
                  </header>
                  <FindingsPanel
                    findings={result.findings}
                    onDismiss={dismiss}
                    onFeedback={feedback}
                  />
                </section>
              ) : null}

              {tab === 'brief' ? (
                briefLevel?.brief ? (
                  <BriefCard brief={briefLevel.brief} persona={briefLevel.persona} />
                ) : (
                  <div className="panel">
                    <EmptyState
                      title="No human brief"
                      body="This run did not escalate to a level that writes a brief."
                    />
                  </div>
                )
              ) : null}

              {tab === 'artifact' ? <ArtifactPanel artifact={result} /> : null}
            </>
          ) : null}
        </>
      ) : null}
    </AppShell>
  );
}
