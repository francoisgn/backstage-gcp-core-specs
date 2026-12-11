import { logField } from './logField';
import { bestOf, fill, growth, LINEAR_GROWTH_MAX } from './timing.testUtils';

/** Characters that show nothing, or reorder or hide what follows: they must never reach a log field. */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Co}\p{Cn}\u2800]/u;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** Every code point of the class except unassigned and private-use ones (sampled below), each followed by `x`. */
function invisibleCodePoints(): string[] {
  const out: string[] = [];
  for (let cp = 0; cp <= 0x10ffff; cp++) {
    const ch = String.fromCodePoint(cp);
    if (INVISIBLE.test(ch) && !/[\p{Cn}\p{Co}]/u.test(ch)) out.push(ch);
  }
  return out;
}

describe('logField: invisible and format characters, by class', () => {
  it.each([
    ['soft hyphen', '\u00AD'],
    ['Mongolian vowel separator', '\u180E'],
    ['deprecated format characters', '\u206A\u206B\u206C\u206D\u206E\u206F'],
    ['Hangul fillers', '\u115F\u1160\u3164\uFFA0'],
    ['Braille blank', '\u2800'],
    ['interlinear annotation', '\uFFF9\uFFFA\uFFFB'],
    ['variation selectors', '\uFE00\uFE0F\u{E0100}\u{E01EF}'],
    ['tag characters', '\u{E0001}\u{E0041}\u{E007F}'],
    ['combining grapheme joiner', '\u034F'],
    ['zero-width and bidirectional', '\u200B\u200C\u200D\u200E\u202E\u2066\u2069\uFEFF\u061C'],
    ['lone surrogates', '\uD800\uDFFF'],
    ['unassigned and private use', '\u0378\uE000\u{F0000}'],
  ])('%s become spaces', (_name, chars) => {
    const out = logField(`a${[...chars].join('b')}c`);
    expect(INVISIBLE.test(out)).toBe(false);
    expect(out.replace(/ /g, '')).toBe(`a${'b'.repeat([...chars].length - 1)}c`);
  });

  it('no character of the class survives (every assigned one, in chunks)', () => {
    const all = invisibleCodePoints();
    expect(all.length).toBeGreaterThan(2500);
    for (let i = 0; i < all.length; i += 100) {
      const chunk = all.slice(i, i + 100);
      const out = logField(chunk.map(ch => `${ch}x`).join(''), 1000);
      expect([chunk.map(ch => ch.codePointAt(0)!.toString(16)).join(','), INVISIBLE.test(out)]).toEqual([expect.any(String), false]);
    }
  });

  it('visible text of any script is kept', () => {
    expect(logField('déjà vu 中文 😀 ok')).toBe('déjà vu 中文 😀 ok');
  });

  it('the cap never splits a surrogate pair', () => {
    for (let pad = 0; pad < 4; pad++) {
      for (const max of [10, 11, 199, 200]) {
        const out = logField(`${'a'.repeat(pad)}${'\u{1F600}'.repeat(140)}`, max);
        expect([pad, max, LONE_SURROGATE.test(out)]).toEqual([pad, max, false]);
      }
    }
  });

  it('500,000 characters of the class in linear time', () => {
    logField('\u00AD'.repeat(500_000));
    logField('\u{E0041}'.repeat(250_000));
    // Growth from n to 4n characters, not an absolute budget (timing.testUtils.ts).
    expect(growth(n => '\u00AD'.repeat(n), t => void logField(t), 100_000)).toBeLessThan(LINEAR_GROWTH_MAX);
    expect(growth(n => '\u{E0041}'.repeat(n), t => void logField(t), 50_000)).toBeLessThan(LINEAR_GROWTH_MAX);
  });
});

describe('logField: time bound on failing shapes (no rule of redactText backtracks)', () => {
  /** The failing shapes of gcp-core-common's redactTime.test.ts, one per rule, through logField. */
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
  ];
  it.each(FAILING_SHAPES)('%s, 120, 300 and 4096 characters', (_name, shape) => {
    for (const n of [120, 300, 4096]) {
      const text = shape(n);
      // The best of several runs after a warm-up: a busy runner slows a run, never all of them.
      expect([n, bestOf(() => void logField(text), 3) < 250]).toEqual([n, true]);
    }
  });
});
