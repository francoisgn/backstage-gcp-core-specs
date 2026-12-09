import { isValidEmail, normalizeEmail } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { keepable, referencePrefixes, trustedField, writtenValue } from './trustedFields';

describe('trusted plugin fields: checked, or refused', () => {
  it.each([
    ['plugin', 'gcp-api-allowlist'],
    ['plugin', 'gcp-spend-protection'],
    ['action', 'api.toggle'],
    ['action', 'threshold_request.create'],
    ['projectId', 'demo-project-001'],
    ['projectId', 'abcdef'],
    ['actorEmail', 'dev@example.com'],
    ['actorEmail', 'jane.doe+ops2@sub.example.com'],
    ['actorEmail', "o'brien@example.com"],
    ['actorEmail', 'dev@example.xn--zckzah'],
    ['actorEmail', 'a_b%c@example.com'],
    ['plugin', 'a'.repeat(64)],
    ['action', 'a'.repeat(100)],
    ['date', '2026-12-06'],
    ['date', '2026-12-06T10:15:00Z'],
    ['date', '2026-12-06T10:15:00.123+01:00'],
  ] as const)('%s %s is kept verbatim', (kind, value) => {
    expect(trustedField(kind, value)).toBe(value);
  });

  it.each([
    // forge markup, mentions, references
    ['plugin', '@org/admins'],
    ['plugin', 'Gcp'],
    ['plugin', 'a--'],
    ['action', '/merge'],
    ['action', 'www.evil.example'],
    ['action', 'api.'],
    ['projectId', 'Closes #9'],
    ['projectId', 'Demo-project'],
    ['projectId', 'abcde'],
    ['projectId', 'a'.repeat(31)],
    ['projectId', 'demo-project-'],
    ['projectId', '1demo-project'],
    ['actorEmail', '@alice'],
    ['actorEmail', 'Dev@example.com'],
    ['actorEmail', 'a-@example.com'],
    ['actorEmail', 'a.@example.com'],
    ['actorEmail', 'a@.example.com'],
    ['actorEmail', 'a@example'],
    ['actorEmail', 'a@b.c'],
    ['actorEmail', 'a b@example.com'],
    ['actorEmail', 'a#1@example.com'],
    ['actorEmail', '.a@example.com'],
    ['actorEmail', '-a@example.com'],
    ['actorEmail', 'a@example.c0m'],
    ['actorEmail', ' dev@example.com'],
    ['actorEmail', 'user:dev@example.com'],
    ['actorEmail', `a@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.${'e'.repeat(57)}.com`],
    ['plugin', 'gcp_api'],
    ['plugin', 'a'.repeat(65)],
    ['action', 'a'.repeat(101)],
    // Markdown rendered outside the fence: links, images, autolinks, HTML
    ['actorEmail', '[x](//evil.example)'],
    ['projectId', '![x](//evil.example/p.png)'],
    ['action', 'www.evil.example'],
    ['plugin', '<a href=//evil.example>x</a>'],
    ['date', '2026-12-6'],
    ['date', '2026-12-06 #3'],
    ['date', 'yesterday'],
  ] as const)('%s %j is refused', (kind, value) => {
    expect(() => trustedField(kind, value)).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
  });

  it('a signed-in user is never refused: every normalised address the suite accepts is a trusted actor', () => {
    for (const raw of ['Jane.Doe+ops2@Sub.Example.com', "o'brien@example.com", 'dev@example.xn--zckzah', '_x@example.com', ' user:a%b@example.com']) {
      expect(isValidEmail(raw)).toBe(true);
      expect(trustedField('actorEmail', normalizeEmail(raw))).toBe(normalizeEmail(raw));
    }
    for (const raw of ['a-@example.com', "a'@example.com", 'a@example.c0m']) {
      expect(isValidEmail(raw)).toBe(false);
      expect(() => trustedField('actorEmail', raw)).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
    }
  });

  it('the error never echoes the refused value', () => {
    let message = '';
    try {
      trustedField('actorEmail', 'secret-token@@');
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('actorEmail');
    expect(message).not.toContain('secret-token');
  });

  it('refuses a value that is not a string', () => {
    expect(() => trustedField('projectId', undefined as unknown as string)).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
  });
});

const ZW = '\u200B';

describe('a trusted value, by default: only what a forge reads without configuration is broken', () => {
  // Google project ids (`name-123456`, `words-words-123456`), and e-mails with digits, stay byte for byte: copy and search work.
  it.each(['demo-project-001', 'my-project-123456', 'fluent-horizon-123456', 'name-123456', 'project-123456', 'abcd-12', 'abc123def', 'a1-b2-33', 'proj-12-34', 'x-1-y-2', 'abcdef', 'dev2@example.com', 'ops-12@example.com', 'ops@xn--12-abc.example.com', 'my-1a-12',
    // `gh-`/`gl-` inside a longer word is not GitHub's or GitLab's word: no break.
    'high-123456', 'raleigh-123456', 'webgl-123456', 'sleigh-12-x', 'hugh-1@example.com', '1gh-1@example.com', 'agh-12@example.com'])(
    '%s is kept and written as it is',
    value => {
      expect(keepable([value])).toEqual([value]);
      expect(writtenValue(value)).toBe(value);
    },
  );

  it.each([
    // GitHub's `GH-<number>` and GitLab's `GL-<number>` words, wherever they stand as a word (not after a letter or digit).
    ['gh-123456', `gh-${ZW}123456`],
    ['gl-123456', `gl-${ZW}123456`],
    ['my-gh-123', `my-gh-${ZW}123`],
    ['gh-123-x', `gh-${ZW}123-x`],
    ['demo-gl-1a', `demo-gl-${ZW}1a`],
    ['_gh-1@example.com', `_gh-${ZW}1@example.com`],
    ['gh-1_x@example.com', `gh-${ZW}1_x@example.com`],
    ['a.gh-12@example.com', `a.gh-${ZW}12@example.com`],
    // Sigils (issue `#`, merge request `!`, epic `&`, snippet `$`, milestone `%`), as in user text.
    ['a%12@example.com', `a%${ZW}12@example.com`],
    ['ops%team@example.com', `ops%${ZW}team@example.com`],
  ])('%s is not kept, and is written %j', (value, written) => {
    expect(keepable([value])).toEqual([]);
    expect(writtenValue(value)).toBe(written);
  });

  it('every valid project id over a small alphabet: broken exactly where a forge reads a reference, nothing else changed', () => {
    const alphabet = ['a', 'g', 'h', 'l', '1', '-'];
    const ids: string[] = [];
    const walk = (prefix: string) => {
      if (prefix.length >= 6 && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(prefix)) ids.push(trustedField('projectId', prefix));
      if (prefix.length < 8) for (const c of alphabet) walk(prefix + c);
    };
    for (const c of ['a', 'g', 'h']) walk(c);
    expect(ids.length).toBeGreaterThan(50_000);
    const FORGE_READS = /(?<![a-z0-9])g[hl]-\d/i;
    const wrong = ids.filter(id => {
      const w = writtenValue(id);
      return w.replace(/\u200B/g, '') !== id || FORGE_READS.test(w) || (w === id) === FORGE_READS.test(id) || (keepable([id]).length === 1) !== (w === id);
    });
    expect(wrong).toEqual([]);
  });
});

describe('a trusted value with operator reference prefixes (gcpCore.referencePrefixes)', () => {
  it.each([
    [['PROJ'], 'my-proj-12', `my-proj-${ZW}12`],
    [['PROJ'], 'proj12abc', `proj${ZW}12abc`],
    [['proj', 'OPS'], 'ops-12@example.com', `ops-${ZW}12@example.com`],
    [['PROJ'], 'demo-project-001', 'demo-project-001'],
    [['TICKET-'], 'x-ticket-9z', `x-ticket-${ZW}9z`],
    [['*'], 'demo-project-001', `demo-project-${ZW}001`],
    [['*'], 'name-123456', `name-${ZW}123456`],
    [['*'], 'project-123456', `project-${ZW}123456`],
    [['PROJECT'], 'project-123456', `project-${ZW}123456`],
    [['PROJ'], 'name-123456', 'name-123456'],
    // A configured prefix is a word too: not after a letter or digit.
    [['PROJ'], 'myproj-12', 'myproj-12'],
    [['PROJ'], 'a1proj12', 'a1proj12'],
    [['PROJ'], 'a_proj-12@example.com', `a_proj-${ZW}12@example.com`],
    [['TICKET-'], 'xticket-9z', 'xticket-9z'],
    [['*'], 'ops-12@example.com', `ops-${ZW}12@example.com`],
    [['*'], 'ops@xn--12-abc.example.com', `ops@xn--${ZW}12-abc.example.com`],
    [['*'], 'my-1a-12', `my-${ZW}1a-${ZW}12`],
    [['*'], 'abc123def', 'abc123def'],
    [['*'], 'gh-12', `gh-${ZW}12`],
    [['PROJ', '*'], 'a%12@example.com', `a%${ZW}12@example.com`],
  ] as const)('%j: %s is written %j', (prefixes, value, written) => {
    expect(writtenValue(value, prefixes)).toBe(written);
    expect(keepable([value], prefixes)).toEqual(written === value ? [value] : []);
  });

  it('accepts tracker keys and autolink prefixes, and `*`', () => {
    expect(referencePrefixes(['PROJ', 'ops', 'TICKET-', 'A_B', '*'])).toEqual(['PROJ', 'ops', 'TICKET-', 'A_B', '*']);
    expect(referencePrefixes(undefined)).toEqual([]);
  });

  it.each([[['']], [['a b']], [['x'.repeat(33)]], [['pro#j']], [['-x']], [['1abc']]])('refuses %j (CONFIG_INVALID)', prefixes => {
    expect(() => referencePrefixes(prefixes)).toThrow(expect.objectContaining({ code: 'CONFIG_INVALID' }));
  });
});
