// Shared by the provider tests: hostile user text and the check that a forge would not act on it.
import { spawnSync } from 'node:child_process';

/**
 * Issue references GitLab and GitHub recognise without a `#` or `!` sigil: full issue and work-item URLs, `GL-12`,
 * `[issue:12]`, `[issue:group/project/12]`, external tracker keys and `GH-12`.
 */
export const ISSUE_REFERENCE = /:\/\/\S*\/(issues|work_items|pull)\/\d|\bGL-\d|\[issue:[\w./-]*\d|\b[A-Z][A-Z0-9_]+-\d/;

/**
 * Transcription, for tests, of GitLab's default closing pattern (keyword, optional colon, spaces, then references,
 * the last alternative being an external tracker key `[A-Z][A-Z0-9_]+-\d+`). The page
 * https://docs.gitlab.com/user/project/issues/managing_issues/#default-closing-pattern was not reachable from the
 * session that wrote this: `%{issue_ref}` is widened here to every reference form above, so the test is stricter
 * than GitLab.
 */
export const GITLAB_DEFAULT_CLOSING =
  /\b(?:[Cc]los(?:e[sd]?|ing)|\b[Ff]ix(?:e[sd]|ing)?|\b[Rr]esolv(?:e[sd]?|ing)|\b[Ii]mplement(?:s|ed|ing)?)(:?) +(?:issues? +)?(?:#\d|[\w./-]+#\d|https?:\/\/\S+\/(?:issues|work_items)\/\d|GL-\d|\[issue:[\w./-]*\d|[A-Z][A-Z0-9_]+-\d)/;

/**
 * CI skip directives of GitLab (`[ci skip]`, `[skip ci]`, separators `_`/`-` accepted) and GitHub, any case. GitLab
 * matches with a Ruby `/i` pattern (lib/gitlab/ci/pipeline/chain/skip.rb), which folds case the Unicode way (`ſ`
 * U+017F is `s`, the Kelvin sign U+212A is `k`): the `u` flag gives JavaScript the same folding.
 */
export const SKIP_DIRECTIVE = /\[(?:skip[ _-]?ci|ci[ _-]?skip|no[ _-]?ci|skip[ _-]?actions|actions[ _-]?skip)\]|skip-checks\s*:\s*true/iu;

/** Draft markers of GitLab (title `[Draft]`, `Draft:`, `(Draft)`; commit `draft:`, `fixup!`, `squash!`), any case. */
export const DRAFT_MARKER = /\bdraft\s*[:\])]|\bfixup!|\bsquash!/iu;

/** A line git would read as a trailer (`Token: value`), e.g. `Co-authored-by:`, `Changelog:`, `skip-checks:`. */
export const TRAILER_LINE = /^[ \t]*[A-Za-z0-9-]+[ \t]*:/m;

/**
 * The trailers git reads in a commit message (`git interpret-trailers --parse`, git 2.x), or, without git on the
 * machine, the trailer-shaped lines of its last paragraph (the same rule, as a fixture: trailer.c reads the last
 * paragraph only, a line `Token: value`).
 */
export function parsedTrailers(message: string): string {
  const git = spawnSync('git', ['interpret-trailers', '--parse'], { input: message, encoding: 'utf8' });
  if (git.status === 0) return git.stdout.trim();
  const last = message.trim().split(/\n\s*\n/).pop() ?? '';
  return last.split('\n').filter(line => TRAILER_LINE.test(line)).join('\n');
}

/** Text a forge would act on: quick action at a line start, mention, issue/MR reference, closing keyword. */
export function expectInert(text: string, maxLength: number) {
  expect(text.length).toBeLessThanOrEqual(maxLength);
  // A matcher that folds case the Unicode way or reads compatibility forms (fullwidth letters, ligatures, `ſ`) must
  // find nothing either: every check runs on the text and on its NFKC form.
  for (const form of new Set([text, text.normalize('NFKC')])) expectInertForm(form);
}

function expectInertForm(text: string) {
  for (const line of text.split('\n')) expect(line).not.toMatch(/^\s*\//);
  expect(text).not.toMatch(/(^|[^\w])@[\w.-]/);
  expect(text).not.toMatch(/#\d/);
  expect(text).not.toMatch(/![0-9]/);
  // Epic `&12`, snippet `$12` and milestone `%12` references.
  expect(text).not.toMatch(/[&$%]\d/);
  // CI skip directives (GitLab: commit message and MR title, any capitalisation; GitHub: head commit message).
  expect(text).not.toMatch(SKIP_DIRECTIVE);
  // Draft markers (GitLab: title prefix `[Draft]`, `Draft:`, `(Draft)`; commit prefix `draft:`, `fixup!`).
  expect(text).not.toMatch(DRAFT_MARKER);
  // Every closing keyword form (superset of the GitLab and GitHub lists), whatever follows it (space, colon, URL).
  expect(text).not.toMatch(/\b(clos(e[sd]?|ing)|fix(e[sd]|ing)?|resolv(e[sd]?|ing)|implement(s|ed|ing)?)\b/iu);
  // No bidirectional control (text that reads differently from what it says).
  expect(text).not.toMatch(/[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/);
  // No Jira wiki macro opening (`{html}`, `{noformat}`, `{code}`…).
  expect(text).not.toMatch(/\{[a-z]/i);
  // No issue reference without a sigil either: the closing pattern is configurable by the forge's administrator, so
  // the reference itself must not form (URL, `GL-12`, `[issue:12]`, tracker key `PROJ-123`).
  expect(text).not.toMatch(GITLAB_DEFAULT_CLOSING);
  expect(text).not.toMatch(ISSUE_REFERENCE);
  expect(text).not.toMatch(/\uFEFF/);
  expect(text).not.toMatch(/(^|[^\w])@\//);
}

export const HOSTILE = [
  'Please review',
  '/merge',
  '  /approve',
  '/assign_reviewer @someone',
  'cc @org/admins and @alice',
  'Closes #12, fixes o/r#3, resolves !7',
  'fixes https://git.example.com/o/r/issues/3',
  'Closing https://gitlab.example.com/g/p/-/issues/1',
  'Fixes: https://github.example.com/o/r/issues/2',
  'Resolving #3 and Implemented: !4, fixing o/r#5, CLOSED #6, fix #7',
  'safe \u202Eevil\u202C text \u2066x\u2069',
  'Closes https://gitlab.example.com/grp/iac/-/issues/12 and https://gitlab.example.com/grp/iac/-/work_items/7',
  'Closes GL-12, Implementing GL-12, Closes [issue:12], Closes [issue:grp/iac/12], Resolves PROJ-123, Fixes GH-12',
  'Fixes https://github.example.com/o/r/issues/2 cc @/ent:admins \uFEFF\u200E\u061C',
  '{html}<script>x</script>{html} {code}y{code} [label|https://evil.example.com] [~admin]',
  'Draft: [Draft] (Draft) draft: fixup! squash! [skip ci] [CI SKIP] [no ci] [skip actions] [actions skip] [skip-ci]',
  // Unicode case folding and compatibility forms: long s, Kelvin sign, fullwidth letters and signs, ligatures.
  '[\u017Fkip ci] [s\u212Aip ci] [ci \u017Fkip] [\uFF53\uFF4B\uFF49\uFF50 \uFF43\uFF49] Clo\u017Fes #1 \uFB01xes GL-1',
  '\uFF24raft: \uFB01xup! \u017Fquash! \uFF20alice \uFF03\uFF11 \u017Fkip-checks: true',
  '\uFF0Fmerge',
  'cc @.hidden-user, epic &12, snippet $12, milestone %12',
  '',
  '',
  'Co-authored-by: Someone <someone@example.com>',
  'Changelog: added',
  'skip-checks: true',
  '```',
  '/merge',
  '```',
  'x'.repeat(70_000),
].join('\n');
