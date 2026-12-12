import { useState } from 'react';
import type { FormEvent } from 'react';
import { AppShell } from '../../components/app/AppShell';
import {
  EmptyState,
  ErrorState,
  Field,
  Loading,
  NoticeBar,
  PageHeader,
  StatusPill,
} from '../../components/app/ui';
import { useApi, useNotice } from '../../hooks';
import { getPrs, getSelfTest, requestReview } from '../../api';
import { navigate } from '../../router';
import { formatDate, timeAgo } from '../../lib/format';
import { ArrowRight, Check, Close, Plug, Refresh, Terminal } from '../../icons';

const CHECK_LABELS: Record<string, string> = {
  store: 'Review store',
  queue: 'Job queue',
  github: 'GitHub App',
  llm: 'Language model',
  deepwiki: 'DeepWiki',
  codegraph: 'Code graph',
  relay: 'Forge relay',
};

const CORE_CHECKS = new Set(['store', 'queue']);

export function IntegrationsPage() {
  const selfTestApi = useApi(() => getSelfTest(), []);
  const prsApi = useApi(() => getPrs(50), []);
  const { notice, setNotice, clear } = useNotice();
  const [repo, setRepo] = useState('quorum-demo/shop-api');
  const [prNumber, setPrNumber] = useState('114');
  const [reason, setReason] = useState('Requested from the workspace');
  const [requesting, setRequesting] = useState(false);
  const [busyPr, setBusyPr] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRequesting(true);
    try {
      const created = await requestReview({
        repo: repo.trim(),
        prNumber: Number(prNumber),
        reason: reason.trim() || undefined,
      });
      setNotice({ tone: 'ok', text: 'Review requested.' });
      navigate(`/app/reviews/${created.runId}`);
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Could not request the review.',
      });
    } finally {
      setRequesting(false);
    }
  }

  async function reviewPr(prId: string, prRepo: string, prNum: number) {
    setBusyPr(prId);
    try {
      const created = await requestReview({
        repo: prRepo,
        prNumber: prNum,
        reason: 'Re-review from integrations',
      });
      navigate(`/app/reviews/${created.runId}`);
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Could not request the review.',
      });
    } finally {
      setBusyPr(null);
    }
  }

  const checks = selfTestApi.data?.checks ?? {};
  const prs = prsApi.data?.items ?? [];

  return (
    <AppShell>
      <PageHeader
        eyebrow="INTEGRATIONS"
        title="Connections and sources"
        description="Check the remote, see linked pull requests, and request a review by hand."
        actions={
          <button
            type="button"
            className="btn btn-dark btn-sm"
            onClick={() => {
              selfTestApi.reload();
              prsApi.reload();
            }}
          >
            <Refresh size={15} /> Refresh
          </button>
        }
      />

      {notice ? <NoticeBar notice={notice} onClose={clear} /> : null}

      <div className="overview-grid">
        <section className="panel">
          <header className="panel-head">
            <div>
              <span className="eyebrow">SELF-TEST</span>
              <h2>Remote services</h2>
            </div>
            {selfTestApi.data ? (
              <StatusPill tone={selfTestApi.data.ok ? 'ok' : 'warn'}>
                {selfTestApi.data.ok ? 'All ready' : 'Optional gaps'}
              </StatusPill>
            ) : null}
          </header>

          {selfTestApi.loading ? <Loading label="Checking services" /> : null}
          {selfTestApi.error ? (
            <ErrorState message={selfTestApi.error} onRetry={() => selfTestApi.reload()} />
          ) : null}

          {Object.keys(checks).length > 0 ? (
            <div className="check-grid">
              {Object.entries(checks).map(([key, value]) => (
                <div key={key} className={`service-row ${value ? 'is-ready' : 'is-off'}`}>
                  <span className="service-icon">{value ? <Check size={14} /> : <Close size={14} />}</span>
                  <div>
                    <strong>{CHECK_LABELS[key] ?? key}</strong>
                    <span>{CORE_CHECKS.has(key) ? 'Required for the demo' : 'Optional service'}</span>
                  </div>
                  <span className="service-state">{value ? 'ready' : 'off'}</span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="panel-foot">
            <span>
              <Plug size={14} /> Forge and GitHub are optional for the deterministic demo.
            </span>
          </div>
        </section>

        <section className="panel">
          <header className="panel-head">
            <div>
              <span className="eyebrow">REQUEST</span>
              <h2>Review a pull request</h2>
            </div>
          </header>
          <form className="stack-form" onSubmit={submit}>
            <Field label="Repository" hint="owner/name">
              <input value={repo} onChange={(event) => setRepo(event.target.value)} required />
            </Field>
            <div className="field-grid">
              <Field label="Pull request">
                <input
                  type="number"
                  min={1}
                  value={prNumber}
                  onChange={(event) => setPrNumber(event.target.value)}
                  required
                />
              </Field>
              <Field label="Reason" hint="optional">
                <input value={reason} onChange={(event) => setReason(event.target.value)} />
              </Field>
            </div>
            <button type="submit" className="btn btn-primary" disabled={requesting}>
              <Terminal size={15} /> {requesting ? 'Requesting' : 'Request review'}
            </button>
            <p className="form-hint">
              The remote needs a GitHub App and a hosted diff to review a real pull request. The
              seeded demo works without either.
            </p>
          </form>
        </section>
      </div>

      <section className="panel">
        <header className="panel-head">
          <div>
            <span className="eyebrow">LINKED PULL REQUESTS</span>
            <h2>From run history</h2>
          </div>
        </header>

        {prsApi.loading ? <Loading label="Loading pull requests" /> : null}
        {prsApi.error ? (
          <ErrorState message={prsApi.error} onRetry={() => prsApi.reload()} />
        ) : null}
        {!prsApi.loading && !prsApi.error && prs.length === 0 ? (
          <EmptyState
            title="No linked pull requests"
            body="Run the demo review or request a review above. Linked pull requests appear here once a run exists."
          />
        ) : null}

        {prs.length > 0 ? (
          <div className="pr-list">
            {prs.map((pr) => (
              <div key={pr.id} className="pr-row">
                <div className="pr-main">
                  <strong>
                    {pr.repo}#{pr.prNumber}
                  </strong>
                  <span>
                    {pr.status} · risk {pr.riskBand ?? 'unknown'} · check{' '}
                    {pr.checkConclusion ?? 'none'}
                  </span>
                </div>
                <span className="muted">{timeAgo(pr.createdAt)}</span>
                <span className="muted">{formatDate(pr.createdAt)}</span>
                <button
                  type="button"
                  className="btn btn-dark btn-xs"
                  onClick={() => void reviewPr(pr.id, pr.repo, pr.prNumber)}
                  disabled={busyPr === pr.id}
                >
                  {busyPr === pr.id ? 'Requesting' : 'Re-review'} <ArrowRight size={13} />
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </section>
    </AppShell>
  );
}
