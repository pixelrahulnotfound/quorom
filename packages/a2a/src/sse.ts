export interface SseEvent {
  id: string;
  event: string;
  data: unknown;
}

export function formatSse(event: SseEvent): string {
  const data = typeof event.data === 'string' ? event.data : JSON.stringify(event.data);
  return `id: ${event.id}\nevent: ${event.event}\ndata: ${data}\n\n`;
}

export function formatHeartbeat(at = Date.now()): string {
  return `event: heartbeat\ndata: ${JSON.stringify({ at: new Date(at).toISOString() })}\n\n`;
}

/**
 * Bounded, TTL'd replay buffer for SSE resume via Last-Event-ID. Keeps at most
 * `maxEvents` per task for at most `ttlMs` (15 minutes by default).
 */
export class EventBuffer {
  private readonly buffers = new Map<string, { events: SseEvent[]; updatedAt: number }>();

  constructor(
    private readonly maxEvents = 200,
    private readonly ttlMs = 15 * 60 * 1000,
  ) {}

  append(taskId: string, event: Omit<SseEvent, 'id'> & { id?: string }): SseEvent {
    this.prune();
    const entry = this.buffers.get(taskId) ?? { events: [], updatedAt: Date.now() };
    const stored: SseEvent = { id: event.id ?? `${entry.events.length + 1}`, event: event.event, data: event.data };
    entry.events.push(stored);
    if (entry.events.length > this.maxEvents) entry.events.splice(0, entry.events.length - this.maxEvents);
    entry.updatedAt = Date.now();
    this.buffers.set(taskId, entry);
    return stored;
  }

  replay(taskId: string, afterId?: string | null): SseEvent[] {
    this.prune();
    const entry = this.buffers.get(taskId);
    if (!entry) return [];
    if (!afterId) return [...entry.events];
    const index = entry.events.findIndex((event) => event.id === afterId);
    return index === -1 ? [...entry.events] : entry.events.slice(index + 1);
  }

  clear(taskId: string): void {
    this.buffers.delete(taskId);
  }

  private prune(): void {
    const cutoff = Date.now() - this.ttlMs;
    for (const [taskId, entry] of this.buffers) {
      if (entry.updatedAt < cutoff) this.buffers.delete(taskId);
    }
  }
}
