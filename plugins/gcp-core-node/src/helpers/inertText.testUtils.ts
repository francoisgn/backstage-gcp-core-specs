// Shared by the provider tests: hostile user text and the check that a forge would not act on it.
/** Text a forge would act on: quick action at a line start, mention, issue/MR reference, closing keyword. */
export function expectInert(text: string, maxLength: number) {
  expect(text.length).toBeLessThanOrEqual(maxLength);
  for (const line of text.split('\n')) expect(line).not.toMatch(/^\s*\//);
  expect(text).not.toMatch(/(^|[^\w])@[\w-]/);
  expect(text).not.toMatch(/#\d/);
  expect(text).not.toMatch(/![0-9]/);
  // Every closing keyword form (superset of the GitLab and GitHub lists), whatever follows it (space, colon, URL).
  expect(text).not.toMatch(/\b(clos(e[sd]?|ing)|fix(e[sd]|ing)?|resolv(e[sd]?|ing)|implement(s|ed|ing)?)\b/i);
  // No bidirectional control (text that reads differently from what it says).
  expect(text).not.toMatch(/[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/);
  // No Jira wiki macro opening (`{html}`, `{noformat}`, `{code}`…).
  expect(text).not.toMatch(/\{[a-z]/i);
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
  'Fixes: https://github.com/o/r/issues/2',
  'Resolving #3 and Implemented: !4, fixing o/r#5, CLOSED #6, fix #7',
  'safe \u202Eevil\u202C text \u2066x\u2069',
  '{html}<script>x</script>{html} {code}y{code} [label|https://evil.example.com] [~admin]',
  '```',
  '/merge',
  '```',
  'x'.repeat(70_000),
].join('\n');
