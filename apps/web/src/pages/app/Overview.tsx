import { useState } from 'react';
import { AppShell } from '../../components/app/AppShell';
import {
  BarList,
  ErrorState,
  KpiCard,
  Loading,
  NoticeBar,
  PageHeader,
  StatusPill,
} from '../../components/app/ui';
import { RunTable } from '../../components/RunTable';
import { Link } from '../../router';
import { useApi, useNotice } from '../../hooks';
import {
  getDemoStatus,
  getMetrics,
  getRuns,
  loadDemo,
  runDemo,
  waitForRun,
  getTenant,
} from '../../api';
import {
  formatMoney,
  formatNumber,
  prUrl,
  statusTone,
  verdictLabel,
  verdictTone,
} from '../../lib/format';
import { ArrowRight, ArrowUpRight, Play, Refresh, Shield } from '../../icons';

export function OverviewPage() {
  const tenant = getTenant();
  const runsApi = useApi(() => getRuns({ limit: 8 }), []);
  const metricsApi = useApi(() => getMetrics(), []);
  const demoApi = useApi(() => getDemoStatus(), []);
  const { notice, setNotice, clear } = useNotice();
  const [busy, setBusy] = useState(false);

  const runs = runsApi.data?.items ?? [];
  const metrics = metricsApi.data;
  const latest = demoApi.data?.latest ?? runs[0] ?? null;
  const blocked = runs.filter((run) => run.result?.status === 'failed').length;

  async function startDemo() {
    setBusy(true);
    try {
      await loadDemo();
      const created = await runDemo();
      await waitForRun(created.runId);
      runsApi.reload();
      metricsApi.reload();
      demoApi.reload();
      setNotice({ tone: 'ok', text: 'Demo review finished. The run is in the history below.' });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'The demo review did not finish.',
      });
    } finally {
      setBusy(false);
    }
  }

  const loading = runsApi.loading || metricsApi.loading;

  return (
    <AppShell>
      <PageHeader
        eyebrow={`WORKSPACE · ${tenant}`}
        title="Review overview"
        description="The chain, the findings, and the policy state for this workspace."
        actions={
          <>
            <button type="button" className="btn btn-dark btn-sm" onClick={() => runsApi.reload()}>
              <Refresh size={15} /> Refresh
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void startDemo()} disabled={busy}>
              <Play size={15} /> {busy ? 'Running review' : 'Run demo review'}
            </button>
          </>
        }
      />

      {notice ? <NoticeBar notice={notice} onClose={clear} /> : null}

      {loading && !metrics ? <Loading label="Loading workspace" /> : null}
      {metricsApi.error ? (
        <ErrorState message={metricsApi.error} onRetry={() => metricsApi.reload()} />
      ) : null}

      {metrics ? (
        <>
          <div className="kpi-grid">
            <KpiCard label="RUNS" value={formatNumber(metrics.runs)} sub="all time in this workspace" />
            <KpiCard
              label="FINDINGS"
              value={formatNumber(metrics.findings)}
              sub="across every review"
              tone="warn"
            />
            <KpiCard
              label="BLOCKED"
              value={formatNumber(blocked)}
              sub="in the latest page of runs"
              tone={blocked > 0 ? 'bad' : 'ok'}
            />
            <KpiCard label="MODEL COST" value={formatMoney(metrics.costUsd)} sub="fake runner and model" />
          </div>

          <div className="overview-grid">
            <section className="panel">
              <header className="panel-head">
                <div>
                  <span className="eyebrow">SEEDED REVIEW</span>
                  <h2>shop-api pull request</h2>
                </div>
                {latest ? (
                  <StatusPill tone={statusTone(latest.status)}>{latest.status}</StatusPill>
                ) : null}
              </header>

              {latest?.result ? (
                <>
                  <div className="seed-summary">
                    <div className="seed-score">
                      <span>RISK</span>
                      <strong>{latest.result.risk.score}</strong>
                      <em>{latest.result.risk.band}</em>
                    </div>
                    <div className="seed-body">
                      <div className="seed-line">
                        <StatusPill tone={verdictTone(latest.result.status)}>
                          {verdictLabel(latest.result.status)}
                        </StatusPill>
                        <span>
                          {latest.result.findings.length} findings · check {latest.result.checkConclusion}
                        </span>
                      </div>
                      <p>{latest.result.summary}</p>
                    </div>
                  </div>
                  <div className="seed-actions">
                    <Link to={`/app/reviews/${latest.id}`} className="btn btn-dark btn-sm">
                      Open the review <ArrowRight size={15} />
                    </Link>
                    <a
                      href={prUrl(latest.repo, latest.prNumber)}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-ghost-dark btn-sm"
                    >
                      Pull request <ArrowUpRight size={14} />
                    </a>
                  </div>
                </>
              ) : (
                <>
                  <p className="panel-copy">
                    The seeded diff has a committed key, a removed order lookup, and an unguarded
                    refund path. Run it to fill the workspace with a real review artifact.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void startDemo()}
                    disabled={busy}
                  >
                    <Play size={15} /> {busy ? 'Running review' : 'Run the demo review'}
                  </button>
                </>
              )}
            </section>

            <aside className="panel">
              <header className="panel-head">
                <div>
                  <span className="eyebrow">REVIEW HEALTH</span>
                  <h2>Where findings land</h2>
                </div>
              </header>
              <BarList
                items={[
                  { label: 'Blocker', value: metrics.bySeverity.blocker ?? 0, tone: 'bad' },
                  { label: 'Major', value: metrics.bySeverity.major ?? 0, tone: 'warn' },
                  { label: 'Minor', value: metrics.bySeverity.minor ?? 0, tone: 'neutral' },
                  { label: 'Nit', value: metrics.bySeverity.nit ?? 0, tone: 'neutral' },
                ]}
                total={metrics.findings}
              />
              <div className="panel-foot">
                <span>
                  <Shield size={14} /> {metrics.degradedRuns} degraded runs
                </span>
                <Link to="/app/metrics" className="text-link">
                  All metrics <ArrowRight size={13} />
                </Link>
              </div>
            </aside>
          </div>

          <section className="panel">
            <header className="panel-head">
              <div>
                <span className="eyebrow">RECENT RUNS</span>
                <h2>Latest reviews</h2>
              </div>
              <Link to="/app/reviews" className="btn btn-dark btn-sm">
                View all <ArrowRight size={14} />
              </Link>
            </header>
            {runsApi.loading && runs.length === 0 ? (
              <Loading label="Loading runs" />
            ) : (
              <RunTable runs={runs} />
            )}
          </section>
        </>
      ) : null}
    </AppShell>
  );
}
