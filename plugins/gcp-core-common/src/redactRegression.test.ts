import { redactText } from './index';
import { redactText as redactAtB65 } from './redactAtb65d244.testUtils';
import { redactText as redactAtF2e } from './redactAtf2e5d2c.testUtils';

/**
 * Old versus new: no value that redactText hid at an earlier commit of this branch (f2e5d2c, b65d244) is shown now.
 * The texts are generated: credential values that hold another pair (nested JSON with or without a space after the
 * separator, Python and Go prints, YAML), flags whose value is an authentication scheme word, and random sequences of
 * keys, separators and value shapes (seeded, so a failure is reproducible).
 */
const S = 'Zq7xW';
const shown = (redact: (t: string) => string, text: string) => redact(text).includes(S);
const hiddenBefore = (text: string) => !shown(redactAtF2e, text) || !shown(redactAtB65, text);
const regressions = (texts: string[]) => texts.filter(t => shown(redactText, t) && hiddenBefore(t));

const OUTER = ['auth', 'credentials', 'credential', 'session', 'secrets', 'secret', 'cookies', 'cookie', 'token', 'tokens',
  'basic', 'oauth', 'password', 'creds', 'apiKey', 'authorization', 'sig', 'signature', 'user', 'config'];
const INNER = ['password', 'token', 'secret', 'api_key', 'client_secret', 'sid', 'pin', 'value', 'data', 'id', 'name', 'user'];
const NESTED: Array<(a: string, i: string) => string> = [
  (a, i) => `{"${a}": {"${i}": "${S}"}}`,
  (a, i) => `{"${a}":{"${i}": "${S}"}}`,
  (a, i) => `{"${a}":{"${i}":"${S}"}}`,
  (a, i) => `{'${a}': {'${i}': '${S}'}}`,
  (a, i) => `${a}: {${i}: ${S}}`,
  (a, i) => `${a}: { ${i}: "${S}" }`,
  (a, i) => `${a}={${i}=${S}}`,
  (a, i) => `${a}: map[${i}:${S}]`,
  (a, i) => `${a}=[${i}: "${S}"]`,
  (a, i) => `"${a}": [{"${i}": "${S}"}]`,
  (a, i) => `${a}: ${i}=${S}`,
  (a, i) => `${a}: ${i}: ${S}`,
  (a, i) => `${a}: user=bob ${i}=${S}`,
  (a, i) => `"${a}": {\n  "${i}": "${S}"\n}`,
  (a, i) => `${a}:\n  ${i}: ${S}`,
  (a, i) => `${a}={"${i}": "${S}"}`,
  (a, i) => `${a}: {"user": "bob", "${i}": "${S}"}`,
  (a, i) => `${a}(${i}="${S}")`,
  (a, i) => `${a}: <${i}>${S}</${i}>`,
  (a, i) => `${a}=\n${i}: ${S}`,
  (a, i) => `${a}:\n${i}=${S} next`,
  (a, i) => `${a}="${i}=${S} next"`,
  (a, i) => `${a}: {"${i}": {"${i}": "${S}"}}`,
];
const FLAGS = ['--api_key', '--pass', '--secret', '--token', '--password', '-password', '--auth', '--session'];
const SCHEMES = ['Bearer', 'Basic', 'Token', 'Digest', 'NTLM', 'Negotiate', 'OAuth', 'bearer'];
const FLAGGED: Array<(f: string, s: string) => string> = [
  (f, s) => `${f} ${s} ${S}`,
  (f, s) => `${f} ${s} ${S} next`,
  (f, s) => `run ${f}  ${s} ${S}`,
  (f, s) => `${f}\t${s}\t${S}`,
  (f, s) => `${f} "${s}" ${S}`,
];

/** Random texts: up to three `<prefix><key><separator>` pieces with short values between them, then the secret. */
function randomTexts(count: number): string[] {
  // mulberry32, seeded: the same texts on every run.
  let seed = 41;
  const rnd = (k: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * k);
  };
  const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
  const keys = ['password', 'token', 'secret', 'api_key', 'auth', 'session', 'pin', 'sid', 'user', 'name', 'id', 'Bearer',
    'Basic', 'cookie', 'authorization', 'x', 'data', 'credentials', 'pass', 'key', 'value'];
  const seps = ['=', ': ', ':', ' = ', '=>', ' ', ', ', '":"', '": "', "': '", '\\":\\"', '=\n', '(', ' is ', '|'];
  const pre = ['', '{', '{"', '"', '[', '(', "'", '{ ', '- ', '&', '?', ' ', '\n', '<', '--', 'x.', '$', '["', "['", ', "',
    '; ', '\t', '{\\"'];
  const mid = ['', ' ', '"', "'", '{', '{"', '[', '["', '(', 'b"', '\\"', '{ "', '[ ', 'Bearer ', 'Basic ', '!x ', '- ', '<',
    '`', '“'];
  const post = ['', '"', "'", '}', '"}', ']', '")', ' ', '\n', ',', '"; ', '&x=1', '\\"}', '" }', ' }', '>', '`', '”',
    ' x', '","'];
  const texts: string[] = [];
  for (let n = 0; n < count; n++) {
    const pieces = 1 + rnd(3);
    let t = '';
    for (let j = 0; j < pieces; j++) {
      t += pick(pre) + pick(keys) + pick(seps);
      if (j < pieces - 1) t += pick(mid) + pick(['a', 'bob', 'x1', '', '1']) + pick(post);
    }
    texts.push(t + pick(mid) + S + pick(post));
  }
  return texts;
}

describe('redactText against its earlier versions (old versus new)', () => {
  it('a credential value that holds another pair does not hide the inner pair from the scan', () => {
    const texts = NESTED.flatMap(shape => OUTER.flatMap(a => INNER.map(i => shape(a, i))));
    expect(texts.length).toBeGreaterThan(5_000);
    expect(regressions(texts).slice(0, 10)).toEqual([]);
  });

  it('a flag whose value is an authentication scheme word takes the credential after it', () => {
    const texts = FLAGGED.flatMap(shape => FLAGS.flatMap(f => SCHEMES.map(s => shape(f, s))));
    expect(regressions(texts).slice(0, 10)).toEqual([]);
  });

  it('random sequences of keys, separators and values', () => {
    const texts = randomTexts(60_000);
    expect(regressions(texts).slice(0, 10)).toEqual([]);
  });

  it.each([
    [`{"auth": {"password": "${S}"}}`, '{"auth": <redacted>}}'],
    [`{"credentials": {"client_secret": "${S}"}}`, '{"credentials": <redacted>}}'],
    [`"session": {"token": "${S}"}`, '"session": <redacted>}'],
    [`"auth": [{"token": "${S}"}]`, '"auth": <redacted>}]'],
    [`{'auth': {'password': '${S}'}}`, "{'auth': <redacted>}}"],
    [`secrets:\n  token: ${S}`, 'secrets:\n  <redacted>'],
    [`secrets: token: ${S}`, 'secrets: <redacted>'],
    [`auth: user=bob password=${S}`, 'auth: <redacted> password=<redacted>'],
    [`password="token=${S} next"`, 'password=<redacted>'],
    ['password=abc,token=def', 'password=<redacted>'],
    [`--api_key Bearer ${S} next`, '--api_key <redacted> next'],
    [`--secret Basic ${S}`, '--secret <redacted>'],
  ])('%j becomes %j', (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  it.each([
    ['token={Zq7xW}', 'token=<redacted>'],
    ['auth: {"user": "bob"}', 'auth: <redacted> "bob"}'],
  ])('a value without an inner credential key is hidden as before: %j', (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });
});

/** `count` credential pairs in a compact JSON object (default `JSON.stringify`), the last value holding a space. */
function manyPairs(count: number, outer: string): string {
  const names = ['DB_PASSWORD', 'API_TOKEN', 'CLIENT_SECRET', 'SESSION_KEY', 'SIGNING_KEY', 'JWT_SECRET', 'SMTP_PASSWORD',
    'REDIS_PASSWORD', 'GITHUB_TOKEN', 'SLACK_TOKEN'];
  const obj: Record<string, string> = {};
  for (let i = 0; i < count; i++) obj[`${names[i % names.length]}_${i}`] = `v${i}`;
  obj.ADMIN_PASSPHRASE = `correct horse ${S} staple`;
  return JSON.stringify({ [outer]: obj });
}

describe('a value being replaced that holds many pairs, a secret holding a key, elements, line ends', () => {
  it('past the bound on inner values read again, the rest of the value stays hidden (fails closed)', () => {
    const texts: string[] = [];
    for (let count = 0; count <= 20; count++) {
      for (const outer of ['credentials', 'secrets', 'auth', 'tokens']) {
        texts.push(manyPairs(count, outer), `secrets: ${manyPairs(count, outer)}`);
        texts.push(`request failed: body=${manyPairs(count, outer)} status=400`);
      }
      const inner = Array.from({ length: count }, (_, i) => `"t${i}_pw":"1"`).join(',');
      texts.push(`{"auth":{${inner},"password": "${S}"}}`);
      const form = Array.from({ length: count }, (_, i) => `t${i}_pw=1`).join('&');
      texts.push(`auth=${form}&password= ${S}`, `auth=${form}&password="${S} x"`, `auth=${form}&token=Bearer ${S}`);
    }
    expect(texts.filter(t => shown(redactText, t)).slice(0, 5)).toEqual([]);
  });

  it.each([
    [`password=${S}pass:abc`, 'password=<redacted>'],
    [`password: My${S}Secret=1`, 'password: <redacted>'],
    [`token=${S}Pw:rest`, 'token=<redacted>'],
    [`password=${S}.sig=abc`, 'password=<redacted>'],
    [`secret="${S}_token: x"`, 'secret=<redacted>'],
  ])('a secret that holds a key and a separator is hidden whole: %j becomes %j', (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  it.each([
    `<auth>password: <${S}></auth>`,
    `<session>token=<${S}></session>`,
    `<secret>password=<b>${S}</b></secret>`,
    `<token>x; password=<${S}`,
    `<pass>password="<${S}>"</pass>`,
    `<password>pin=1 ${S}</password>`,
    `<secret>token: a b ${S} c</secret>`,
  ])('a pair inside a credential element keeps its value hidden: %j', text => {
    expect(redactText(text)).not.toContain(S);
  });

  it.each([
    `password x.Bearer\n${S}`,
    `password Ab1:Bearer\n${S}`,
    `token: Bearer\n${S}`,
    `auth=Basic\n${S}`,
    `token=Bearer\r\n ${S}`,
    `--token Bearer\n${S}`,
    `auth=t0_pw=1&token=Bearer\n${S}`,
    `token: Bearer\n\n  ${S}`,
    `${'token=a1 '.repeat(9)}`.replace(/^/, 'password="').concat(`" x=Bearer\n${S}`),
  ])('a value that ends with a scheme word at a line end takes the credential on the next line: %j', text => {
    expect(redactText(text)).not.toContain(S);
  });

  it.each([
    [`a%3Dpass:${S}`, 'a%3Dpass:<redacted>'],
    [`x%3Dpass=${S}`, 'x%3Dpass=<redacted>'],
    [`a&b%3Dtoken=${S}`, 'a&b%3Dtoken=<redacted>'],
    [`q=a%3Dpassword%3D${S}&n=1`, 'q=a%3Dpassword%3D<redacted>'],
    [`a%3atoken:${S}`, 'a%3atoken:<redacted>'],
  ])('a key right after an encoded separator is read: %j becomes %j', (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  it.each([
    [`Bearer\n"Bearer\n${S}`, 'Bearer <redacted>'],
    [`x Bearer\n"Bearer\n${S} next`, 'x Bearer <redacted> next'],
    [`Token x=Bearer\n${S}`, 'Token <redacted>'],
    [`Basic "Bearer ${S}`, 'Basic <redacted>'],
  ])('a scheme credential that ends with a scheme word takes the word after it: %j becomes %j', (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });
});
