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
import { getSettings, saveSettings } from '../../api';
import type { TenantSettings } from '../../types';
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
  const { notice, setNotice, clear } = useNotice();
  const [draft, setDraft] = useState<TenantSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settingsApi.data) setDraft(settingsApi.data);
  }, [settingsApi.data]);

  const dirty =
    draft && settingsApi.data ? JSON.stringify(draft) !== JSON.stringify(settingsApi.data) : false;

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

      {draft ? (
        <div className="form-grid">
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
                description="Provider: Anthropic. The key is read from the remote environment."
              />
            </div>
            <div className="field-grid">
              <Field label="BYO key reference" hint="name of the secret, not the key">
                <input
                  type="text"
                  value={draft.llm.byokKeyRef ?? ''}
                  placeholder="tenant-anthropic-key"
                  onChange={(event) => patchLlm({ byokKeyRef: event.target.value })}
                />
              </Field>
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
              <Field label="Exemplar days">
                <input
                  type="number"
                  min={1}
                  value={draft.retention.exemplarDays}
                  onChange={(event) => patchRetention({ exemplarDays: numberOf(event, 365) })}
                />
              </Field>
              <Field label="Finding days">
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
