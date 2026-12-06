/**
 * User-supplied text written into a merge request, pull request, commit or ticket with the bot's token is rendered
 * inert: forge markup in it (quick actions, mentions, references with or without a sigil, closing keywords, Jira wiki
 * macros and links) is
 * broken with a zero-width space, bidirectional controls are dropped, a block is fenced, and the length is capped.
 */
import { ISO_DATE_SOURCE } from './trustedFields';

const ZW = '​';
const TRUNCATED = '\n… (truncated)';
/**
 * Closing keywords of GitLab (Close, Closes, Closed, Closing, Fix, Fixes, Fixed, Fixing, Resolve, Resolves, Resolved,
 * Resolving, Implement, Implements, Implemented, Implementing; optional colon) and GitHub (close, closes, closed, fix,
 * fixes, fixed, resolve, resolves, resolved; optional colon), any case. The official pages
 * (https://docs.gitlab.com/user/project/issues/managing_issues/#closing-issues-automatically and
 * https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue)
 * could not be fetched when this was written: the list is a deliberate superset, and the keyword itself is broken
 * (a zero-width space after its first letter), so no separator, colon or reference form after it can match.
 */
const CLOSING = /\b(?:clos(?:e[sd]?|ing)|fix(?:e[sd]|ing)?|resolv(?:e[sd]?|ing)|implement(?:s|ed|ing)?)\b/gi;
/** Bidirectional controls (Unicode UAX #9: embeddings, overrides, isolates, marks) and U+FEFF: text reads as it is. */
const BIDI = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C\uFEFF]/g;

/** Drops C0 control characters other than tab and newline (and DEL); CRLF becomes LF. */
function stripControls(text: string): string {
  let out = '';
  for (const ch of text.replace(/\r\n?/g, '\n')) {
    const c = ch.charCodeAt(0);
    if (ch === '\n' || ch === '\t' || (c >= 0x20 && c !== 0x7f)) out += ch;
  }
  return out.replace(BIDI, '');
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Where a trusted value (helpers/trustedFields: project id, actor e-mail, ISO date) may stand as it is inside user
 * text: after the start of the text, a space or `(`, `"`, `'`, `,`, `;`, and before the end, a space or `)`, `.`, `,`,
 * `;`, `:`, `!`, `?`, `"`, `'`. Next to anything else (`#`, `@`, `-`, `/`, `[issue:`, `{`, a letter…) it is user text
 * and neutralised: a kept value never completes a reference, a mention or a macro.
 */
function keepPattern(keep: readonly string[]): RegExp {
  const values = [...new Set(keep.filter(v => v))].sort((a, b) => b.length - a.length).map(escape);
  return new RegExp(`(?<=^|[\\s("',;])(?:${[...values, ISO_DATE_SOURCE].join('|')})(?=$|[\\s).,;:!?"'])`, 'g');
}

function neutralise(text: string, keep: readonly string[] = []): string {
  const clean = stripControls(text);
  let out = '';
  let last = 0;
  for (const m of clean.matchAll(keepPattern(keep))) {
    out += neutralisePiece(clean.slice(last, m.index)) + m[0];
    last = m.index! + m[0].length;
  }
  out += neutralisePiece(clean.slice(last));
  // Line-start rules run on the whole text: they insert before a line, never inside a kept value.
  return out
    .split('\n')
    .map(line => (/^\s*\//.test(line) ? `${ZW}${line}` : line))
    .join('\n');
}

function neutralisePiece(text: string): string {
  return text
    // Mentions, GitHub enterprise-team mentions (`@/ent:slug`) included.
    .replace(/(^|[^\w])@(?=[\w/-])/g, `$1@${ZW}`)
    .replace(/([#!])(?=\w)/g, `$1${ZW}`)
    .replace(/\[~/g, `[${ZW}~`)
    // Jira wiki macros (`{noformat}`, `{html}`, `{code}`…) and links (`[label|url]`) are not formed.
    .replace(/\{(?=[a-z])/gi, `{${ZW}`)
    .replace(/\[(?=[^\]\n]*\|)/g, `[${ZW}`)
    .replace(/\|/g, `${ZW}|`)
    .replace(CLOSING, m => `${m[0]}${ZW}${m.slice(1)}`)
    // References without a sigil: the closing pattern is configurable by the forge's administrator, so no keyword
    // list can hold; the reference itself is broken instead. A URL loses its `://`, and a digit run after a letter,
    // `-`, `:`, `/` or `[` gets a zero-width space before it (issue and work-item URLs, `GL-12`, `[issue:12]`,
    // external tracker keys `PROJ-123`, `GH-12`). GitLab scans the raw text, so the code fence alone does not help.
    .replace(/:\/\//g, `:${ZW}//`)
    .replace(/(?<=[A-Za-z:/[-])(?=\d)/g, ZW);
}

function cap(text: string, max: number, marker: string): string {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - marker.length)) + marker;
}

/**
 * `keep`: trusted values (already checked by helpers/trustedFields) left as they are where they stand alone in the
 * text; ISO dates and timestamps are always left as they are.
 */

/** Multi-line user text, inert, at most `max` characters (commit messages, Jira bodies). */
export function inertText(text: string, max: number, keep: readonly string[] = []): string {
  return cap(neutralise(text, keep), max, TRUNCATED);
}

/** One line of user text (titles), inert, at most `max` characters. */
export function inertLine(text: string, max: number, keep: readonly string[] = []): string {
  return cap(neutralise(text.replace(/\s*[\r\n]+\s*/g, ' ').trim(), keep), max, '…');
}

/** Markdown: user text inside a code fence the text cannot close, inert, at most `max` characters in all. */
export function inertBlock(text: string, max: number, keep: readonly string[] = []): string {
  if (!text) return '';
  const body = neutralise(text, keep);
  const longest = Math.max(0, ...(body.match(/`+/g) ?? []).map(r => r.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  const room = max - (2 * fence.length + 'text'.length + 2);
  return `${fence}text\n${cap(body, room, TRUNCATED)}\n${fence}`;
}
