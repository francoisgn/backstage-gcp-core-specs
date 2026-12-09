import { redactText } from './index';
import { isResourceName } from './resourceName';

/**
 * Time bounds of redactText on failing shapes: inputs built so that a rule tries hard and does not match as a whole
 * (a nested or ambiguous quantifier would then try every reading, exponential in the length). One shape per rule, at a
 * few hundred characters and at the 4096 characters of the input cut. A linear rule takes well under a millisecond per
 * shape here; the bound leaves room for a slow machine and catches any exponential growth (the ambiguous resource
 * name pattern took seconds at 120 characters, hours at 160).
 */
const BOUND_MS = 250;
const fill = (unit: string, n: number) => unit.repeat(Math.ceil(n / unit.length)).slice(0, n);

/** Failing shapes, each for a length `n`. */
const FAILING_SHAPES: Array<[string, (n: number) => string]> = [
  ['resource name, one character out of the class at the end', n => `aa/${fill('aaaa/', n - 4)}=`],
  ['resource name after a credential key (the word of a prose pair)', n => `password aa/${fill('aaaa/', n - 15)}a.b`],
  ['resource name after a flag', n => `--token aa/${fill('aaaa/', n - 14)}a.b`],
  ['resource name, segments of every length', n => `a${fill('ab/aB1/a-_/abc/1/', n - 2)}=`],
  ['URL scheme without ://', n => fill('a:/', n)],
  ['credential header without a value end', n => `cookie${fill(' ', n - 7)}x`],
  ['credential headers with an unclosed quote on every line', n => fill('cookie: "\n', n)],
  ['credential key with spaces and no separator', n => `password${fill(' ', n - 9)}x`],
  ['separators repeated', n => `password${fill(': ', n - 9)}x`],
  ['backslashes before a quote', n => `password=${fill('\\', n - 10)}"`],
  ['YAML tag without a value', n => `password: !${fill('a', (n - 11) >> 1)}${fill(' ', (n - 11) >> 1)}`],
  ['calls before a quote', n => `password=${fill('a(', n - 10)}"`],
  ['unclosed quotes', n => fill('password="', n)],
    ['credential values that hold credential pairs', n => fill('password="token=', n)],
  ['named field without a value', n => fill('name="password" ', n)],
  ['element without an end', n => fill('<a b', n)],
  ['prose separators', n => fill('password is ', n)],
  ['trailing punctuation of a prose value', n => `password ${fill('.', n - 10)}a`],
  ['scheme parameters without an end', n => `Bearer a=${fill(',a="', n - 9)}`],
  ['JWT shape without its dots', n => fill('eyJ-', n)],
  ['opaque run with symbols', n => fill('a+', n)],
  ['userinfo without a host', n => fill('a:b@', n)],
  ['words before a key', n => `${fill('a ', n - 10)}password=x`],
  ['prose keys each followed by a comma', n => fill('pw,\u0301', n)],
  ['a key of a long digit run', n => `${fill('1', n - 1)}a`],
  ['scheme words at line ends', n => fill('token: Bearer\n', n)],
  ['keys after encoded separators', n => fill('a%3D', n)],
  ['scheme credentials that end with a scheme word', n => fill('Bearer "Bearer\n', n)],
  ['pairs inside credential elements', n => fill('<pass>pin=1 ', n)],
  ['opening tags that hold replaced values, without an end', n => `<a ${fill('pw Ab1 ', n - 3)}`],
  ['credential opening tags that hold replaced values, repeated', n => fill('<pw pw Ab1 x ', n)],
  ['keys followed by a comment', n => fill('password: # ', n)],
  ['keys whose value is a scheme word', n => fill('token = ', n)],
  ['encoded quotes without an end', n => fill('pw=&quot;x ', n)],
  ['YAML blocks under keys', n => fill('pw:\n  - x\n', n)],
  ['brackets left open', n => fill('pw=[{(', n)],
  ['credential elements without a closing tag', n => fill('<password>x ', n)],
  ['JSON named fields without a value', n => fill('{"name":"password",', n)],
  ['user flags', n => fill('-u a:b ', n)],
  ['keys glued after quoted values', n => fill('pw "a"token ', n)],
];

describe('redactText: no rule backtracks on a failing shape', () => {
  it.each(FAILING_SHAPES.flatMap(([name, shape]) => [300, 4096].map(n => [name, n, shape(n)] as const)))(
    '%s, %i characters',
    (_name, _n, text) => {
      redactText(text);
      const start = performance.now();
      redactText(text);
      expect(performance.now() - start).toBeLessThan(BOUND_MS);
    },
  );

  it('the resource-name shapes of the report: 120, 200 and 4000 characters', () => {
    for (const text of [`aa/${'aaaa/'.repeat(24)}=`, `aa/${'aaaa/'.repeat(40)}=`, `password aa/${'aaaa/'.repeat(40)}a.b`, `aa/${fill('aaaa/', 4000)}=`]) {
      const start = performance.now();
      redactText(text);
      expect([text.length, performance.now() - start < 50]).toEqual([text.length, true]);
    }
  });
});

describe('isResourceName', () => {
  it.each(['folders/123/projects/demo-a', 'organizations/ORG_ID/folders/FOLDER_ID_000000/projects/demo-project-1', 'projects/p/', 'aa/b', `aa/${'b'.repeat(63)}`, 'aB/1/cc/-'])(
    '%s is a resource name',
    word => expect(isResourceName(word)).toBe(true),
  );

  it.each(['', 'projects', 'projects/', 'a/b', '1a/b', 'aa//b', 'aa/b/c', 'aa/b//', 'aa/b=', 'aa/aaa/a', `aa/${'b'.repeat(64)}`, '/aa/b', 'Aa/b', 'a1/b', 'aa/b/1a/c', 'aa/b/cc', 'aa/b/cc/'])(
    '%j is not a resource name',
    word => expect(isResourceName(word)).toBe(false),
  );

  it('agrees with one unambiguous pattern of the same grammar, on every word over a small alphabet', () => {
    // Independent of the split: a collection and an id never hold `/`, so this pattern reads each word one way only.
    const reference = (w: string) =>
      /^[a-z][a-zA-Z]+\/[A-Za-z0-9_-]{1,63}(?:\/[a-z][a-zA-Z]+\/[A-Za-z0-9_-]{1,63})*\/?$/.test(w);
    const alphabet = ['a', 'B', '/', '1', '-'];
    let words = [''];
    let checked = 0;
    const wrong: string[] = [];
    for (let len = 1; len <= 8; len++) {
      words = words.flatMap(w => alphabet.map(c => w + c));
      for (const w of words) {
        checked++;
        if (isResourceName(w) !== reference(w)) wrong.push(w);
      }
    }
    expect(checked).toBeGreaterThan(450_000);
    expect(wrong.slice(0, 5)).toEqual([]);
  });
});
