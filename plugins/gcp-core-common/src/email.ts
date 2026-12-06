/**
 * The suite's identity key is the lowercased e-mail of the signed-in user (SUITE §5 "Identity"). IAM principals
 * carry a type prefix (`user:`, `group:`, `serviceAccount:`, `domain:`), documented at
 * https://docs.cloud.google.com/iam/docs/principal-identifiers ; it is stripped here.
 */
const PRINCIPAL_PREFIX = /^(user|group|serviceAccount|domain|deleted:user|deleted:group):/i;

/** Canonical identity key (SUITE.md §5): trims, drops an IAM member prefix, lowercases. */
export function normalizeEmail(value: string): string {
  return value.trim().replace(PRINCIPAL_PREFIX, '').toLowerCase();
}

/** Shape check only (`<local>@<domain>.<tld>`); deliverability is the directory's business. */
export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
