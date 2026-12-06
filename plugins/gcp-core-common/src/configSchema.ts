import { z } from 'zod';

/**
 * Strict boolean for configuration read with zod. Backstage substitutes `${ENV_VAR}` as a string, and
 * `z.boolean().default(x)` would reject or coerce it badly; a safety switch must never fall back to its default on
 * a malformed value. Accepts a boolean or exactly `"true"` / `"false"` (trimmed, any case); absent = `defaultValue`;
 * anything else is a validation error.
 */
export function configBoolean(defaultValue: boolean) {
  return z.preprocess(v => {
    if (v === undefined) return defaultValue;
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      if (s === 'true') return true;
      if (s === 'false') return false;
    }
    return v;
  }, z.boolean());
}

/**
 * Strict number for configuration read with zod: a finite number or a plain decimal string (`"60"`, `"-1.5"`);
 * absent = `defaultValue`; hex, exponent, `Infinity`, an empty or unresolved `${VAR}` string is a validation error.
 */
export function configNumber(defaultValue: number, options: { min?: number; max?: number; int?: boolean } = {}) {
  let schema = z.number().finite();
  if (options.int) schema = schema.int();
  if (options.min !== undefined) schema = schema.min(options.min);
  if (options.max !== undefined) schema = schema.max(options.max);
  return z.preprocess(v => {
    if (v === undefined) return defaultValue;
    if (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v)) return Number(v);
    return v;
  }, schema);
}
