export interface RedactionOptions {
  maskEmails?: boolean;
  patterns?: string[];
}

export interface RedactionReport {
  masked: { email: number; secret: number; custom: number };
  truncatedBytes: number;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

export const SECRET_PATTERNS: RegExp[] = [
  /AKIA[0-9A-Z]{16}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /sk_live_[A-Za-z0-9]{16,}/g,
  /rk_live_[A-Za-z0-9]{16,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b(api[_-]?key|secret|token|password)\s*[:=]\s*["']?[^\s"']{8,}/gi,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];

function cloneRegex(re: RegExp): RegExp {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
  return new RegExp(re.source, flags);
}

export function redactText(
  input: string,
  opts: RedactionOptions = {},
): { text: string; report: RedactionReport } {
  let text = input;
  const report: RedactionReport = { masked: { email: 0, secret: 0, custom: 0 }, truncatedBytes: 0 };

  if (opts.maskEmails !== false) {
    text = text.replace(EMAIL_RE, () => {
      report.masked.email += 1;
      return '[email]';
    });
  }

  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(cloneRegex(pattern), () => {
      report.masked.secret += 1;
      return '[secret]';
    });
  }

  for (const source of opts.patterns ?? []) {
    if (!source) continue;
    try {
      const re = new RegExp(source, 'g');
      text = text.replace(re, () => {
        report.masked.custom += 1;
        return '[redacted]';
      });
    } catch {
      // Invalid tenant-supplied patterns are ignored, never thrown.
    }
  }

  return { text, report };
}

export function redactJson<T>(value: T, opts: RedactionOptions = {}): { value: T; report: RedactionReport } {
  const report: RedactionReport = { masked: { email: 0, secret: 0, custom: 0 }, truncatedBytes: 0 };

  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const result = redactText(node, opts);
      report.masked.email += result.report.masked.email;
      report.masked.secret += result.report.masked.secret;
      report.masked.custom += result.report.masked.custom;
      return result.text;
    }
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) out[k] = walk(v);
      return out;
    }
    return node;
  };

  return { value: walk(value) as T, report };
}

export function mergeReports(a: RedactionReport, b: RedactionReport): RedactionReport {
  return {
    masked: {
      email: a.masked.email + b.masked.email,
      secret: a.masked.secret + b.masked.secret,
      custom: a.masked.custom + b.masked.custom,
    },
    truncatedBytes: a.truncatedBytes + b.truncatedBytes,
  };
}

export function byteSize(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}
