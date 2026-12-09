/**
 * Schemeless URL userinfo (`user:password@host`, `//user:password@host`) replaced by `<redacted>@`, for redactText.
 *
 * Same result as the regular expression
 * `(^|[\s"'(=]|\/\/)[^\s"'@/:()]+:[^\s"']*@(?=<host>)` (replacement `$1<redacted>@`), where the password may hold `@`
 * or `/` up to the last `@` before a host: a dotted name, a bracketed IPv6 address, or a single label followed by a
 * port, a path or the end (`localhost:5432`, `db/`). That expression tried every `(`, `=` and `//` of a long run and
 * read to the end of the run from each, so it cost quadratic time; this walk reads each character a bounded number of
 * times (linear time). Not exported from the package: redactText is the interface.
 */
const HOST = /(?:[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+|\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9-]+(?:[:/\s"'),;]|$))/y;
/** Characters a match never crosses: white space and quotes. */
const BREAK = /[\s"']/;
/** Characters that end the user part. */
const USER_END = /[\s"'@/:()]/;

/**
 * Index of the last `@` of `text[from, to)` followed by a host, or -1. The backward search stays inside the run (a
 * search back to the start of the whole text would cost the distance to it for every run: quadratic time).
 */
function lastHostAt(text: string, from: number, to: number): number {
  for (let at = to - 1; at >= from; at--) {
    if (text[at] !== '@') continue;
    HOST.lastIndex = at + 1;
    if (HOST.test(text)) return at;
  }
  return -1;
}

/** Where a user part may start inside the run `text[from, to)`, in the order the expression tried them. */
function* userStarts(text: string, from: number, to: number): Generator<number> {
  yield from;
  for (let i = from; i < to; i++) {
    if (text[i] === '(' || text[i] === '=') yield i + 1;
    else if (text[i] === '/' && text[i + 1] === '/') yield i + 2;
  }
}

/** The run `text[from, to)` (no white space, no quote) with its userinfo replaced, if it has one. */
function redactRun(text: string, from: number, to: number): string {
  const at = lastHostAt(text, from, to);
  if (at < 0) return text.slice(from, to);
  let end = -1;
  for (const user of userStarts(text, from, to)) {
    // `end`: first character that ends the user part starting at `user`; shared by the starts before it (linear).
    if (end < user) for (end = user; end < to && !USER_END.test(text[end]); end++);
    if (end >= at) break;
    if (end > user && text[end] === ':') return `${text.slice(from, user)}<redacted>${text.slice(at, to)}`;
  }
  return text.slice(from, to);
}

export function redactUserinfo(text: string): string {
  let out = '';
  let from = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || BREAK.test(text[i])) {
      out += redactRun(text, from, i) + (text[i] ?? '');
      from = i + 1;
    }
  }
  return out;
}
