export type Job =
  | { type: 'review'; runId: string }
  | { type: 'precheck'; precheckId: string };

export type JobHandler = (job: Job) => Promise<void>;

export interface JobQueue {
  enqueue(job: Job): Promise<void>;
  start(handler: JobHandler): void;
  stop(): Promise<void>;
  healthy(): boolean;
  pending(): number;
}

export class InMemoryQueue implements JobQueue {
  private jobs: Job[] = [];
  private handler: JobHandler | null = null;
  private draining = false;
  private stopped = false;

  async enqueue(job: Job): Promise<void> {
    if (this.stopped) throw new Error('queue is stopped');
    this.jobs.push(job);
    if (this.handler) void this.drain();
  }

  start(handler: JobHandler): void {
    this.handler = handler;
    void this.drain();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.handler = null;
  }

  healthy(): boolean {
    return !this.stopped;
  }

  pending(): number {
    return this.jobs.length;
  }

  private async drain(): Promise<void> {
    if (this.draining || !this.handler) return;
    this.draining = true;
    try {
      while (this.jobs.length > 0 && !this.stopped) {
        const job = this.jobs.shift()!;
        try {
          await this.handler(job);
        } catch (error) {
          console.error('job failed', job, error);
        }
      }
    } finally {
      this.draining = false;
    }
  }
}
