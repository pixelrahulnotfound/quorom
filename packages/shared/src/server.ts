import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { z } from 'zod';

const bool = z.preprocess(
  (value) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value),
  z.boolean(),
);

export const RuntimeConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().default('postgres://quorum:quorum-local@localhost:5432/quorum'),
  PUBLIC_BASE_URL: z.string().default('http://localhost:8080'),
  WEB_BASE_URL: z.string().default('http://localhost:5173'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://localhost:4173'),

  // Auth & sessions
  ALLOW_DEV_AUTH: bool.default(true),
  SESSION_SECRET: z.string().default('dev-session-secret-change-in-production-32bytes'),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(168),
  ENCRYPTION_MASTER_KEY: z.string().default('dev-master-key-change-in-production-32bytes'),
  ENCRYPTION_PREVIOUS_KEYS: z.string().default(''),
  QUORUM_BOOTSTRAP_SIGNUP_TOKEN: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  EMAIL_FROM: z.string().default('noreply@quorum.dev'),
  RESEND_API_KEY: z.string().optional(),

  // GitHub App
  GITHUB_APP_ID: z.string().optional(),
  GITHUB_PRIVATE_KEY: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_APP_SLUG: z.string().default('quorum-review'),
  GITHUB_TOKEN: z.string().optional(),

  // Billing (Stripe)
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_TEAM_PRICE_ID: z.string().optional(),
  STRIPE_APP_SUCCESS_URL: z.string().optional(),
  STRIPE_APP_CANCEL_URL: z.string().optional(),

  // Rate limiting & worker
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(120),
  REVIEW_WAIT_MS: z.coerce.number().int().positive().default(20_000),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),
  JOB_MAX_ATTEMPTS: z.coerce.number().int().positive().default(3),
  REPORT_INTERVAL_MS: z.coerce.number().int().positive().default(30_000),

  // LLM defaults (BYOK keys override per tenant)
  LLM_ENABLED: bool.default(false),
  LLM_FAST_MODEL: z.string().default('claude-haiku-4-5'),
  LLM_REVIEW_MODEL: z.string().default('claude-sonnet-4-5'),

  // Object storage (S3 / MinIO)
  S3_ENDPOINT: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),

  // Observability
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
});

export type RuntimeConfig = z.infer<typeof RuntimeConfigSchema>;

export function loadRuntimeConfig(source: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const cfg = RuntimeConfigSchema.parse(source);
  if (cfg.NODE_ENV === 'production') {
    if (cfg.ALLOW_DEV_AUTH) throw new Error('ALLOW_DEV_AUTH must be false in production');
    if (cfg.SESSION_SECRET.startsWith('dev-') || cfg.SESSION_SECRET.length < 32) {
      throw new Error('SESSION_SECRET must be set to a strong secret (>= 32 chars) in production');
    }
    if (cfg.ENCRYPTION_MASTER_KEY.startsWith('dev-') || cfg.ENCRYPTION_MASTER_KEY.length < 32) {
      throw new Error('ENCRYPTION_MASTER_KEY must be set to a strong secret (>= 32 chars) in production');
    }
    const previousKeys = cfg.ENCRYPTION_PREVIOUS_KEYS.split(',').map((key) => key.trim()).filter(Boolean);
    if (previousKeys.some((key) => key.startsWith('dev-') || key.length < 32)) {
      throw new Error('Every ENCRYPTION_PREVIOUS_KEYS entry must be a strong secret (>= 32 chars) in production');
    }
  }
  return cfg;
}

// --- Encryption (AES-256-GCM) for BYOK keys & tenant secrets --------------

function deriveKey(masterKey: string): Buffer {
  return createHash('sha256').update(masterKey, 'utf8').digest();
}

export function encryptSecret(plaintext: string, masterKey: string): string {
  const key = deriveKey(masterKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecret(ciphertext: string, masterKey: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Invalid encrypted secret format');
  const [, ivB64, tagB64, dataB64] = parts;
  const key = deriveKey(masterKey);
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64!, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64!, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64!, 'base64url')), decipher.final()]).toString('utf8');
}

export function encryptionKeyring(primaryKey: string, previousKeys = ''): string[] {
  return [...new Set([primaryKey, ...previousKeys.split(',').map((key) => key.trim()).filter(Boolean)])];
}

export function decryptSecretWithKeyring(ciphertext: string, keys: string[]): { plaintext: string; keyIndex: number } {
  for (let index = 0; index < keys.length; index += 1) {
    try {
      return { plaintext: decryptSecret(ciphertext, keys[index]!), keyIndex: index };
    } catch {
      // Try the next configured key without exposing which key failed.
    }
  }
  throw new Error('Unable to decrypt secret with the configured encryption keys');
}

export function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

// --- Signed state tokens (OAuth, GitHub installation linking) -------------

export function signState(payload: Record<string, unknown>, secret: string, ttlSeconds = 900): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp }), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyState<T extends Record<string, unknown>>(token: string, secret: string): (T & { exp: number }) | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & { exp?: number };
    if (typeof decoded.exp !== 'number' || decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded as T & { exp: number };
  } catch {
    return null;
  }
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function sha256Buf(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

// --- Object storage port (S3/MinIO SigV4 via fetch, or no-op fallback) ----

export interface ObjectStoragePort {
  readonly enabled: boolean;
  putObject(key: string, body: string, contentType?: string): Promise<string | null>;
  getObject(key: string): Promise<string | null>;
  deleteObject(key: string): Promise<void>;
}

export class NullObjectStorage implements ObjectStoragePort {
  readonly enabled = false;
  async putObject(): Promise<string | null> { return null; }
  async getObject(): Promise<string | null> { return null; }
  async deleteObject(): Promise<void> { return; }
}

export class S3ObjectStorage implements ObjectStoragePort {
  readonly enabled = true;
  constructor(
    private readonly opts: {
      endpoint: string;
      bucket: string;
      region: string;
      accessKey: string;
      secretKey: string;
      fetchImpl?: typeof fetch;
    },
  ) {}

  private get fetchFn(): typeof fetch {
    return this.opts.fetchImpl ?? fetch;
  }

  private async signedFetch(method: 'PUT' | 'GET' | 'DELETE', key: string, body?: string, contentType = 'application/octet-stream'): Promise<Response> {
    const base = this.opts.endpoint.replace(/\/$/, '');
    const cleanKey = key.replace(/^\/+/, '');
    const url = new URL(`${base}/${this.opts.bucket}/${cleanKey}`);
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = createHash('sha256').update(body ?? '', 'utf8').digest('hex');
    const host = url.host;

    const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = [method, url.pathname, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
    const scope = `${dateStamp}/${this.opts.region}/s3/aws4_request`;
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');

    const kDate = createHmac('sha256', `AWS4${this.opts.secretKey}`).update(dateStamp).digest();
    const kRegion = createHmac('sha256', kDate).update(this.opts.region).digest();
    const kService = createHmac('sha256', kRegion).update('s3').digest();
    const kSigning = createHmac('sha256', kService).update('aws4_request').digest();
    const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    const headers: Record<string, string> = {
      host,
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      authorization: `AWS4-HMAC-SHA256 Credential=${this.opts.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    };
    if (body !== undefined) headers['content-type'] = contentType;
    return this.fetchFn(url.toString(), { method, headers, body });
  }

  async putObject(key: string, body: string, contentType = 'application/json'): Promise<string | null> {
    const res = await this.signedFetch('PUT', key, body, contentType);
    if (!res.ok) throw new Error(`S3 PUT ${key} failed: ${res.status}`);
    return `s3://${this.opts.bucket}/${key.replace(/^\/+/, '')}`;
  }

  async getObject(key: string): Promise<string | null> {
    const res = await this.signedFetch('GET', key);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`S3 GET ${key} failed: ${res.status}`);
    return res.text();
  }

  async deleteObject(key: string): Promise<void> {
    const res = await this.signedFetch('DELETE', key);
    if (!res.ok && res.status !== 404) throw new Error(`S3 DELETE ${key} failed: ${res.status}`);
  }
}

export function createObjectStorage(config: Pick<RuntimeConfig, 'S3_ENDPOINT' | 'S3_BUCKET' | 'S3_REGION' | 'S3_ACCESS_KEY' | 'S3_SECRET_KEY'>): ObjectStoragePort {
  if (config.S3_ENDPOINT && config.S3_BUCKET && config.S3_ACCESS_KEY && config.S3_SECRET_KEY) {
    return new S3ObjectStorage({
      endpoint: config.S3_ENDPOINT,
      bucket: config.S3_BUCKET,
      region: config.S3_REGION,
      accessKey: config.S3_ACCESS_KEY,
      secretKey: config.S3_SECRET_KEY,
    });
  }
  return new NullObjectStorage();
}

// --- Observability (OTLP HTTP + Sentry DSN + structured logging) ----------

export interface TelemetryOptions {
  serviceName: string;
  otlpEndpoint?: string;
  sentryDsn?: string;
  environment?: string;
  fetchImpl?: typeof fetch;
}

export class TelemetryClient {
  private readonly fetchFn: typeof fetch;

  constructor(private readonly opts: TelemetryOptions) {
    this.fetchFn = opts.fetchImpl ?? fetch;
  }

  async emitSpan(input: {
    traceId?: string;
    name: string;
    startTimeMs: number;
    endTimeMs: number;
    attributes?: Record<string, string | number | boolean>;
    status?: 'ok' | 'error';
  }): Promise<void> {
    if (!this.opts.otlpEndpoint) return;
    const traceId = input.traceId ?? randomBytes(16).toString('hex');
    const spanId = randomBytes(8).toString('hex');
    const attrs = Object.entries(input.attributes ?? {}).map(([key, value]) => ({
      key,
      value:
        typeof value === 'boolean'
          ? { boolValue: value }
          : typeof value === 'number'
            ? { doubleValue: value }
            : { stringValue: String(value) },
    }));
    const body = {
      resourceSpans: [
        {
          resource: {
            attributes: [
              { key: 'service.name', value: { stringValue: this.opts.serviceName } },
              { key: 'deployment.environment', value: { stringValue: this.opts.environment ?? 'development' } },
            ],
          },
          scopeSpans: [
            {
              scope: { name: 'quorum' },
              spans: [
                {
                  traceId,
                  spanId,
                  name: input.name,
                  kind: 1,
                  startTimeUnixNano: String(Math.trunc(input.startTimeMs * 1_000_000)),
                  endTimeUnixNano: String(Math.trunc(input.endTimeMs * 1_000_000)),
                  attributes: attrs,
                  status: { code: input.status === 'error' ? 2 : 1 },
                },
              ],
            },
          ],
        },
      ],
    };
    await this.fetchFn(`${this.opts.otlpEndpoint.replace(/\/$/, '')}/v1/traces`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => undefined);
  }

  async reportError(error: unknown, context: Record<string, unknown> = {}): Promise<void> {
    if (!this.opts.sentryDsn) return;
    try {
      const url = new URL(this.opts.sentryDsn);
      const projectId = url.pathname.replace(/^\/+/, '');
      const publicKey = url.username;
      const endpoint = `${url.protocol}//${url.host}/api/${projectId}/envelope/`;
      const eventId = randomBytes(16).toString('hex');
      const err = error instanceof Error ? error : new Error(String(error));
      const envelopeHeader = JSON.stringify({ event_id: eventId, dsn: this.opts.sentryDsn });
      const itemHeader = JSON.stringify({ type: 'event' });
      const payload = JSON.stringify({
        event_id: eventId,
        timestamp: Math.floor(Date.now() / 1000),
        platform: 'node',
        environment: this.opts.environment ?? 'development',
        server_name: this.opts.serviceName,
        exception: {
          values: [{ type: err.name, value: err.message, stacktrace: undefined }],
        },
        extra: context,
      });
      await this.fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-sentry-envelope',
          'x-sentry-auth': `Sentry sentry_version=7, sentry_key=${publicKey}, sentry_client=quorum/1.0`,
        },
        body: `${envelopeHeader}\n${itemHeader}\n${payload}`,
      });
    } catch {
      // never crash the caller while reporting an error
    }
  }
}
