import { isCanonicalEmail, isValidEmail, normalizeEmail } from './email';

describe('normalizeEmail', () => {
  it('trims and lowercases (the identity key of the suite)', () => {
    expect(normalizeEmail('  Jane.Doe@Example.COM ')).toBe('jane.doe@example.com');
  });
  it('strips a user: or group: member prefix of IAM principals', () => {
    expect(normalizeEmail('user:Jane@example.com')).toBe('jane@example.com');
    expect(normalizeEmail('group:Team@example.com')).toBe('team@example.com');
  });
  it('validates a simple address shape', () => {
    expect(isValidEmail('a@example.com')).toBe(true);
    expect(isValidEmail('not-an-email')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
  });

  // One definition for the whole suite: the identity resolver, the directory, notifications and the trusted fields
  // of tickets and change requests (gcp-core-node helpers/trustedFields) all use it, so an address one accepts is
  // never refused by another.
  it.each([
    'jane.doe+ops2@sub.example.com',
    "o'brien@example.com",
    'a_b%c@example.com',
    '_x@example.com',
    'Jane.Doe@Example.COM',
    '  user:jane@example.com ',
    'dev@example.xn--zckzah',
    'dev@xn--bcher-kva.example',
    `${'a'.repeat(64)}@example.com`,
    `a@${'b'.repeat(63)}.com`,
    `a@example.xn--${'c'.repeat(59)}`,
  ])('accepts %j', value => {
    expect(isValidEmail(value)).toBe(true);
  });

  it.each([
    '.a@example.com',
    '-a@example.com',
    "'a@example.com",
    'a-@example.com',
    "a'@example.com",
    'a.@example.com',
    'a b@example.com',
    'a#1@example.com',
    'a!b@example.com',
    'a/b@example.com',
    '[x](//evil.example)@example.com',
    'a@.example.com',
    'a@example',
    'a@b.c',
    'a@example.c0m',
    'a@example.123',
    'a@-sub.example.com',
    'a@sub-.example.com',
    'a@example.xn--',
    // #40 item 10: a DNS label is at most 63 characters (RFC 1035 §2.3.4), first and last included.
    `a@${'b'.repeat(64)}.com`,
    `${'a'.repeat(65)}@example.com`,
    `a@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.${'e'.repeat(57)}.com`,
    '"a b"@example.com',
    'a@[192.0.2.1]',
    42 as unknown as string,
  ])('refuses %j', value => {
    expect(isValidEmail(value)).toBe(false);
  });
});

// #42: `isValidEmail` checks the value once normalised (a format check on what a user typed); `isCanonicalEmail` says
// the value can be used as it is (already the identity key: no blank, no IAM prefix, no capital).
describe('isValidEmail and isCanonicalEmail', () => {
  it('isValidEmail is "valid once normalised": un-normalised input passes, the caller normalises before use', () => {
    expect(isValidEmail(' A@Example.com\n')).toBe(true);
    expect(isValidEmail('user:a@example.com')).toBe(true);
  });

  it.each(['a@example.com', "o'brien@example.com", 'jane.doe+ops2@sub.example.com'])('isCanonicalEmail accepts %j', value => {
    expect(isCanonicalEmail(value)).toBe(true);
  });

  it.each([' a@example.com', 'a@example.com\n', 'A@example.com', 'a@Example.com', 'user:a@example.com', 'a-@example.com', '', 42 as unknown as string])(
    'isCanonicalEmail refuses %j',
    value => {
      expect(isCanonicalEmail(value)).toBe(false);
    },
  );
});
