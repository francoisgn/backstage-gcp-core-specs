/**
 * Whether a word is a Google resource name (`folders/<id>/projects/<project-id>`): kept readable by redactText and
 * never taken for a secret by the credential pair rules (credentialPairs.ts). Not exported from the package.
 *
 * A resource name is one or more `collection/id` pairs, `/` between them and an optional `/` at the end; a collection
 * is a lower-case letter and at least one more letter, an id 1 to 63 letters, digits, `_` or `-`. The word is split at
 * `/` and each part is checked once: linear time. (A single pattern that repeats `collection/id/?` is ambiguous, an id
 * may stop inside a part and the rest be read as the next collection, and a word that fails at its end then costs
 * exponential time.)
 */
const COLLECTION = /^[a-z][a-zA-Z]+$/;
const ID = /^[A-Za-z0-9_-]{1,63}$/;

export function isResourceName(word: string): boolean {
  const parts = (word.endsWith('/') ? word.slice(0, -1) : word).split('/');
  if (parts.length % 2 !== 0) return false;
  for (let i = 0; i < parts.length; i += 2) {
    if (!COLLECTION.test(parts[i]) || !ID.test(parts[i + 1])) return false;
  }
  return true;
}
