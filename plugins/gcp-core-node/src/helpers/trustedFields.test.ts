import { trustedField } from './trustedFields';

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
