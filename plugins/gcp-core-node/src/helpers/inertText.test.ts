import { inertBlock, inertLine } from './inertText';
import { expectInert, HOSTILE } from './inertText.testUtils';

describe('inert user text (forge quick actions, mentions, references)', () => {
  it('a block is fenced, neutralised and capped', () => {
    const out = inertBlock(HOSTILE, 4000);
    expectInert(out, 4000);
    expect(out).toMatch(/^`{3,}text\n/);
    expect(out).toContain('Please review');
    expect(out).toContain('(truncated)');
    // the user's own fence cannot close ours
    const fence = out.split('\n')[0].replace('text', '');
    expect(out.split('\n').filter(l => l.startsWith(fence))).toHaveLength(2);
  });

  it('a line is one line, neutralised and capped', () => {
    const out = inertLine('/merge @org/admins\ncloses #1', 120);
    expect(out).not.toContain('\n');
    expectInert(out, 120);
  });

  it('plain text stays readable', () => {
    expect(inertLine('Allow bigquery', 250)).toBe('Allow bigquery');
    expect(inertBlock('Adds bigquery to the allowlist', 100)).toBe('```text\nAdds bigquery to the allowlist\n```');
  });
});

describe('closing keywords, bidi controls and Jira markup', () => {
  it.each([
    'Closing https://gitlab.example.com/g/p/-/issues/1',
    'Fixes: https://github.com/o/r/issues/2',
    'Resolving #3',
    'Implemented: #4',
    'fixing o/r#5',
    'CLOSED #6',
    'Close\t#7',
    'Resolved:\n#8',
  ])('%s cannot close an issue', text => {
    expectInert(inertLine(text, 200), 200);
    expectInert(inertBlock(text, 400), 400);
  });

  it('ordinary words that only start like a keyword stay untouched', () => {
    expect(inertLine('fixture closet resolver implementation', 200)).toBe('fixture closet resolver implementation');
  });

  it('bidirectional controls are dropped', () => {
    expect(inertLine('a‮b⁦c⁩d‏e', 50)).toBe('abcde');
  });
});
