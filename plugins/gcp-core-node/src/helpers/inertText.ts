/**
 * User-supplied text written into a merge request, pull request, commit or ticket with the bot's token is rendered
 * inert: forge markup in it (quick actions, mentions, references with or without a sigil, closing keywords, CI skip
 * directives, draft markers, git trailers, Jira wiki macros and links) is broken with a zero-width space,
 * bidirectional and C1 controls are dropped, a block is fenced, and the length is capped.
 *
 * Unicode: forges match some of these forms ignoring case the Unicode way. GitLab's CI skip pattern is a Ruby `/i`
 * regex (`SKIP_PATTERN` in lib/gitlab/ci/pipeline/chain/skip.rb, read in gitlab-org/gitlab on master on 2026-12-07), and
 * Ruby folds `ſ` (U+017F) to `s` and the Kelvin sign (U+212A) to `k`, where a JavaScript `/i` regex without the `u`
 * flag does not. So the text is first brought to Unicode normalisation form NFKC (fullwidth letters and signs,
 * ligatures, `ſ` and the Kelvin sign become their plain forms), and every case-insensitive rule below also carries the
 * `u` flag (Unicode case folding): whatever a forge folds or normalises, the rules have seen it first.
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
const CLOSING = /\b(?:clos(?:e[sd]?|ing)|fix(?:e[sd]|ing)?|resolv(?:e[sd]?|ing)|implement(?:s|ed|ing)?)\b/giu;
/** Bidirectional controls (Unicode UAX #9: embeddings, overrides, isolates, marks) and U+FEFF: text reads as it is. */
const BIDI = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C\uFEFF]/g;

/**
 * CI skip directives. GitLab: `[ci skip]` or `[skip ci]`, any capitalisation, in a commit message skips the push
 * pipeline and in a merge request title skips the merge request pipelines (doc/ci/pipelines/_index.md, "Skip a
 * pipeline", read in the gitlab-org/gitlab repository on master on 2026-12-06; published at
 * https://docs.gitlab.com/ci/pipelines/#skip-a-pipeline, not reachable from the session that wrote this). GitHub:
 * `[skip ci]`, `[ci skip]`, `[no ci]`, `[skip actions]`, `[actions skip]` in the head commit message, or a
 * `skip-checks: true` trailer (https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs,
 * read in the github/docs repository, content/actions/how-tos/manage-workflow-runs/skip-workflow-runs.md). The bracket is broken
 * whatever follows a `skip`, `ci`, `no` or `actions` word, so separator variants (`[skip-ci]`) are covered too.
 */
const SKIP_BRACKET = /\[(?=\s*(?:skip|ci|no|actions)(?![a-z]))/giu;
/**
 * Draft markers of GitLab: `[Draft]`, `Draft:` or `(Draft)` at the start of a merge request title, `draft:` or
 * `fixup!` at the start of a commit message (doc/user/project/merge_requests/drafts.md, read in the gitlab-org/gitlab
 * repository on master on 2026-12-06; published at https://docs.gitlab.com/user/project/merge_requests/drafts/), and
 * `squash!`, which GitLab's commit draft pattern also lists (`DRAFT_REGEX` in app/models/commit.rb). Broken wherever
 * they stand.
 */
const DRAFT = /\b(?:draft\s*[:\])]|fixup!|squash!)/giu;
/** GitHub's `skip-checks` trailer word (any separator, any case). */
const SKIP_CHECKS = /\b(s)(kip[ _-]?checks)/giu;
/** A line git reads as a trailer (`Token: value`: letters, digits, `-`, then `:`; git-interpret-trailers). */
const TRAILER = /^[ \t]*[A-Za-z0-9-]+[ \t]*:/;

/**
 * Where the text can be read as git trailers (`Co-authored-by:`, `Changelog:`, `Signed-off-by:`…). git reads them only
 * in the trailer block at the end of a commit message, never in its first paragraph ("The first paragraph is the title
 * and cannot be trailers", trailer.c, find_trailer_block_start; Documentation/git-interpret-trailers.adoc; both read in
 * git/git on master on 2026-12-07). So the rule runs only on text that can become a commit message:
 * - `body`: a commit message; lines after its first paragraph (all of them when it starts with a blank line).
 * - `all`: a change request description, which the forge can write as a merge commit body (GitLab `%{description}`,
 *   doc/user/project/merge_requests/commit_templates.md, read in gitlab-org/gitlab on master on 2026-12-07).
 * Tickets and titles (default) get no trailer rule: git never reads them as trailers, and a `key: value` line or a
 * `feat: …` title stays as typed. The `skip-checks` word is broken everywhere whatever this says.
 */
export interface InertOptions {
  trailers?: 'body' | 'all';
}

/**
 * Brings the text to NFKC, then drops C0 and C1 control characters (NEL included) other than tab and newline, and
 * DEL; CRLF and the Unicode line and paragraph separators become LF.
 */
function stripControls(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFKC').replace(/\r\n?|[\u2028\u2029]/g, '\n')) {
    const c = ch.charCodeAt(0);
    if (ch === '\n' || ch === '\t' || (c >= 0x20 && c !== 0x7f && (c < 0x80 || c > 0x9f))) out += ch;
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

function neutralise(text: string, keep: readonly string[], options: InertOptions): string {
  const clean = stripControls(text);
  let out = '';
  let last = 0;
  for (const m of clean.matchAll(keepPattern(keep))) {
    out += neutralisePiece(clean.slice(last, m.index)) + m[0];
    last = m.index! + m[0].length;
  }
  out += neutralisePiece(clean.slice(last));
  // Line-start rules run on the whole text: they insert before a line, never inside a kept value. A quick action
  // (`/merge`) and a git trailer (`Co-authored-by:`, `Changelog:`) need the line to start with them.
  const lines = out.split('\n');
  const from = firstTrailerLine(lines, options);
  return lines.map((line, i) => (/^\s*\//.test(line) || (i >= from && TRAILER.test(line)) ? `${ZW}${line}` : line)).join('\n');
}

/** Index of the first line git could read as a trailer (see InertOptions); `lines.length` when none. */
function firstTrailerLine(lines: readonly string[], options: InertOptions): number {
  if (options.trailers === 'all') return 0;
  const blank = lines.findIndex(line => !line.trim());
  return options.trailers === 'body' && blank >= 0 ? blank + 1 : lines.length;
}

function neutralisePiece(text: string): string {
  return text
    // Mentions, GitHub enterprise-team mentions (`@/ent:slug`) and GitLab user names starting with `.` included.
    .replace(/(^|[^\w])@(?=[\w/.-])/g, `$1@${ZW}`)
    // Sigil references: issue `#`, merge request `!`, epic `&`, snippet `$`, milestone `%`.
    .replace(/([#!&$%])(?=\w)/g, `$1${ZW}`)
    .replace(SKIP_BRACKET, `[${ZW}`)
    .replace(SKIP_CHECKS, `$1${ZW}$2`)
    .replace(DRAFT, m => `${m[0]}${ZW}${m.slice(1)}`)
    .replace(/\[~/g, `[${ZW}~`)
    // Jira wiki macros (`{noformat}`, `{html}`, `{code}`…) and links (`[label|url]`) are not formed.
    .replace(/\{(?=[a-z])/giu, `{${ZW}`)
    .replace(/\[(?=[^\]\n]*\|)/g, `[${ZW}`)
    .replace(/\|/g, `${ZW}|`)
    .replace(CLOSING, m => `${m[0]}${ZW}${m.slice(1)}`)
    // References without a sigil: the closing pattern is configurable by the forge's administrator, so no keyword
    // list can hold; the reference itself is broken instead. A URL loses its `://` (no link either), and a digit run
    // after a letter, `-`, `:` or `/` gets a zero-width space before it (issue and work-item URLs, `GL-12`, `[issue:12]`,
    // external tracker keys `PROJ-123`, `GH-12`). GitLab scans the raw text, so the code fence alone does not help.
    .replace(/:\/\//g, `:${ZW}//`)
    .replace(/(?<=[A-Za-z:/-])(?=\d)/g, ZW);
}

function cap(text: string, max: number, marker: string): string {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - marker.length)) + marker;
}

/**
 * `keep`: trusted values (already checked by helpers/trustedFields) left as they are where they stand alone in the
 * text; ISO dates and timestamps are always left as they are.
 */

/** Multi-line user text, inert, at most `max` characters (commit messages with `trailers: 'body'`, Jira bodies). */
export function inertText(text: string, max: number, keep: readonly string[] = [], options: InertOptions = {}): string {
  return cap(neutralise(text, keep, options), max, TRUNCATED);
}

/** One line of user text (titles), inert, at most `max` characters. */
export function inertLine(text: string, max: number, keep: readonly string[] = []): string {
  return cap(neutralise(text.replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ').trim(), keep, {}), max, '…');
}

/** Markdown: user text inside a code fence the text cannot close, inert, at most `max` characters in all. */
export function inertBlock(text: string, max: number, keep: readonly string[] = [], options: InertOptions = {}): string {
  if (!text) return '';
  const body = neutralise(text, keep, options);
  const longest = Math.max(0, ...(body.match(/`+/g) ?? []).map(r => r.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  const room = max - (2 * fence.length + 'text'.length + 2);
  return `${fence}text\n${cap(body, room, TRUNCATED)}\n${fence}`;
}
