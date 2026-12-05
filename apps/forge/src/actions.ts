import { z } from 'zod';
import { actionError, actionResult, remoteJson } from './remote';

const Repo = z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'Use owner/name');

const PrecheckInput = z
  .object({
    repo: Repo,
    branch: z.string().optional(),
    patch: z.string().optional(),
    baseBranch: z.string().optional(),
    jiraKey: z.string().optional(),
  })
  .refine((value) => Boolean(value.branch) !== Boolean(value.patch), {
    message: 'Provide exactly one of branch or patch',
  });

const GetPrecheckInput = z.object({ precheckId: z.string().min(1) });

const StatusBase = z.object({
  repo: Repo.optional(),
  prNumber: z.number().int().positive().optional(),
  jiraKey: z.string().optional(),
});

const StatusInput = StatusBase.refine((value) => (value.repo && value.prNumber) || value.jiraKey, {
  message: 'Provide repo + prNumber or jiraKey',
});

const RequestReviewInput = StatusBase.extend({ reason: z.string().max(500).optional() }).refine(
  (value) => (value.repo && value.prNumber) || value.jiraKey,
  { message: 'Provide repo + prNumber or jiraKey' },
);
const ExplainInput = z.object({ findingId: z.string().min(1) });

export async function actPrecheck(payload: unknown) {
  try {
    const input = PrecheckInput.parse(payload);
    const source = input.branch ? { branch: input.branch } : { patch: input.patch };
    const data = await remoteJson('/v1/prechecks', 'POST', {
      repo: input.repo,
      source,
      ...(input.baseBranch ? { baseBranch: input.baseBranch } : {}),
      ...(input.jiraKey ? { jiraKey: input.jiraKey } : {}),
    });
    return actionResult(data);
  } catch (error) {
    return actionError(error);
  }
}

export async function actGetPrecheck(payload: unknown) {
  try {
    const input = GetPrecheckInput.parse(payload);
    return actionResult(await remoteJson(`/v1/prechecks/${encodeURIComponent(input.precheckId)}`, 'GET'));
  } catch (error) {
    return actionError(error);
  }
}

export async function actGetReviewStatus(payload: unknown) {
  try {
    const input = StatusInput.parse(payload);
    const response = await remoteJson<{ items: Array<Record<string, unknown>> }>('/v1/prs', 'GET');
    const items = input.repo && input.prNumber
      ? response.items.filter((item) => item.repo === input.repo && item.prNumber === input.prNumber)
      : response.items;
    return actionResult({ prs: items });
  } catch (error) {
    return actionError(error);
  }
}

export async function actRequestReview(payload: unknown) {
  try {
    const input = RequestReviewInput.parse(payload);
    const data = await remoteJson('/v1/runs', 'POST', input);
    return actionResult(data);
  } catch (error) {
    return actionError(error);
  }
}

export async function actExplainFinding(payload: unknown) {
  try {
    const input = ExplainInput.parse(payload);
    return actionResult(await remoteJson(`/v1/findings/${encodeURIComponent(input.findingId)}`, 'GET'));
  } catch (error) {
    return actionError(error);
  }
}
