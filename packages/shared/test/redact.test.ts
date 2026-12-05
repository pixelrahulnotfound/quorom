import { describe, expect, it } from 'vitest';
import { redactJson, redactText } from '../src/redact';

describe('redactText', () => {
  it('masks emails and common secrets', () => {
    const { text, report } = redactText('contact dev@example.com key AKIAABCDEFGHIJKLMNOP token=abcdefgh12345');
    expect(text).not.toContain('dev@example.com');
    expect(text).not.toContain('AKIAABCDEFGHIJKLMNOP');
    expect(report.masked.email).toBe(1);
    expect(report.masked.secret).toBeGreaterThanOrEqual(2);
  });

  it('applies custom patterns and ignores invalid ones', () => {
    const { text, report } = redactText('internal-123 and public-456', {
      patterns: ['internal-\\d+', '('],
    });
    expect(text).toContain('[redacted]');
    expect(text).toContain('public-456');
    expect(report.masked.custom).toBe(1);
  });

  it('redacts nested JSON strings', () => {
    const { value } = redactJson({ a: ['x@y.com'], b: { note: 'ghp_abcdefghijklmnopqrstuvwxyz0123' } });
    expect(JSON.stringify(value)).not.toContain('x@y.com');
    expect(JSON.stringify(value)).not.toContain('ghp_');
  });
});
