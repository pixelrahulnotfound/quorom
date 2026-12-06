import { ReviewArtifactSchema, type ReviewArtifact } from './artifact.js';
import {
  RPC_ERRORS,
  SendMessageParamsSchema,
  JsonRpcRequestSchema,
  messageData,
  messageText,
  rpcError,
  rpcResult,
  type JsonRpcRequest,
} from './protocol.js';
import { EventBuffer, formatHeartbeat, type SseEvent } from './sse.js';
import type { TaskState } from './state.js';

export interface TaskView {
  id: string;
  contextId: string;
  state: TaskState;
  skill: string;
  artifact?: ReviewArtifact | null;
  message?: string | null;
  error?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubmitInput {
  tenantId: string;
  actorId: string | null;
  skill: string;
  text: string;
  data: Record<string, unknown>;
  metadata: Record<string, unknown>;
  idempotencyKey: string | null;
}

export interface A2AReviewGateway {
  submit(input: SubmitInput): Promise<TaskView>;
  get(tenantId: string, taskId: string): Promise<TaskView | null>;
  cancel(tenantId: string, taskId: string): Promise<TaskView | null>;
}

export interface A2AHandlerOptions {
  gateway: A2AReviewGateway;
  events?: EventBuffer;
  heartbeatMs?: number;
  maxFindings?: number;
}

export interface A2AResponse {
  body: Record<string, unknown> | null;
  sse?: SseEvent[];
}

const SKILLS = new Set(['review-diff', 'review-pr', 'simulate-policy', 'explain-finding', 'get-status']);

export class A2AProtocol {
  private readonly events: EventBuffer;

  constructor(private readonly options: A2AHandlerOptions) {
    this.events = options.events ?? new EventBuffer();
  }

  async handle(tenantId: string, actorId: string | null, raw: unknown): Promise<A2AResponse> {
    const parsed = JsonRpcRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return { body: rpcError(null, RPC_ERRORS.invalidRequest, 'Invalid JSON-RPC request', parsed.error.issues) };
    }
    const request = parsed.data;
    const id = request.id ?? null;

    switch (request.method) {
      case 'tasks/get':
        return this.getTask(tenantId, id, request);
      case 'tasks/cancel':
        return this.cancelTask(tenantId, id, request);
      case 'message/send':
      case 'message/stream':
        return this.sendMessage(tenantId, actorId, id, request, request.method === 'message/stream');
      default:
        return { body: rpcError(id, RPC_ERRORS.methodNotFound, `Unsupported method: ${request.method}`) };
    }
  }

  private async getTask(tenantId: string, id: string | number | null, request: JsonRpcRequest): Promise<A2AResponse> {
    const taskId = String((request.params as { id?: string } | undefined)?.id ?? '');
    if (!taskId) return { body: rpcError(id, RPC_ERRORS.invalidParams, 'tasks/get requires params.id') };
    const task = await this.options.gateway.get(tenantId, taskId);
    if (!task) return { body: rpcError(id, RPC_ERRORS.taskNotFound, 'Task not found') };
    return { body: rpcResult(id, { task: toTaskPayload(task, this.options.maxFindings) }) };
  }

  private async cancelTask(tenantId: string, id: string | number | null, request: JsonRpcRequest): Promise<A2AResponse> {
    const taskId = String((request.params as { id?: string } | undefined)?.id ?? '');
    if (!taskId) return { body: rpcError(id, RPC_ERRORS.invalidParams, 'tasks/cancel requires params.id') };
    const task = await this.options.gateway.cancel(tenantId, taskId);
    if (!task) return { body: rpcError(id, RPC_ERRORS.taskNotFound, 'Task not found') };
    this.events.append(task.id, { event: 'task-status', data: { state: task.state, progress: task.state === 'canceled' ? 1 : undefined } });
    return { body: rpcResult(id, { task: toTaskPayload(task, this.options.maxFindings) }) };
  }

  private async sendMessage(
    tenantId: string,
    actorId: string | null,
    id: string | number | null,
    request: JsonRpcRequest,
    stream: boolean,
  ): Promise<A2AResponse> {
    const parsed = SendMessageParamsSchema.safeParse(request.params ?? {});
    if (!parsed.success) {
      return { body: rpcError(id, RPC_ERRORS.invalidParams, 'Invalid message params', parsed.error.issues) };
    }
    const message = parsed.data.message;
    const data = { ...messageData(message.parts), ...(message.metadata ?? {}), ...(parsed.data.metadata ?? {}) };
    const skill = typeof data.skill === 'string' ? data.skill : 'review-diff';
    if (!SKILLS.has(skill)) {
      return { body: rpcError(id, RPC_ERRORS.invalidParams, `Unknown skill: ${skill}`) };
    }
    const idempotencyKey = typeof data.idempotencyKey === 'string' ? data.idempotencyKey : null;

    const task = await this.options.gateway.submit({
      tenantId,
      actorId,
      skill,
      text: messageText(message.parts),
      data,
      metadata: { ...(message.metadata ?? {}), ...(parsed.data.metadata ?? {}) },
      idempotencyKey,
    });

    this.events.append(task.id, { event: 'task-status', data: { state: 'submitted', stage: 'ingest', progress: 0 } });
    const payload = toTaskPayload(task, this.options.maxFindings);
    if (!stream) return { body: rpcResult(id, { task: payload }) };

    const events: SseEvent[] = [
      this.events.append(task.id, { event: 'task-status', data: { state: task.state, stage: skill, progress: task.state === 'completed' ? 1 : 0.1 } }),
    ];
    if (task.artifact) {
      events.push(this.events.append(task.id, { event: 'artifact', data: { reviewId: task.artifact.reviewId, verdict: task.artifact.verdict, findings: task.artifact.findings } }));
    }
    if (task.state !== 'completed' && task.state !== 'failed') {
      events.push(this.events.append(task.id, { event: 'heartbeat', data: { note: 'review continues server-side; poll tasks/get' } }));
    }
    return { body: rpcResult(id, { task: payload }), sse: events };
  }

  streamTask(tenantId: string, taskId: string, lastEventId?: string | null): string[] {
    void tenantId;
    const replayed = this.events.replay(taskId, lastEventId);
    return replayed.map((event) => formatSseEvent(event)).concat([formatHeartbeat()]);
  }
}

function formatSseEvent(event: SseEvent): string {
  const data = typeof event.data === 'string' ? event.data : JSON.stringify(event.data);
  return `id: ${event.id}\nevent: ${event.event}\ndata: ${data}\n\n`;
}

export function toTaskPayload(task: TaskView, maxFindings = 50) {
  const artifact = task.artifact ? ReviewArtifactSchema.parse({ ...task.artifact, findings: task.artifact.findings.slice(0, maxFindings) }) : null;
  return {
    id: task.id,
    contextId: task.contextId,
    status: {
      state: task.state,
      message: {
        role: 'agent',
        parts: [{ kind: 'text', text: task.message ?? task.error ?? artifact?.summary ?? `Review ${task.state}.` }],
      },
    },
    artifacts: artifact
      ? [
          {
            artifactId: `${task.id}-review`,
            name: 'quorum-review',
            parts: [{ kind: 'data', data: artifact }],
            metadata: { schema: artifact.schema, extension: 'https://quorum.example/a2a/review/v1' },
          },
        ]
      : [],
    metadata: {
      skill: task.skill,
      error: task.error ?? null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    },
  };
}
