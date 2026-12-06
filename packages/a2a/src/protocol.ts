import { z } from 'zod';

export const JsonRpcRequestSchema = z.object({
  jsonrpc: z.literal('2.0').optional(),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1),
  params: z.record(z.unknown()).optional(),
});
export type JsonRpcRequest = z.infer<typeof JsonRpcRequestSchema>;

export const MessagePartSchema = z.object({
  kind: z.enum(['text', 'data', 'file']).optional(),
  text: z.string().optional(),
  data: z.record(z.unknown()).optional(),
  file: z.record(z.unknown()).optional(),
});
export type MessagePart = z.infer<typeof MessagePartSchema>;

export const MessageSchema = z.object({
  role: z.enum(['user', 'agent']).optional(),
  messageId: z.string().optional(),
  contextId: z.string().optional(),
  taskId: z.string().optional(),
  parts: z.array(MessagePartSchema).default([]),
  metadata: z.record(z.unknown()).optional(),
});

export const SendMessageParamsSchema = z.object({
  message: MessageSchema,
  configuration: z.record(z.unknown()).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export function rpcResult(id: string | number | null, result: unknown) {
  return { jsonrpc: '2.0', id, result };
}

export function rpcError(id: string | number | null, code: number, message: string, data?: unknown) {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

export const RPC_ERRORS = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  taskNotFound: -32001,
  forbidden: -32003,
} as const;

export function messageText(parts: MessagePart[]): string {
  return parts
    .map((part) => part.text ?? '')
    .filter(Boolean)
    .join('\n')
    .trim();
}

export function messageData(parts: MessagePart[]): Record<string, unknown> {
  return parts.reduce<Record<string, unknown>>((acc, part) => ({ ...acc, ...(part.data ?? {}) }), {});
}
