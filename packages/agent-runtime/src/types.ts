export interface ModelRef {
  provider: 'openai' | 'anthropic' | 'openai-compatible' | 'opencode' | 'fake';
  model: string;
  baseUrl?: string;
}

export interface ToolPolicy {
  read: boolean;
  grep: boolean;
  glob: boolean;
  write: false;
  edit: false;
  bash: false;
  webfetch: false;
}

export interface AgentSession {
  id: string;
  tenantId: string;
  runId: string;
  level: number;
  repoDir: string;
  model: ModelRef;
  budget: { maxTokens: number; maxUsd: number; deadlineMs: number };
  createdAt: string;
}

export interface ReviewTask {
  prompt: string;
  system: string;
  schemaName: string;
  contextPack: string;
}

export interface AgentReviewOutput<T = unknown> {
  data: T;
  usage: { in: number; out: number; usd: number };
  traceId: string;
}

export interface AgentTrace {
  sessionId: string;
  events: Array<{ at: string; kind: string; detail?: unknown }>;
  usage: { in: number; out: number; usd: number };
}

export interface AgentRuntimePort {
  createSession(input: {
    tenantId: string;
    runId: string;
    repoDir: string;
    level: number;
    persona: { label: string; rules: string[]; exemplars: string[] };
    model: ModelRef;
    tools: ToolPolicy;
    budget: { maxTokens: number; maxUsd: number; deadlineMs: number };
  }): Promise<AgentSession>;
  review<T>(session: AgentSession, input: ReviewTask): Promise<AgentReviewOutput<T>>;
  cancel(session: AgentSession): Promise<void>;
  trace(session: AgentSession): Promise<AgentTrace>;
}
