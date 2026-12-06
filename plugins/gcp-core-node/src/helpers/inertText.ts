/**
 * User-supplied text written into a merge request, pull request, commit or ticket with the bot's token is rendered
 * inert: forge markup in it is broken with a zero-width space, a block is fenced, and the length is capped.
 */
const ZW = '​';
const TRUNCATED = '\n… (truncated)';
const CLOSING = /\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?|implement(?:s|ed|ing)?)(\s)/gi;

/** Drops C0 control characters other than tab and newline (and DEL); CRLF becomes LF. */
function stripControls(text: string): string {
  let out = '';
  for (const ch of text.replace(/\r\n?/g, '\n')) {
    const c = ch.charCodeAt(0);
    if (ch === '\n' || ch === '\t' || (c >= 0x20 && c !== 0x7f)) out += ch;
  }
  return out;
}

function neutralise(text: string): string {
  return stripControls(text)
    .split('\n')
    .map(line => (/^\s*\//.test(line) ? `${ZW}${line}` : line))
    .join('\n')
    .replace(/(^|[^\w])@(?=[\w-])/g, `$1@${ZW}`)
    .replace(/([#!])(?=\w)/g, `$1${ZW}`)
    .replace(/\[~/g, `[${ZW}~`)
    .replace(/\{noformat\}/gi, m => `{${ZW}${m.slice(1)}`)
    .replace(CLOSING, `$1${ZW}$2`);
}

function cap(text: string, max: number, marker: string): string {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - marker.length)) + marker;
}

/** Multi-line user text, inert, at most `max` characters (commit messages, Jira bodies). */
export function inertText(text: string, max: number): string {
  return cap(neutralise(text), max, TRUNCATED);
}

/** One line of user text (titles), inert, at most `max` characters. */
export function inertLine(text: string, max: number): string {
  return cap(neutralise(text.replace(/\s*[\r\n]+\s*/g, ' ').trim()), max, '…');
}

/** Markdown: user text inside a code fence the text cannot close, inert, at most `max` characters in all. */
export function inertBlock(text: string, max: number): string {
  if (!text) return '';
  const body = neutralise(text);
  const longest = Math.max(0, ...(body.match(/`+/g) ?? []).map(r => r.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  const room = max - (2 * fence.length + 'text'.length + 2);
  return `${fence}text\n${cap(body, room, TRUNCATED)}\n${fence}`;
}
