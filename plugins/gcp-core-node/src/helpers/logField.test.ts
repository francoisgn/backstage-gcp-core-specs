import { logField } from './logField';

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
    const started = Date.now();
    logField('\u00AD'.repeat(500_000));
    logField('\u{E0041}'.repeat(250_000));
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
