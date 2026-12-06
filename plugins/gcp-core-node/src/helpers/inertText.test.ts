import { inertBlock, inertLine, inertText } from './inertText';
import { expectInert, GITLAB_DEFAULT_CLOSING, HOSTILE, ISSUE_REFERENCE } from './inertText.testUtils';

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
    'Fixes: https://github.example.com/o/r/issues/2',
    'Resolving #3',
    'Implemented: #4',
    'fixing o/r#5',
    'CLOSED #6',
    'Close\t#7',
    'Resolved:\n#8',
  ])('%s cannot close an issue', text => {
    expect(inertLine(text, 200)).not.toBe(text);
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

describe('references without a sigil (the closing pattern is configurable, so the reference must not form)', () => {
  const forms = [
    'Closes https://gitlab.example.com/grp/iac/-/issues/12',
    'Fixes: https://gitlab.example.com/grp/iac/-/issues/12 and https://gitlab.example.com/grp/iac/-/work_items/7',
    'Closes GL-12',
    'Implementing GL-12',
    'Closes [issue:12]',
    'Closes [issue:grp/iac/12]',
    'Resolves PROJ-123',
    'Fixes GH-12',
    'Fixes https://github.example.com/o/r/issues/2',
    'Closing issues #1, #2 and #3',
  ];
  it.each(forms)('%s', text => {
    // The transcribed default pattern does match the raw form: the check below is meaningful.
    expect(text).toMatch(GITLAB_DEFAULT_CLOSING);
    for (const out of [inertLine(text, 300), inertText(text, 300), inertBlock(text, 400)]) {
      expect(out).not.toMatch(GITLAB_DEFAULT_CLOSING);
      expect(out).not.toMatch(ISSUE_REFERENCE);
    }
  });

  it('drops invisible marks and breaks enterprise-team mentions', () => {
    expect(inertLine('a\uFEFFb\u200Ec\u061Cd', 50)).toBe('abcd');
    expectInert(inertLine('cc @/ent:admins', 50), 50);
  });
});

