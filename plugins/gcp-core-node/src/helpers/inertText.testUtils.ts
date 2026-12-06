// Shared by the provider tests: hostile user text and the check that a forge would not act on it.
/** Text a forge would act on: quick action at a line start, mention, issue/MR reference, closing keyword. */
export function expectInert(text: string, maxLength: number) {
  expect(text.length).toBeLessThanOrEqual(maxLength);
  for (const line of text.split('\n')) expect(line).not.toMatch(/^\s*\//);
  expect(text).not.toMatch(/(^|[^\w])@[\w-]/);
  expect(text).not.toMatch(/#\d/);
  expect(text).not.toMatch(/![0-9]/);
  expect(text).not.toMatch(/\b(close[sd]?|fix(e[sd])?|resolve[sd]?|implement(s|ed|ing)?)\s/i);
}

export const HOSTILE = [
  'Please review',
  '/merge',
  '  /approve',
  '/assign_reviewer @someone',
  'cc @org/admins and @alice',
  'Closes #12, fixes o/r#3, resolves !7',
  'fixes https://git.example.com/o/r/issues/3',
  '```',
  '/merge',
  '```',
  'x'.repeat(70_000),
].join('\n');
