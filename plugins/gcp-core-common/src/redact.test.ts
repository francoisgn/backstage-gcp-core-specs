import { GcpCoreError, redactText, safeErrorSummary, toErrorBody } from './index';

const LEAKY = 'POST https://bot:hunter2@git.example.com/api/v4/x?private_token=abc123&ok=1#frag failed: Authorization: Bearer ya29.a0AfH6SMBsecret token=s3cr3t password: p4ss glpat-AbCdEfGhIjKlMnOpQrStUv ghp_0123456789abcdefghijABCDEFGHIJ eyJhbGciOi.eyJzdWIiOi.SflKxwRJSMeKKF2QT4fwpM';

describe('redactText', () => {
  it('removes credentials, query strings, tokens and opaque secrets', () => {
    const out = redactText(LEAKY);
    for (const secret of ['bot', 'hunter2', 'abc123', 'frag', 'ya29.', 's3cr3t', 'p4ss', 'glpat-', 'ghp_', 'eyJhbGciOi']) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain('https://git.example.com/api/v4/x');
    expect(out).toContain('Authorization: <redacted>');
    expect(redactText('header Bearer abc.def-123')).toBe('header Bearer <redacted>');
  });

  it('keeps ordinary text and caps the length', () => {
    expect(redactText('Project demo-a not found')).toBe('Project demo-a not found');
    expect(redactText('x'.repeat(10).concat(' ', 'y '.repeat(400))).length).toBeLessThanOrEqual(301);
  });

  it('replaces a long opaque string', () => {
    expect(redactText('key AbCdEfGhIjKlMnOpQrStUvWxYz0123456789AbCd end')).toBe('key <redacted> end');
  });
});

describe('safeErrorSummary and toErrorBody', () => {
  it('a suite error keeps its code and a redacted message', () => {
    const err = new GcpCoreError('UPSTREAM_ERROR', `call to ${'https://u:p@h.example.com/a?token=t'} failed`, { url: 'https://u:p@h.example.com/a?token=t', status: 502 });
    expect(safeErrorSummary(err)).toEqual({ code: 'UPSTREAM_ERROR', message: 'call to https://h.example.com/a failed' });
    const body = toErrorBody(err);
    expect(JSON.stringify(body)).not.toMatch(/u:p@|token=t/);
    expect(body.error.details).toEqual({ url: 'https://h.example.com/a', status: 502 });
  });

  it('an unknown error is INTERNAL without its text', () => {
    expect(safeErrorSummary(new Error('https://u:p@h.example.com'))).toEqual({ code: 'INTERNAL', message: 'Internal error' });
    expect(safeErrorSummary('boom')).toEqual({ code: 'INTERNAL', message: 'Internal error' });
  });

  it('recognises a suite error from another copy of the package (duck typing)', () => {
    const foreign = Object.assign(new Error('x token=abc'), { name: 'GcpCoreError', code: 'CONFLICT' });
    expect(safeErrorSummary(foreign)).toEqual({ code: 'CONFLICT', message: 'x token=<redacted>' });
  });
});
