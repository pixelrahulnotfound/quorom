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
import { getPolicy, savePolicy } from '../../api';
import type { PolicyLevel, ReviewPolicy } from '../../types';
import { modeLabel } from '../../lib/format';
import { Refresh } from '../../icons';

function numberOf(event: ChangeEvent<HTMLInputElement>, fallback = 0): number {
  const value = Number(event.target.value);
  return Number.isFinite(value) ? value : fallback;
}

export function PoliciesPage() {
  const policyApi = useApi(() => getPolicy(), []);
  const { notice, setNotice, clear } = useNotice();
  const [draft, setDraft] = useState<ReviewPolicy | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (policyApi.data) {
      setDraft(policyApi.data.policy);
      setVersion(policyApi.data.version);
    }
  }, [policyApi.data]);

  const dirty =
    draft && policyApi.data ? JSON.stringify(draft) !== JSON.stringify(policyApi.data.policy) : false;

  function patch(update: Partial<ReviewPolicy>) {
    setDraft((current) => (current ? { ...current, ...update } : current));
  }

  function patchTriggers(update: Partial<ReviewPolicy['triggers']>) {
    setDraft((current) =>
      current ? { ...current, triggers: { ...current.triggers, ...update } } : current,
    );
  }

  function patchGates(update: Partial<ReviewPolicy['gates']>) {
    setDraft((current) => (current ? { ...current, gates: { ...current.gates, ...update } } : current));
  }

  function patchBudgets(update: Partial<ReviewPolicy['budgets']>) {
    setDraft((current) =>
      current ? { ...current, budgets: { ...current.budgets, ...update } } : current,
    );
  }

  function patchLevel(index: number, update: Partial<PolicyLevel>) {
    setDraft((current) => {
      if (!current) return current;
      const levels = current.levels.map((level, position) =>
        position === index ? { ...level, ...update } : level,
      );
      return { ...current, levels };
    });
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const response = await savePolicy(draft);
      setDraft(response.policy);
      setVersion(response.version);
      setNotice({ tone: 'ok', text: `Policy saved as version ${response.version}.` });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Could not save the policy.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <PageHeader
        eyebrow="POLICY"
        title="Review policy"
        description="Decide which levels run, what they can block, and when a human takes over."
        actions={
          <>
            <StatusPill tone={dirty ? 'warn' : 'neutral'}>
              {dirty ? 'Unsaved changes' : `Version ${version ?? 0}`}
            </StatusPill>
            <button
              type="button"
              className="btn btn-dark btn-sm"
              onClick={() => {
                setDraft(policyApi.data?.policy ?? null);
                policyApi.reload();
              }}
            >
              <Refresh size={15} /> Reset
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void save()}
              disabled={!dirty || saving}
            >
              {saving ? 'Saving' : 'Save policy'}
            </button>
          </>
        }
      />

      {notice ? <NoticeBar notice={notice} onClose={clear} /> : null}
      {policyApi.loading && !draft ? <Loading label="Loading policy" /> : null}
      {policyApi.error ? (
        <ErrorState message={policyApi.error} onRetry={() => policyApi.reload()} />
      ) : null}

      {draft ? (
        <>
          <div className="form-grid">
            <section className="panel">
              <header className="panel-head">
                <div>
                  <span className="eyebrow">ESCALATION</span>
                  <h2>Triggers</h2>
                </div>
              </header>
              <p className="panel-copy">
                A run moves up the chain when any trigger is met. Lower thresholds mean more human
                review.
              </p>
              <div className="field-grid">
                <Field label="Risk at least" hint="0–100">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={draft.triggers.riskAtLeast}
                    onChange={(event) => patchTriggers({ riskAtLeast: numberOf(event) })}
                  />
                </Field>
                <Field label="Blast radius symbols" hint="changed symbols">
                  <input
                    type="number"
                    min={0}
                    value={draft.triggers.blastRadiusSymbols}
                    onChange={(event) => patchTriggers({ blastRadiusSymbols: numberOf(event) })}
                  />
                </Field>
                <Field label="Large change LOC" hint="lines changed">
                  <input
                    type="number"
                    min={0}
                    value={draft.triggers.largeChangeLoc}
                    onChange={(event) => patchTriggers({ largeChangeLoc: numberOf(event) })}
                  />
                </Field>
                <Field label="Low confidence below" hint="0–1">
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    value={draft.triggers.lowConfidenceBelow}
                    onChange={(event) => patchTriggers({ lowConfidenceBelow: numberOf(event) })}
                  />
                </Field>
              </div>
            </section>

            <section className="panel">
              <header className="panel-head">
                <div>
                  <span className="eyebrow">GATES</span>
                  <h2>Merge conditions</h2>
                </div>
              </header>
              <div className="field-grid">
                <Field label="Check run name">
                  <input
                    type="text"
                    value={draft.gates.checkRunName}
                    onChange={(event) => patchGates({ checkRunName: event.target.value })}
                  />
                </Field>
                <Field label="Fail on">
                  <select
                    value={draft.gates.failOn}
                    onChange={(event) =>
                      patchGates({ failOn: event.target.value === 'major' ? 'major' : 'blocker' })
                    }
                  >
                    <option value="blocker">Blocker</option>
                    <option value="major">Major</option>
                  </select>
                </Field>
              </div>
              <div className="toggle-stack">
                <Toggle
                  checked={draft.gates.requireHumanAckForHumanLevels}
                  onChange={(value) => patchGates({ requireHumanAckForHumanLevels: value })}
                  label="Require human acknowledgement"
                  description="Human levels must be acknowledged before merge."
                />
                <Toggle
                  checked={draft.gates.agentApprovalCountsAsReview}
                  onChange={(value) => patchGates({ agentApprovalCountsAsReview: value })}
                  label="Agent approval counts as review"
                  description="Allow an agent approval to satisfy the review gate."
                />
                <Toggle
                  checked={draft.gates.failClosedOnEngineError}
                  onChange={(value) => patchGates({ failClosedOnEngineError: value })}
                  label="Fail closed on engine error"
                  description="Block the merge if the review engine errors."
                />
                <Toggle
                  checked={draft.reviewDrafts}
                  onChange={(value) => patch({ reviewDrafts: value })}
                  label="Review draft pull requests"
                  description="Run the chain before the PR is marked ready."
                />
              </div>
            </section>

            <section className="panel">
              <header className="panel-head">
                <div>
                  <span className="eyebrow">BUDGETS</span>
                  <h2>Review limits</h2>
                </div>
              </header>
              <div className="field-grid">
                <Field label="Comment budget">
                  <input
                    type="number"
                    min={0}
                    value={draft.budgets.commentBudget}
                    onChange={(event) => patchBudgets({ commentBudget: numberOf(event) })}
                  />
                </Field>
                <Field label="Nit budget">
                  <input
                    type="number"
                    min={0}
                    value={draft.budgets.nitBudget}
                    onChange={(event) => patchBudgets({ nitBudget: numberOf(event) })}
                  />
                </Field>
                <Field label="Per-run cost cap" hint="USD">
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={draft.budgets.perRunCostCapUsd}
                    onChange={(event) => patchBudgets({ perRunCostCapUsd: numberOf(event) })}
                  />
                </Field>
                <Field label="Max changed LOC">
                  <input
                    type="number"
                    min={0}
                    value={draft.budgets.maxChangedLoc}
                    onChange={(event) => patchBudgets({ maxChangedLoc: numberOf(event) })}
                  />
                </Field>
              </div>
            </section>
          </div>

          <section className="panel">
            <header className="panel-head">
              <div>
                <span className="eyebrow">CHAIN</span>
                <h2>Levels</h2>
              </div>
              <span className="muted">
                {draft.levels.filter((level) => level.blocking).length} blocking ·{' '}
                {draft.levels.filter((level) => level.humanRequired).length} human
              </span>
            </header>

            <div className="level-editor">
              {draft.levels.map((level, index) => (
                <article key={`${level.level}-${level.id}`} className="level-edit">
                  <header className="level-edit-head">
                    <span className="level-badge">L{level.level}</span>
                    <div>
                      <strong>{level.name}</strong>
                      <span>{level.reviewerSource.kind.replace(/_/g, ' ')}</span>
                    </div>
                    <select
                      value={level.mode}
                      onChange={(event) =>
                        patchLevel(index, {
                          mode:
                            event.target.value === 'agent_brief_for_human'
                              ? 'agent_brief_for_human'
                              : event.target.value === 'skip'
                                ? 'skip'
                                : 'agent_review',
                        })
                      }
                    >
                      <option value="agent_review">Agent review</option>
                      <option value="agent_brief_for_human">Brief for human</option>
                      <option value="skip">Skip</option>
                    </select>
                  </header>

                  <div className="level-edit-body">
                    <div className="level-focus">
                      <span className="field-label">Focus</span>
                      <div className="chip-row">
                        {level.focus.map((category) => (
                          <span key={category} className="chip">
                            {category}
                          </span>
                        ))}
                      </div>
                    </div>
                    <label className="mini-field">
                      <span>Max comments</span>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={level.maxComments}
                        onChange={(event) => patchLevel(index, { maxComments: numberOf(event) })}
                      />
                    </label>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={level.blocking}
                        onChange={(event) => patchLevel(index, { blocking: event.target.checked })}
                      />
                      <span>Can block</span>
                    </label>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={level.humanRequired}
                        onChange={(event) =>
                          patchLevel(index, { humanRequired: event.target.checked })
                        }
                      />
                      <span>Human required</span>
                    </label>
                  </div>

                  <footer className="level-edit-foot">
                    <span>
                      {Array.isArray(level.enterWhen)
                        ? `Enters on ${level.enterWhen.map((item) => item.replace(/_/g, ' ')).join(', ')}`
                        : 'Always runs'}
                    </span>
                    <span>Mode: {modeLabel(level.mode)}</span>
                  </footer>
                </article>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </AppShell>
  );
}
