import type { LoggerService } from '@backstage/backend-plugin-api';
import { normalizeEmail } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { logField } from './logField';

/** Addresses remembered per log, so that each is logged once; past this, the oldest is forgotten (bounded memory). */
const REMEMBERED = 1000;

/** The message every gcp-core part logs when it ignores an e-mail outside the suite's format (`isValidEmail`). */
export const REFUSED_EMAIL_MESSAGE = "gcp-core: an e-mail outside the suite's e-mail format was ignored";

/** Logged instead of a value that is not shaped like an address (it may be a directory payload, SUITE.md §5). */
export const NOT_AN_ADDRESS = '<not an address>';

/** Address shape: no blank or control character, exactly one `@`, something on each side. */
const ADDRESS_SHAPE = /^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+$/u;

/**
 * A log of the e-mails a part of gcp-core ignores because they are outside the suite's format (issue #39): each
 * address is logged once per log (case and surrounding blanks ignored), as a warning with the part (`source`) and the
 * address passed through `logField` (redacted, invisible characters flattened, capped; SUITE.md §5 "Logs" allows the
 * e-mail key). Only a value shaped like an address is logged, normalised (`normalizeEmail`: IAM prefix dropped,
 * lowercased); anything else (a name, a display-name recipient `Jane <jane@…>`, a directory record) is logged as
 * NOT_AN_ADDRESS, never as it is. A blank value is not an address: nothing is logged. Without a logger, nothing is
 * logged.
 */
export function createRefusedEmailLog(source: string, logger?: Pick<LoggerService, 'warn'>): (raw: unknown) => void {
  const seen = new Set<string>();
  return raw => {
    if (!logger || typeof raw !== 'string' || raw.trim() === '') return;
    const email = normalizeEmail(raw);
    const key = ADDRESS_SHAPE.test(email) ? email : NOT_AN_ADDRESS;
    if (seen.has(key)) return;
    if (seen.size >= REMEMBERED) seen.delete(seen.values().next().value as string);
    seen.add(key);
    logger.warn(REFUSED_EMAIL_MESSAGE, { source, email: key === NOT_AN_ADDRESS ? key : logField(key) });
  };
}
