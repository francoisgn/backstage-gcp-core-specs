import { z } from 'zod';
import { configBoolean, configNumber } from './index';

describe('configBoolean', () => {
  const schema = z.object({ shadowMode: configBoolean(true), dryRun: configBoolean(false) });

  it('accepts real booleans and the exact strings "true" / "false" (env substitution)', () => {
    expect(schema.parse({ shadowMode: 'false', dryRun: ' TRUE ' })).toEqual({ shadowMode: false, dryRun: true });
    expect(schema.parse({ shadowMode: false, dryRun: true })).toEqual({ shadowMode: false, dryRun: true });
  });

  it('applies the default only when the key is absent', () => {
    expect(schema.parse({})).toEqual({ shadowMode: true, dryRun: false });
  });

  it('rejects anything else instead of silently defaulting (a safety switch never fails open)', () => {
    for (const bad of ['yes', '1', '', '${SHADOW_MODE}', 0, null]) {
      expect(schema.safeParse({ shadowMode: bad }).success).toBe(false);
    }
  });
});

describe('configNumber', () => {
  const schema = z.object({ ttl: configNumber(300, { min: 0, int: true }), ratio: configNumber(0.5) });

  it('accepts numbers and plain numeric strings, defaults when absent', () => {
    expect(schema.parse({ ttl: '60', ratio: ' 0.25 ' })).toEqual({ ttl: 60, ratio: 0.25 });
    expect(schema.parse({})).toEqual({ ttl: 300, ratio: 0.5 });
  });

  it('rejects non-numeric, out-of-range and non-integer values', () => {
    for (const bad of ['', 'abc', '1e', '${TTL}', '0x10', 'Infinity', -1, '1.5', true]) {
      expect(schema.safeParse({ ttl: bad }).success).toBe(false);
    }
  });
});
