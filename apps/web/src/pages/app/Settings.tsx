import { useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';
import { AppShell } from '../../components/app/AppShell';
import {
  ErrorState,
  Field,
  Loading,
  NoticeBar,
  PageHeader,
  StatusPill,
  Toggle,
} from '../../components/app/ui';
import { useApi, useNotice } from '../../hooks';
import {
  cancelDataDeletion,
  deleteByok,
  getBilling,
  getByok,
  getDataDeletionRequests,
  getSettings,
  getSession,
  requestDataDeletion,
  saveByok,
  saveSettings,
  startCheckout,
} from '../../api';
import type { ByokStatus, DataDeletionRequest, TenantSettings } from '../../types';
import { Refresh } from '../../icons';

function numberOf(event: ChangeEvent<HTMLInputElement>, fallback = 0): number {
  const value = Number(event.target.value);
  return Number.isFinite(value) ? value : fallback;
}

function listValue(value: string[] | '*'): string {
  return value === '*' ? '*' : value.join(', ');
}

function parseList(value: string): string[] | '*' {
  const trimmed = value.trim();
  if (trimmed === '*') return '*';
  return trimmed
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function SettingsPage() {
  const settingsApi = useApi(() => getSettings(), []);
  const billingApi = useApi(() => getBilling(), []);
  const sessionApi = useApi(() => getSession(), []);
  const { notice, setNotice, clear } = useNotice();
  const [billingBusy, setBillingBusy] = useState(false);
  const [draft, setDraft] = useState<TenantSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [byok, setByok] = useState<ByokStatus | null>(null);
  const [byokError, setByokError] = useState<string | null>(null);
  const [byokBusy, setByokBusy] = useState(false);
  const [provider, setProvider] = useState('anthropic');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [deletionRequests, setDeletionRequests] = useState<DataDeletionRequest[]>([]);
  const [deletionBusy, setDeletionBusy] = useState(false);
  const [deletionError, setDeletionError] = useState<string | null>(null);

  useEffect(() => {
    if (settingsApi.data) setDraft(settingsApi.data);
  }, [settingsApi.data]);

  useEffect(() => {
    void getByok().then((value) => {
      setByok(value);
      if (value.provider) setProvider(value.provider);
      setModel(value.model ?? '');
      setBaseUrl(value.baseUrl ?? '');
    }).catch((error: unknown) => {
      setByokError(error instanceof Error ? error.message : 'Only workspace admins can manage model keys.');
    });
  }, []);

  useEffect(() => {
    void getDataDeletionRequests().then(setDeletionRequests).catch((error: unknown) => {
      setDeletionError(error instanceof Error ? error.message : 'Could not load deletion requests.');
    });
  }, []);

  const dirty =
    draft && settingsApi.data ? JSON.stringify(draft) !== JSON.stringify(settingsApi.data) : false;
  const canManageWorkspace = sessionApi.data?.role === 'owner' || sessionApi.data?.role === 'admin';
  const isWorkspaceOwner = sessionApi.data?.role === 'owner';

  async function manageBilling() {
    setBillingBusy(true);
    try {
      const result = await startCheckout();
      window.location.assign(result.url);
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Billing is not configured on this deployment.',
      });
      setBillingBusy(false);
    }
  }

  function patch(update: Partial<TenantSettings>) {
    setDraft((current) => (current ? { ...current, ...update } : current));
  }

  function patchLlm(update: Partial<TenantSettings['llm']>) {
    setDraft((current) => (current ? { ...current, llm: { ...current.llm, ...update } } : current));
  }

  function patchDeepwiki(update: Partial<TenantSettings['deepwiki']>) {
    setDraft((current) =>
      current ? { ...current, deepwiki: { ...current.deepwiki, ...update } } : current,
    );
  }

  function patchScopes(update: Partial<TenantSettings['contextScopes']>) {
    setDraft((current) =>
      current ? { ...current, contextScopes: { ...current.contextScopes, ...update } } : current,
    );
  }

  function patchRedaction(update: Partial<TenantSettings['redaction']>) {
    setDraft((current) =>
      current ? { ...current, redaction: { ...current.redaction, ...update } } : current,
    );
  }

  function patchOutput(update: Partial<TenantSettings['output']>) {
    setDraft((current) =>
      current ? { ...current, output: { ...current.output, ...update } } : current,
    );
  }

  function patchRetention(update: Partial<TenantSettings['retention']>) {
    setDraft((current) =>
      current ? { ...current, retention: { ...current.retention, ...update } } : current,
    );
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const response = await saveSettings(draft);
      setDraft(response);
      setNotice({ tone: 'ok', text: 'Settings saved for this workspace.' });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Could not save settings.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function saveModelKey() {
    if (!apiKey.trim()) return;
    setByokBusy(true);
    setByokError(null);
    try {
      const saved = await saveByok({
        provider,
        apiKey: apiKey.trim(),
        ...(model.trim() ? { model: model.trim() } : {}),
        ...(provider === 'openai-compatible' && baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
      });
      setByok(saved);
      setApiKey('');
      setNotice({ tone: 'ok', text: 'Model key encrypted and saved. Turn on model explanations and save settings to use it.' });
    } catch (error) {
      setByokError(error instanceof Error ? error.message : 'Could not save the model key.');
    } finally {
      setByokBusy(false);
    }
  }

  async function removeModelKey() {
    setByokBusy(true);
    setByokError(null);
    try {
      await deleteByok();
      setByok({ configured: false, provider: null, maskedKey: null, model: null, baseUrl: null, updatedAt: null });
      setApiKey('');
      setNotice({ tone: 'ok', text: 'Workspace model key removed.' });
    } catch (error) {
      setByokError(error instanceof Error ? error.message : 'Could not remove the model key.');
    } finally {
      setByokBusy(false);
    }
  }

  async function scheduleDeletion() {
    if (!window.confirm('Schedule permanent deletion of this workspace and all its review data in 30 days?')) return;
    setDeletionBusy(true);
    setDeletionError(null);
    try {
      const request = await requestDataDeletion('Requested from workspace settings');
      setDeletionRequests((current) => [request, ...current]);
    } catch (error) {
      setDeletionError(error instanceof Error ? error.message : 'Could not schedule workspace deletion.');
    } finally {
      setDeletionBusy(false);
    }
  }

  async function cancelDeletion(id: string) {
    setDeletionBusy(true);
    setDeletionError(null);
    try {
      await cancelDataDeletion(id);
      setDeletionRequests((current) => current.map((request) => request.id === id ? { ...request, status: 'cancelled' } : request));
    } catch (error) {
      setDeletionError(error instanceof Error ? error.message : 'Could not cancel deletion.');
    } finally {
      setDeletionBusy(false);
    }
  }

  return (
    <AppShell>
      <PageHeader
        eyebrow="SETTINGS"
        title="Workspace settings"
        description="Tune the model, context, redaction, and output for this tenant."
        actions={
          <>
            <StatusPill tone={dirty ? 'warn' : 'neutral'}>
              {dirty ? 'Unsaved changes' : 'Saved'}
            </StatusPill>
            <button
              type="button"
              className="btn btn-dark btn-sm"
              onClick={() => settingsApi.reload()}
            >
              <Refresh size={15} /> Reset
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void save()}
              disabled={!dirty || saving}
            >
              {saving ? 'Saving' : 'Save settings'}
            </button>
          </>
        }
      />

      {notice ? <NoticeBar notice={notice} onClose={clear} /> : null}
      {settingsApi.loading && !draft ? <Loading label="Loading settings" /> : null}
      {settingsApi.error ? (
        <ErrorState message={settingsApi.error} onRetry={() => settingsApi.reload()} />
      ) : null}

      {draft && billingApi.data ? (
        <div className="form-grid">
          <section className="panel" style={{ gridColumn: '1 / -1' }}>
            <header className="panel-head">
              <div>
                <span className="eyebrow">PLAN &amp; BILLING</span>
                <h2>{billingApi.data.plan.name}</h2>
              </div>
              <StatusPill tone={billingApi.data.active ? 'ok' : billingApi.data.trialing ? 'warn' : 'neutral'}>
                {billingApi.data.trialing ? 'Trial' : billingApi.data.active ? 'Active' : 'Free'}
              </StatusPill>
            </header>
            <p className="panel-copy">
              {billingApi.data.plan.priceMonthlyUsd === 0
                ? 'Open-source workspaces review public repositories on the free tier.'
                : `$${billingApi.data.plan.priceMonthlyUsd}/month for ${billingApi.data.plan.includedSeats} seats, ${billingApi.data.plan.maxPrivateRepos ?? 'unlimited'} private repositories, and ${billingApi.data.plan.maxMonthlyReviews ?? 'unlimited'} reviews.`}
            </p>
            <div className="field-grid">
              <Field label="Reviews this month" hint={billingApi.data.reviewQuota ? `of ${billingApi.data.reviewQuota}` : 'unlimited'}>
                <input value={billingApi.data.reviewsUsed} readOnly />
              </Field>
              <Field label="Private repositories" hint={billingApi.data.plan.maxPrivateRepos ? `up to ${billingApi.data.plan.maxPrivateRepos}` : 'unlimited'}>
                <input value={billingApi.data.privateRepos ? 'enabled' : 'public only'} readOnly />
              </Field>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void manageBilling()}
              disabled={billingBusy}
            >
              {billingBusy ? 'Opening billing' : billingApi.data.active ? 'Manage billing' : 'Upgrade to Team'}
            </button>
          </section>

          <section className="panel" style={{ gridColumn: '1 / -1' }}>
            <header className="panel-head">
              <div>
                <span className="eyebrow">DATA DELETION</span>
                <h2>Delete this workspace</h2>
              </div>
              {deletionRequests.some((request) => request.status === 'pending') ? <StatusPill tone="warn">Scheduled</StatusPill> : null}
            </header>
            <p className="panel-copy">
              A workspace owner can schedule permanent deletion. The worker removes workspace data after 30 days; an owner can cancel before then.
            </p>
            {deletionError ? <p role="alert" className="notice notice-error">{deletionError}</p> : null}
            {deletionRequests.filter((request) => request.status === 'pending').map((request) => (
              <div key={request.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '12px 0' }}>
                <span>Scheduled for {new Date(request.scheduledFor).toLocaleDateString()}</span>
                {isWorkspaceOwner ? (
                  <button type="button" className="btn btn-dark btn-sm" onClick={() => void cancelDeletion(request.id)} disabled={deletionBusy}>
                    Cancel deletion
                  </button>
                ) : null}
              </div>
            ))}
            {!deletionRequests.some((request) => request.status === 'pending') ? (
              isWorkspaceOwner ? (
                <button type="button" className="btn btn-dark btn-sm" onClick={() => void scheduleDeletion()} disabled={deletionBusy}>
                  {deletionBusy ? 'Scheduling' : 'Schedule workspace deletion'}
                </button>
              ) : <p className="panel-copy">Only a workspace owner can schedule or cancel deletion.</p>
            ) : null}
          </section>

          <section className="panel">
            <header className="panel-head">
              <div>
                <span className="eyebrow">MODEL</span>
                <h2>Language model</h2>
              </div>
            </header>
            <p className="panel-copy">
              Deterministic review runs with the model off. When enabled, the model explains
              findings but cannot create a blocker alone.
            </p>
            <div className="toggle-stack">
              <Toggle
                checked={draft.llm.enabled}
                onChange={(value) => patchLlm({ enabled: value })}
                label="Enable model explanations"
                description="The connected workspace key is used for explanations. Deterministic checks always run first."
              />
            </div>
            <div className="field-grid">
              <Field label="Context budget" hint="KB">
                <input
                  type="number"
                  min={1}
                  value={draft.redaction.maxContextKB}
                  onChange={(event) => patchRedaction({ maxContextKB: numberOf(event, 120) })}
                />
              </Field>
            </div>
          </section>

          <section className="panel" style={{ gridColumn: '1 / -1' }}>
            <header className="panel-head">
              <div>
                <span className="eyebrow">BRING YOUR OWN KEY</span>
                <h2>Workspace model key</h2>
              </div>
              <StatusPill tone={byok?.configured ? 'ok' : 'neutral'}>
                {byok?.configured ? 'Connected' : 'Deterministic only'}
              </StatusPill>
            </header>
            <p className="panel-copy">
              Keys are encrypted before storage and used by the review worker for this workspace. Reviews remain deterministic when no key is connected.
              {byok?.configured && byok.maskedKey ? ` Current key: ${byok.maskedKey}.` : ''}
            </p>
            {byokError ? <p role="alert" className="notice notice-error">{byokError}</p> : null}
            <div className="field-grid">
              <Field label="Provider">
                <select value={provider} onChange={(event) => setProvider(event.target.value)}>
                  <option value="anthropic">Anthropic</option>
                  <option value="openai">OpenAI</option>
                  <option value="openai-compatible">OpenAI compatible</option>
                </select>
              </Field>
              <Field label="Model" hint="Optional; uses the deployment default when blank">
                <input value={model} onChange={(event) => setModel(event.target.value)} placeholder="claude-sonnet-4-5" />
              </Field>
              {provider === 'openai-compatible' ? (
                <Field label="API base URL" hint="The endpoint for your compatible model provider">
                  <input type="url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://api.example.com/v1" />
                </Field>
              ) : null}
              <Field label={byok?.configured ? 'Replace API key' : 'API key'} hint="The key is not shown again after saving">
                <input type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} />
              </Field>
            </div>
            <div className="button-row">
              {canManageWorkspace ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveModelKey()} disabled={byokBusy || apiKey.trim().length < 12}>
                  {byokBusy ? 'Saving' : byok?.configured ? 'Replace key' : 'Connect key'}
                </button>
              ) : null}
              {canManageWorkspace && byok?.configured ? (
                <button type="button" className="btn btn-dark btn-sm" onClick={() => void removeModelKey()} disabled={byokBusy}>
                  Remove key
                </button>
              ) : null}
            </div>
          </section>

          <section className="panel">
            <header className="panel-head">
              <div>
                <span className="eyebrow">CONTEXT</span>
                <h2>Scope and enrichment</h2>
              </div>
            </header>
            <div className="toggle-stack">
              <Toggle
                checked={draft.deepwiki.enabled}
                onChange={(value) => patchDeepwiki({ enabled: value })}
                label="Use DeepWiki context"
                description="Add repository primers to the review context."
              />
              <Toggle
                checked={draft.deepwiki.usePrivateEndpoint}
                onChange={(value) => patchDeepwiki({ usePrivateEndpoint: value })}
                label="Private DeepWiki endpoint"
                description="Use the tenant's own endpoint instead of the public service."
              />
            </div>
            <div className="field-grid">
              <Field label="Jira projects" hint="comma separated, or *">
                <input
                  type="text"
                  value={listValue(draft.contextScopes.jiraProjects)}
                  onChange={(event) =>
                    patchScopes({ jiraProjects: parseList(event.target.value) })
                  }
                />
              </Field>
              <Field label="Confluence spaces" hint="comma separated, or *">
                <input
                  type="text"
                  value={listValue(draft.contextScopes.confluenceSpaces)}
                  onChange={(event) =>
                    patchScopes({ confluenceSpaces: parseList(event.target.value) })
                  }
                />
              </Field>
            </div>
          </section>

          <section className="panel">
            <header className="panel-head">
              <div>
                <span className="eyebrow">REDACTION</span>
                <h2>What leaves the process</h2>
              </div>
            </header>
            <div className="toggle-stack">
              <Toggle
                checked={draft.redaction.maskEmails}
                onChange={(value) => patchRedaction({ maskEmails: value })}
                label="Mask email addresses"
                description="Replace addresses before the context leaves the process."
              />
            </div>
            <Field label="Patterns" hint="one regular expression per line">
              <textarea
                rows={5}
                value={draft.redaction.patterns.join('\n')}
                onChange={(event) =>
                  patchRedaction({
                    patterns: event.target.value
                      .split('\n')
                      .map((line) => line.trim())
                      .filter(Boolean),
                  })
                }
              />
            </Field>
          </section>

          <section className="panel">
            <header className="panel-head">
              <div>
                <span className="eyebrow">OUTPUT</span>
                <h2>Review surface</h2>
              </div>
            </header>
            <div className="field-grid">
              <Field label="Check run name">
                <input
                  type="text"
                  value={draft.output.checkRunName}
                  onChange={(event) => patchOutput({ checkRunName: event.target.value })}
                />
              </Field>
              <Field label="Display mode">
                <select
                  value={draft.output.displayMode}
                  onChange={(event) =>
                    patchOutput({
                      displayMode: event.target.value === 'attributed' ? 'attributed' : 'role',
                    })
                  }
                >
                  <option value="role">Role labels</option>
                  <option value="attributed">Attributed names</option>
                </select>
              </Field>
              <Field label="Comment budget">
                <input
                  type="number"
                  min={0}
                  value={draft.output.commentBudget}
                  onChange={(event) => patchOutput({ commentBudget: numberOf(event) })}
                />
              </Field>
              <Field label="Nit budget">
                <input
                  type="number"
                  min={0}
                  value={draft.output.nitBudget}
                  onChange={(event) => patchOutput({ nitBudget: numberOf(event) })}
                />
              </Field>
            </div>
          </section>

          <section className="panel">
            <header className="panel-head">
              <div>
                <span className="eyebrow">RETENTION</span>
                <h2>How long data stays</h2>
              </div>
            </header>
            <div className="field-grid">
              <Field label="Exemplar days" hint="Keep taste examples for this many days">
                <input
                  type="number"
                  min={1}
                  value={draft.retention.exemplarDays}
                  onChange={(event) => patchRetention({ exemplarDays: numberOf(event, 365) })}
                />
              </Field>
              <Field label="Finding days" hint="Findings, evidence, review diffs, and finding payloads are removed after this window">
                <input
                  type="number"
                  min={1}
                  value={draft.retention.findingDays}
                  onChange={(event) => patchRetention({ findingDays: numberOf(event, 180) })}
                />
              </Field>
            </div>
          </section>

          <section className="panel">
            <header className="panel-head">
              <div>
                <span className="eyebrow">GATING</span>
                <h2>Approval rules</h2>
              </div>
            </header>
            <div className="toggle-stack">
              <Toggle
                checked={draft.gating.agentApprovalCountsAsReview}
                onChange={(value) =>
                  patch({ gating: { ...draft.gating, agentApprovalCountsAsReview: value } })
                }
                label="Agent approval counts as review"
                description="Allow an agent approval to satisfy the review gate."
              />
              <Toggle
                checked={draft.demoMode}
                onChange={(value) => patch({ demoMode: value })}
                label="Demo mode"
                description="Seed the workspace with the shop-api pull request."
              />
            </div>
          </section>
        </div>
      ) : null}
    </AppShell>
  );
}
