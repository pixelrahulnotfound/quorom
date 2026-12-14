import { useEffect, useState } from 'react';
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
import { getGithubStatus, getInstallUrl, getPrs, getRepos, getSelfTest, requestReview, syncGithubRepos } from '../../api';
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
  const installApi = useApi(() => getInstallUrl(), []);
  const githubStatusApi = useApi(() => getGithubStatus(), []);
  const reposApi = useApi(() => getRepos(), []);
  const { notice, setNotice, clear } = useNotice();
  const [syncing, setSyncing] = useState(false);
  const [repoCount, setRepoCount] = useState<number | null>(null);
  const [repo, setRepo] = useState('');
  const [prNumber, setPrNumber] = useState('');
  const [reason, setReason] = useState('Requested from the workspace');
  const [requesting, setRequesting] = useState(false);
  const [busyPr, setBusyPr] = useState<string | null>(null);
  const repos = reposApi.data ?? [];
  const installed = githubStatusApi.data?.installed ?? false;
  const suspended = githubStatusApi.data?.suspended ?? false;
  const hasReviewed = (prsApi.data?.items.length ?? 0) > 0;

  useEffect(() => {
    if (!repo && repos.length > 0) setRepo(repos[0]!.fullName);
  }, [repo, repos]);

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

  async function syncRepos() {
    setSyncing(true);
    try {
      const result = await syncGithubRepos<unknown>();
      setRepoCount(result.synced);
      setNotice({ tone: 'ok', text: `Synced ${result.synced} repositories from GitHub.` });
      reposApi.reload();
      githubStatusApi.reload();
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Could not sync repositories.',
      });
    } finally {
      setSyncing(false);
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
        title="Connect GitHub, then review a PR"
        description="Install the app, sync repositories, and open a pull request. Quorum posts the check and findings automatically."
        actions={
          <button
            type="button"
            className="btn btn-dark btn-sm"
            onClick={() => {
              selfTestApi.reload();
              prsApi.reload();
              githubStatusApi.reload();
              reposApi.reload();
            }}
          >
            <Refresh size={15} /> Refresh
          </button>
        }
      />

      {notice ? <NoticeBar notice={notice} onClose={clear} /> : null}

      <section className="panel">
        <header className="panel-head">
          <div>
            <span className="eyebrow">GITHUB APP</span>
            <h2>Install and select repositories</h2>
          </div>
          <StatusPill tone={installed && !suspended ? 'ok' : 'warn'}>
            {suspended ? 'Suspended' : installed ? 'Installed' : installApi.data?.url ? 'Ready to install' : 'Not configured'}
          </StatusPill>
        </header>
        <p className="panel-copy">
          Install the GitHub App on the repositories you want reviewed. Quorum receives pull
          request events and posts a check run, inline findings, and a summary review.
        </p>
        <div className="stack-actions">
          {installApi.data?.url ? (
            <a className="btn btn-primary" href={installApi.data.url}>
              <Plug size={15} /> Install GitHub App
            </a>
          ) : (
            <p className="form-hint">
              Set GITHUB_APP_ID, GITHUB_PRIVATE_KEY, GITHUB_WEBHOOK_SECRET, and GITHUB_APP_SLUG on
              the server to enable installation.
            </p>
          )}
          <button type="button" className="btn btn-dark" onClick={() => void syncRepos()} disabled={syncing || !installed || suspended}>
            <Refresh size={15} /> {syncing ? 'Syncing' : 'Sync repositories'}
          </button>
          {suspended ? <span className="form-hint">The GitHub App is suspended. Unsuspend it in GitHub to resume reviews.</span> : null}
          {repoCount != null ? <span className="muted">{repoCount} repositories synced</span> : null}
          {githubStatusApi.error ? <span className="form-hint">{githubStatusApi.error}</span> : null}
        </div>
        <div className="check-grid" style={{ marginTop: 20 }}>
          <div className={`service-row ${installed && !suspended ? 'is-ready' : 'is-off'}`}>
            <span className="service-icon"><Check size={14} /></span>
            <div><strong>1. Install the GitHub App</strong><span>Choose the repositories Quorum can access.</span></div>
            <span className="service-state">{suspended ? 'paused' : installed ? 'done' : 'next'}</span>
          </div>
          <div className={`service-row ${repos.length > 0 ? 'is-ready' : 'is-off'}`}>
            <span className="service-icon"><Check size={14} /></span>
            <div><strong>2. Sync repositories</strong><span>{repos.length ? `${repos.length} repositories available` : 'Select repositories during installation, then sync them here.'}</span></div>
            <span className="service-state">{repos.length ? 'done' : 'next'}</span>
          </div>
          <div className={`service-row ${hasReviewed ? 'is-ready' : 'is-off'}`}>
            <span className="service-icon"><Check size={14} /></span>
            <div><strong>3. Open a PR</strong><span>{hasReviewed ? 'A review run is visible below.' : 'New pull requests start automatically; existing PRs can be requested below.'}</span></div>
            <span className="service-state">{hasReviewed ? 'done' : 'next'}</span>
          </div>
        </div>
      </section>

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
              <Plug size={14} /> Store and queue are required. GitHub publishing needs an installed app and valid credentials.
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
            <Field label="Repository" hint={repos.length ? 'Choose a repository connected to this installation' : 'Install GitHub and sync repositories first'}>
              {repos.length ? (
                <select value={repo} onChange={(event) => setRepo(event.target.value)} required>
                  {repos.map((connected) => <option key={connected.id} value={connected.fullName}>{connected.fullName}</option>)}
                </select>
              ) : <input value={repo} onChange={(event) => setRepo(event.target.value)} placeholder="owner/repository" required />}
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
              This requests a fresh review of an existing PR through the installed GitHub App. New PRs are reviewed from webhook events.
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
            body="After installing the app, open a pull request in a synced repository. Quorum will add a check run and publish the review result."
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
