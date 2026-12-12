import { AppShell } from '../../components/app/AppShell';
import {
  BarList,
  ErrorState,
  KpiCard,
  Loading,
  PageHeader,
  SectionCardNote,
} from '../../components/app/ui';
import { useApi } from '../../hooks';
import { getMetrics } from '../../api';
import { formatMoney, formatNumber, percent } from '../../lib/format';
import { Refresh } from '../../icons';

export function MetricsPage() {
  const metricsApi = useApi(() => getMetrics(), []);
  const metrics = metricsApi.data;

  const success = metrics ? (metrics.byStatus.succeeded ?? 0) : 0;
  const failed = metrics ? (metrics.byStatus.failed ?? 0) : 0;
  const settled = success + failed;

  return (
    <AppShell>
      <PageHeader
        eyebrow="METRICS"
        title="Review performance"
        description="Run volume, findings, cost, and degradation across the workspace."
        actions={
          <button type="button" className="btn btn-dark btn-sm" onClick={() => metricsApi.reload()}>
            <Refresh size={15} /> Refresh
          </button>
        }
      />

      {metricsApi.loading && !metrics ? <Loading label="Loading metrics" /> : null}
      {metricsApi.error ? (
        <ErrorState message={metricsApi.error} onRetry={() => metricsApi.reload()} />
      ) : null}

      {metrics ? (
        <>
          <div className="kpi-grid">
            <KpiCard label="RUNS" value={formatNumber(metrics.runs)} sub="last 100 runs" />
            <KpiCard
              label="FINDINGS"
              value={formatNumber(metrics.findings)}
              sub="across those runs"
              tone="warn"
            />
            <KpiCard
              label="PASS RATE"
              value={settled > 0 ? `${percent(success, settled)}%` : '—'}
              sub={`${success} passed · ${failed} blocked`}
              tone={settled > 0 && success >= failed ? 'ok' : 'bad'}
            />
            <KpiCard
              label="MODEL COST"
              value={formatMoney(metrics.costUsd)}
              sub={`${metrics.degradedRuns} degraded runs`}
            />
          </div>

          <div className="metrics-grid">
            <section className="panel">
              <header className="panel-head">
                <div>
                  <span className="eyebrow">RUN OUTCOMES</span>
                  <h2>By status</h2>
                </div>
              </header>
              <BarList
                items={[
                  { label: 'Succeeded', value: metrics.byStatus.succeeded ?? 0, tone: 'ok' },
                  { label: 'Failed', value: metrics.byStatus.failed ?? 0, tone: 'bad' },
                  { label: 'Running', value: metrics.byStatus.running ?? 0, tone: 'warn' },
                  { label: 'Queued', value: metrics.byStatus.queued ?? 0, tone: 'warn' },
                  { label: 'Canceled', value: metrics.byStatus.canceled ?? 0, tone: 'neutral' },
                ]}
                total={metrics.runs}
              />
              <SectionCardNote>
                A run is succeeded when the job completes, even if the verdict blocks the merge.
              </SectionCardNote>
            </section>

            <section className="panel">
              <header className="panel-head">
                <div>
                  <span className="eyebrow">FINDINGS</span>
                  <h2>By severity</h2>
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
              <SectionCardNote>
                Severity is bounded by policy. A taste-only finding can never become a blocker.
              </SectionCardNote>
            </section>
          </div>

          <section className="panel">
            <header className="panel-head">
              <div>
                <span className="eyebrow">COST</span>
                <h2>Spend and degradation</h2>
              </div>
            </header>
            <dl className="meta-list meta-list-wide">
              <div>
                <dt>Total model cost</dt>
                <dd>{formatMoney(metrics.costUsd)}</dd>
              </div>
              <div>
                <dt>Average per run</dt>
                <dd>{metrics.runs > 0 ? formatMoney(metrics.costUsd / metrics.runs) : '$0.00'}</dd>
              </div>
              <div>
                <dt>Degraded runs</dt>
                <dd>
                  {metrics.degradedRuns} of {metrics.runs}
                </dd>
              </div>
              <div>
                <dt>Degraded share</dt>
                <dd>{metrics.runs > 0 ? `${percent(metrics.degradedRuns, metrics.runs)}%` : '—'}</dd>
              </div>
            </dl>
          </section>
        </>
      ) : null}
    </AppShell>
  );
}
