# Policy

Policy is data, not prompt text. The engine evaluates it after generation and can only tighten,
never loosen, when merging org and repo policy.

## Default chain

| Level | Name | Mode | Enters when | Human |
|---|---|---|---|---|
| 1 | Peer | agent review | always | no |
| 2 | Team lead | agent review | risk ≥ 60, large change, prior-level blocker, first-time author | no |
| 3 | Domain owner | agent review | sensitive path, public API, blast radius | no |
| 4 | Security & architecture guild | agent brief for human | sensitive path, risk ≥ 60 | **yes** |

`enterWhen` is a union: a level enters if any trigger fires. `stopWhen` can end the chain early
for trivial changes. `authority` limits what a level may block.

## Default triggers and budgets

```ts
triggers: {
  riskAtLeast: 60,
  blastRadiusSymbols: 40,
  largeChangeLoc: 600,
  lowConfidenceBelow: 0.5,
  sensitivePaths: ['payments/', 'auth/', 'migrations/', 'infra/', ...],
},
trivial: { docsOnly: true, formattingOnly: true, stopAtLevel: 1 },
gates: {
  checkRunName: 'Quorum',
  failOn: 'blocker',
  requireHumanAckForHumanLevels: true,
  agentApprovalCountsAsReview: false,
  failClosedOnEngineError: false,
},
budgets: { commentBudget: 15, nitBudget: 3, perRunCostCapUsd: 1.5, maxChangedLoc: 1500 },
```

## Merge rules

- `mergePolicyTightenOnly(org, repo)` keeps the stricter value: lower `riskAtLeast`, lower
  `lowConfidenceBelow`, higher review mode, union of sensitive paths, union of `enterWhen`.
- A repo cannot disable an org-required human level.
- Deterministic blockers are not downgradable by policy or by the LLM.
- `agentApprovalCountsAsReview` is always false in this build.

## Presets

`policyPreset('strict')` lowers the risk threshold; `policyPreset('relaxed')` raises it. Presets
still cannot remove human-required levels or deterministic checks.

## Findings

Severity is `blocker | major | minor | nit`. The check run fails on blockers by default. A finding
without evidence that exists in the supplied diff/callers/context is dropped or downgraded before
publication. Fingerprints make re-pushes idempotent.
