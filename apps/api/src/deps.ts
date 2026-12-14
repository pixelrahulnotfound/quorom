import type { A2AProtocol } from '@quorum/a2a';
import type { Database, QueuePort, Store } from '@quorum/db';
import type { Env } from './env.js';

export interface AppDeps {
  store: Store;
  queue: QueuePort;
  env: Env;
  db: Database;
  a2a?: A2AProtocol;
}
