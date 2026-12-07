import { inertBlock, inertLine, inertText } from './inertText';
import { expectInert, GITLAB_DEFAULT_CLOSING, HOSTILE, ISSUE_REFERENCE, SKIP_DIRECTIVE, TRAILER_LINE } from './inertText.testUtils';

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
    expect(inertLine('a\u2028/merge\u2029b', 50)).not.toContain('\n');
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

  it('only a whole token is kept: a longer token that starts with a trusted value is user text', () => {
    expect(inertLine('see demo-project-0012', 100, keep)).toBe(inertLine('see demo-project-0012', 100));
    expect(inertLine('see xdemo-project-001', 100, keep)).toBe(inertLine('see xdemo-project-001', 100));
  });

  it('a kept value is matched literally: its dots match no other character', () => {
    const out = inertLine('cc j#12@example.com', 100, ['j.12@example.com']);
    expect(out).not.toBe('cc j#12@example.com');
    expectInert(out, 100);
    expect(inertLine('cc j.12@example.com', 100, ['j.12@example.com'])).toBe('cc j.12@example.com');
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

describe('pipeline skips, draft markers, trailers and other references', () => {
  it.each([
    '[skip ci] tidy',
    '[ci skip] tidy',
    '[SKIP CI] tidy',
    '[ci-skip] tidy',
    '[skip_ci] tidy',
    '[no ci] tidy',
    '[skip actions] tidy',
    '[actions skip] tidy',
    'tidy\n\n\nskip-checks: true',
    'tidy\n\n\nskip-checks:true',
    // Unicode forms a case-folding matcher reads as the directive (GitLab: Ruby `/i`).
    '[\u017Fkip ci] tidy',
    '[s\u212Aip ci] tidy',
    '[ci \u017Fkip] tidy',
    '[\u017F\u212Aip ci] tidy',
    '[\uFF53kip ci] tidy',
    '[skip\u3000ci] tidy',
    '[\u017Fkip actions] tidy',
    'tidy\n\n\n\u017Fkip-checks: true',
    'tidy\n\n\ns\u212Aip-checks: true',
  ])('%j cannot skip a pipeline', text => {
    expect(text.normalize('NFKC')).toMatch(SKIP_DIRECTIVE);
    for (const out of [inertLine(text, 200), inertText(text, 200), inertBlock(text, 300)]) {
      expect(out).not.toMatch(SKIP_DIRECTIVE);
      expect(out.normalize('NFKC')).not.toMatch(SKIP_DIRECTIVE);
    }
  });

  it.each([
    '[Draft] x',
    'Draft: x',
    '(Draft) x',
    'draft: x',
    '  [draft] x',
    'fixup! x',
    'Fixup! x',
    'squash! x',
    '\uFF24raft: x',
    '\uFB01xup! x',
    '\u017Fquash! x',
  ])('%j cannot mark a draft', text => {
    for (const out of [inertLine(text, 200), inertText(text, 200)]) {
      for (const form of [out, out.normalize('NFKC')]) expect(form).not.toMatch(/^\s*(?:\[draft\]|\(draft\)|draft:|fixup!|squash!)/iu);
      expectInert(out, 200);
    }
  });

  it.each([
    ['Clo\u017Fes #1', 'long s'],
    ['\uFB01xes GL-1', 'ligature'],
    ['\uFF23loses PROJ-1', 'fullwidth letter'],
    ['\uFF20alice', 'fullwidth commercial at'],
    ['\uFF03\uFF11', 'fullwidth number sign and digit'],
    ['\uFF0Fmerge', 'fullwidth solidus at a line start'],
  ])('%j (%s) is inert for a matcher that folds case or reads compatibility forms', text => {
    for (const out of [inertLine(text, 200), inertText(text, 200), inertBlock(text, 300)]) {
      expect(out).not.toContain(text);
      expectInert(out, 300);
    }
  });

  // git reads trailers only after the first paragraph of a commit message (trailer.c, find_trailer_block_start: "The
  // first paragraph is the title and cannot be trailers"; Documentation/git-interpret-trailers.adoc), so the rule runs
  // where text can become a commit message body, and nowhere else.
  it('a commit message: no body line reads as a git trailer, the subject stays as it is', () => {
    const text = 'feat: allow x\nsecond: subject line\n\nCo-authored-by: Someone <someone@example.com>\nChangelog: added\n  Signed-off-by : x';
    const out = inertText(text, 300, [], { trailers: 'body' });
    expect(out.split('\n\n')[0]).toBe('feat: allow x\nsecond: subject line');
    expect(out.split('\n\n')[1]).not.toMatch(TRAILER_LINE);
    // A message that is only a title has no trailer.
    expect(inertText('feat: allow x\nsecond: line', 100, [], { trailers: 'body' })).toBe('feat: allow x\nsecond: line');
    // A message that starts with a blank line has an empty title: every line after it counts.
    expect(inertText('\nChangelog: added', 100, [], { trailers: 'body' })).not.toMatch(TRAILER_LINE);
    expect(inertText(' \t\nChangelog: added', 100, [], { trailers: 'body' })).not.toMatch(TRAILER_LINE);
  });

  it('a description that can become a commit body: no line reads as a git trailer', () => {
    const out = inertBlock('feat: x\n\nChangelog: added', 300, [], { trailers: 'all' });
    expect(out).not.toMatch(TRAILER_LINE);
  });

  it('tickets and titles: git reads no trailer there, so `key: value` lines and a typed title stay as they are', () => {
    expect(inertText('Details:\nservice: bigquery\nenabled: true', 100)).toBe('Details:\nservice: bigquery\nenabled: true');
    expect(inertBlock('reason: audit', 100)).toBe('```text\nreason: audit\n```');
    expect(inertLine('feat: allow bigquery', 100)).toBe('feat: allow bigquery');
    expect(inertLine('2026-12-06T10:15:00Z: started', 100)).toBe('2026-12-06T10:15:00Z: started');
  });

  it('the skip-checks word is broken everywhere, trailer or not', () => {
    for (const out of [inertLine('skip-checks: true', 100), inertText('x\n\nskip-checks: true', 100), inertBlock('skip-checks: true', 100)]) {
      expect(out).not.toMatch(SKIP_DIRECTIVE);
    }
  });

  it.each(['@.hidden-user', 'epic &12', 'snippet $12', 'milestone %12'])('%j forms no reference', text => {
    const out = inertLine(text, 100);
    expect(out).not.toBe(text);
    expectInert(out, 100);
  });

  it('a Jira link keeps neither its opening bracket nor its pipe', () => {
    expect(inertLine('[a|b]', 50)).toBe('[\u200Ba\u200B|b]');
    expect(inertLine('a|b', 50)).toBe('a\u200B|b');
  });

  it('a URL in user text is not a link', () => {
    expect(inertLine('see https://evil.example.com/x', 100)).not.toContain('://');
  });

  it('C1 controls are dropped and line separators end a line', () => {
    expect(inertLine('a\u0085b\u009Bc', 50)).toBe('abc');
    expect(inertLine('a\u2028/merge\u2029b', 50)).not.toMatch(/[\u2028\u2029]/);
    expect(inertText('a\u2028/merge', 50).split('\n')).toHaveLength(2);
    expectInert(inertText('a\u2028/merge', 50), 50);
  });
});
