import { normalizeEmail, isValidEmail } from './email';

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
});
