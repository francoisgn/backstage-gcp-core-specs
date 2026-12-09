import type { LoggerService } from '@backstage/backend-plugin-api';
import { logField } from './logField';

/** Addresses remembered per log, so that each is logged once; past this, the oldest is forgotten (bounded memory). */
const REMEMBERED = 1000;

/** The message every gcp-core part logs when it ignores an e-mail outside the suite's format (`isValidEmail`). */
export const REFUSED_EMAIL_MESSAGE = "gcp-core: an e-mail outside the suite's e-mail format was ignored";

/**
 * A log of the e-mails a part of gcp-core ignores because they are outside the suite's format (issue #39): each
 * address is logged once per log (case and surrounding blanks ignored), as a warning with the part (`source`) and the
 * address passed through `logField` (redacted, invisible characters flattened, capped; SUITE.md §5 "Logs" allows the
 * e-mail key). A blank value is not an address: nothing is logged. Without a logger, nothing is logged.
 */
export function createRefusedEmailLog(source: string, logger?: Pick<LoggerService, 'warn'>): (raw: unknown) => void {
  const seen = new Set<string>();
  return raw => {
    if (!logger || typeof raw !== 'string' || raw.trim() === '') return;
    const key = raw.trim().toLowerCase();
    if (seen.has(key)) return;
    if (seen.size >= REMEMBERED) seen.delete(seen.values().next().value as string);
    seen.add(key);
    logger.warn(REFUSED_EMAIL_MESSAGE, { source, email: logField(raw.trim()) });
  };
}
