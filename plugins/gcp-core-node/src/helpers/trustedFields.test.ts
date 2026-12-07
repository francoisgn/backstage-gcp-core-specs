import { isValidEmail, normalizeEmail } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { keepable, trustedField, writtenValue } from './trustedFields';

describe('trusted plugin fields: inserted as they are, or refused', () => {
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

describe('a trusted value never carries a reference-like part into forge text', () => {
  // What a forge or tracker may read as a reference, any case: a word that starts with a letter, `-`, digits.
  const REFERENCE = /\b[A-Za-z][A-Za-z0-9_]*-\d+\b/;
  const REFERENCE_LIKE_IDS = ['gh-123', 'gl-123456', 'ab2-123', 'my-gh-123', 'gh-123-x', 'demo-project-001', 'a1-b2-33', 'proj-12-34', 'x-1-y-2'];
  const PLAIN_IDS = ['demo-project-x1', 'abcdef', 'demo-project', 'abc123def', 'a-1b2c3'];

  it.each(REFERENCE_LIKE_IDS)('%s is not kept, and is written broken', id => {
    expect(trustedField('projectId', id)).toBe(id);
    expect(keepable([id])).toEqual([]);
    expect(writtenValue(id)).not.toMatch(REFERENCE);
    expect(writtenValue(id).replace(/\u200B/g, '')).toBe(id);
  });

  it.each(PLAIN_IDS)('%s is kept and written as it is', id => {
    expect(keepable([id])).toEqual([id]);
    expect(writtenValue(id)).toBe(id);
  });

  it('an actor e-mail with a reference-like local part is treated the same way', () => {
    expect(keepable(['ops-12@example.com', 'dev2@example.com'])).toEqual(['dev2@example.com']);
    expect(writtenValue('ops-12@example.com')).not.toMatch(REFERENCE);
  });

  it('every valid project id over a small alphabet: kept exactly when it holds no reference, written without one', () => {
    const alphabet = ['a', 'b', '1', '2', '-'];
    const ids: string[] = [];
    const walk = (prefix: string) => {
      if (prefix.length >= 6 && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(prefix)) ids.push(trustedField('projectId', prefix));
      if (prefix.length < 8) for (const c of alphabet) walk(prefix + c);
    };
    for (const c of ['a', 'b']) walk(c);
    expect(ids.length).toBeGreaterThan(10_000);
    const wrong = ids.filter(id => (keepable([id]).length === 1) === REFERENCE.test(id) || REFERENCE.test(writtenValue(id)));
    expect(wrong).toEqual([]);
  });
});
