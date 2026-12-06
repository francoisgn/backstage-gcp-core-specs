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


describe('trusted values inside user text (finding: plugin fields were altered)', () => {
  const keep = ['demo-project-001', 'dev2@example.com'];

  it('a kept value is inserted as it is, the text around it stays inert', () => {
    const text = 'Budget exception request for demo-project-001: 500 by dev2@example.com';
    expect(inertLine(text, 250, keep)).toBe(text);
    expect(inertText(text, 250, keep)).toBe(text);
    expect(inertBlock(text, 400, keep)).toBe(`\`\`\`text\n${text}\n\`\`\``);
  });

  it('without the keep list the same value is broken (reference defence kept for user text)', () => {
    expect(inertLine('demo-project-001', 50)).not.toBe('demo-project-001');
  });

  it('ISO dates and timestamps are left as they are', () => {
    for (const d of ['2026-12-06', '2026-12-06T10:15:00Z', '2026-12-06T10:15:00.123+01:00']) {
      expect(inertLine(`Expires on ${d}.`, 100)).toBe(`Expires on ${d}.`);
    }
  });

  it.each([
    'Closes GL-2026-12-06',
    'Closes [issue:2026-12-06]',
    'Closes #2026-12-06',
    'Fixes PROJ-demo-project-001',
    'Closes demo-project-001#12',
    'cc @dev2@example.com',
    'Closes /demo-project-001',
    'x{demo-project-001}',
  ])('a kept value never completes a reference, mention or macro: %s', text => {
    for (const out of [inertLine(text, 200, keep), inertText(text, 200, keep), inertBlock(text, 300, keep)]) {
      expectInert(out, 300);
      expect(out).not.toMatch(/#\d|GL-\d|\[issue:\d|\{d/);
    }
  });

  it('hostile text stays inert with a keep list', () => {
    const out = inertBlock(`${HOSTILE}\ndemo-project-001`, 4000, keep);
    expectInert(out, 4000);
    expect(out).toContain('Please review');
    expectInert(inertText(HOSTILE, 4000, keep), 4000);
  });
});
