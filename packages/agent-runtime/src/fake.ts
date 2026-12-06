import type { AgentReviewOutput, AgentRuntimePort, AgentSession, AgentTrace, ReviewTask } from './types.js';

/**
 * Deterministic in-process runtime for tests only. Never wire this into a
 * production code path.
 */
export class FakeRuntime implements AgentRuntimePort {
  readonly sessions = new Map<string, AgentSession>();
  private readonly cancelled = new Set<string>();
  private readonly responses = new Map<string, unknown>();

  constructor(private readonly respond: (task: ReviewTask) => unknown = () => ({ findings: [] })) {}

  async createSession(input: Parameters<AgentRuntimePort['createSession']>[0]): Promise<AgentSession> {
    const session: AgentSession = {
      id: `fake_${this.sessions.size + 1}`,
      tenantId: input.tenantId,
      runId: input.runId,
      level: input.level,
      repoDir: input.repoDir,
      model: input.model,
      budget: input.budget,
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(session.id, session);
    return session;
  }

  async review<T>(session: AgentSession, task: ReviewTask): Promise<AgentReviewOutput<T>> {
    if (this.cancelled.has(session.id)) throw new Error('session cancelled');
    return {
      data: (this.responses.get(task.schemaName) ?? this.respond(task)) as T,
      usage: { in: 10, out: 10, usd: 0.001 },
      traceId: session.id,
    };
  }

  async cancel(session: AgentSession): Promise<void> {
    this.cancelled.add(session.id);
  }

  async trace(session: AgentSession): Promise<AgentTrace> {
    return {
      sessionId: session.id,
      events: [
        { at: session.createdAt, kind: 'created' },
        { at: new Date().toISOString(), kind: 'reviewed' },
      ],
      usage: { in: 10, out: 10, usd: 0.001 },
    };
  }
}
