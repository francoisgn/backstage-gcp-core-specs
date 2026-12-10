import { isCredentialKey, redactCredentialPairs, redactSchemes } from './credentialPairs';

/** Milliseconds `fn` takes: the best of three runs (a busy machine slows a run, never all three). */
function timed(fn: () => void): number {
  let best = Infinity;
  for (let run = 0; run < 3; run++) {
    const started = performance.now();
    fn();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}

describe('credential pair rules on long input, without the cut of redactText (every rule linear)', () => {
  const N = 500_000;
  it.each([
    ['key runs', 'token'.repeat(N / 5)],
    ['words without a separator', 'a '.repeat(N / 2)],
    ['keys and spaces', 'token '.repeat(N / 6)],
    ['keys and separators', 'token = '.repeat(N / 8)],
    ['quoted keys and open quotes', '"password": "'.repeat(N / 13)],
    ['fullwidth separators', 'a：'.repeat(N / 2)],
    ['separators only', ' = : '.repeat(N / 5)],
    ['credential words', 'password '.repeat(N / 9)],
    ['credential words and open quotes', 'password "'.repeat(N / 10)],
    ['calls with open quotes', 'token x("'.repeat(N / 9)],
    ['backslashes', `password=${'\\'.repeat(N)}`],
    ['escaped quotes', 'password=\\"'.repeat(N / 12)],
    ['element openers', '<a '.repeat(N / 3)],
    ['credential element openers', '<password '.repeat(N / 10)],
    ['named fields', 'name: name: '.repeat(N / 12)],
    ['named credential fields', 'name: password '.repeat(N / 15)],
    ['scheme parameters', 'Bearer a=b, '.repeat(N / 12)],
    ['scheme open quotes', 'Bearer "'.repeat(N / 8)],
    ['flags', '--password '.repeat(N / 11)],
    ['arrows', 'password -> '.repeat(N / 12)],
    ['one long word', 'x'.repeat(N)],
    ['encoded brackets', '%5B'.repeat(N / 3)],
    ['YAML tags', 'password: !'.repeat(N / 11)],
    ['YAML list marks', 'password: - '.repeat(N / 12)],
    ['credential values that hold credential pairs', '{"password": '.repeat(N / 13)],
    ['quoted credential values that hold credential pairs', 'password="token='.repeat(N / 16)],
    ['escaped credential values that hold credential pairs', 'auth=\\"secret=\\"x '.repeat(N / 18)],
    ['keys followed by a comment', 'password: # '.repeat(N / 12)],
    ['keys whose value is a scheme word', 'token = '.repeat(N / 8)],
    ['encoded quotes', 'password=&quot;x '.repeat(N / 17)],
    ['YAML blocks', 'pw:\n  - x\n'.repeat(N / 10)],
    ['JSON named fields', '{"name":"password",'.repeat(N / 19)],
    ['credential element openers glued to values', 'pw=x<secret>'.repeat(N / 12)],
    ['user flags', '-u a:b '.repeat(N / 7)],
    ['brackets left open', 'pw=[{('.repeat(N / 6)],
    ['named fields between escaped quotes', 'xval:pw name: pw \\"'.repeat(N / 19)],
    ['keys followed by a comment, then an element, on one line', `${'pw: # }<auth> '.repeat(N / 15)}token\n`],
    ['bracketed values, value fields and comments, on one line', `${'pw=[]value=pw: # '.repeat(N / 17)}\n  - `],
    ['empty brackets glued to an element, then a key', '{ }<auth> pw={%3D'.repeat(N / 17)],
    ['credential names as values', 'pw=sid pass[]=backup '.repeat(N / 21)],
  ])('%s: 500,000 characters', (_name, text) => {
    expect(timed(() => redactSchemes(redactCredentialPairs(text)))).toBeLessThan(2000);
  });

  it('the same text redacted twice, as two strings: each pass reads its own lines (no cache across texts)', () => {
    const a = 'pw: # '.repeat(100_000);
    const b = 'pw: # '.repeat(100_000);
    expect(timed(() => {
      redactCredentialPairs(a);
      redactCredentialPairs(b);
    })).toBeLessThan(2000);
  });

  it('a line end read in one text is not used for the next one', () => {
    redactCredentialPairs(`password: # ${'c'.repeat(40)}`);
    expect(redactCredentialPairs('password: # c\n  Zq7xW')).not.toContain('Zq7xW');
  });

  // At this size a rule that reads the rest of a run from every character of it (a start of a key not limited to
  // the start of a run) takes seconds; a linear one takes a few milliseconds.
  it.each([
    ['one long word', 'x'.repeat(20_000)],
    ['one long word, then a word', `${'a'.repeat(20_000)}b c`],
    ['long words', `${'a'.repeat(5_000)} `.repeat(4)],
  ])('%s: each run of key characters is read once', (_name, text) => {
    expect(timed(() => redactCredentialPairs(text))).toBeLessThan(250);
  });
});

describe('isCredentialKey', () => {
  it.each(['ＰＡＳＳＷＯＲＤ', 'ｐｉｎ', 'Ｔｏｋｅｎ', 'ＤＢ＿ＰＡＳＳ'])('a key in fullwidth letters (%s) is read as its plain form', key => {
    expect(isCredentialKey(key)).toBe(true);
  });

  it.each(['SE\u03F9RET', 'PASSW\u039FRD', 'T\u039FKEN'])('a key with look-alike capitals (%s) is read as its Latin form', key => {
    expect(isCredentialKey(key)).toBe(true);
  });

  it.each(['pin_1', 'sid_2', 'otp_10'])('a short name followed by a number (%s) counts', key => {
    expect(isCredentialKey(key)).toBe(true);
  });

  it.each(['pin_value', 'otp_key', 'pass_id', 'sid_value', 'pin_code', 'pin_hash', 'otp_codes'])(
    'a short name followed by a suffix word (%s) counts',
    key => {
      expect(isCredentialKey(key)).toBe(true);
    },
  );

  it.each(['пароль', 'contraseña', '密码', 'パスワード', 'κωδικός_password', 'banco_senha'])('a key in another script (%s) is read whole', key => {
    expect(isCredentialKey(key)).toBe(true);
  });

  it.each(['bobsession', 'dbbypass', 'my_session'])('a word glued before a short name counts, even when the end reads as an ordinary word (%s)', key => {
    expect(isCredentialKey(key)).toBe(true);
  });

  it.each(['key', 'code', 'tokenUrl', 'ticketKey', 'projectKey', 'sessionCount', 'compass', 'my_bypass', 'spin', 'keyword', 'secret_name', 'client_id', 'design'])(
    '%s does not count',
    key => {
      expect(isCredentialKey(key)).toBe(false);
    },
  );
});
