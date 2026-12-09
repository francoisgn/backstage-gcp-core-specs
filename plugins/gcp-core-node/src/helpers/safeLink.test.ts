import { safeLink } from './safeLink';

// A script URL a hostile provider could return (built so linters do not flag the test itself).
const SCRIPT_URL = ['java', 'script:alert(1)'].join('');

describe('safeLink: a link a provider returns is shown only when it is plain https', () => {
  it.each([
    ['https://git.example.com/o/r/pull/1', 'https://git.example.com/o/r/pull/1'],
    [SCRIPT_URL, undefined],
    [`Java${SCRIPT_URL.slice(4)}`, undefined],
    ['data:text/html,x', undefined],
    ['http://git.example.com/o/r/pull/1', undefined],
    ['https://user:pw@git.example.com/x', undefined],
    ['//git.example.com/x', undefined],
    ['not a url', undefined],
    [42, undefined],
    [undefined, undefined],
  ])('%s', (value, want) => {
    expect(safeLink(value)).toBe(want);
  });

  it('accepts the origin of the configured base URL (http://localhost in development)', () => {
    expect(safeLink('http://localhost:8080/g/p/-/issues/1', 'http://localhost:8080')).toBe('http://localhost:8080/g/p/-/issues/1');
    expect(safeLink('http://localhost:9999/x', 'http://localhost:8080')).toBeUndefined();
  });

  it('the origin branch keeps http(s) only: opaque origins never match', () => {
    for (const base of ['about:blank', 'data:text/plain,x', SCRIPT_URL]) {
      expect(safeLink(SCRIPT_URL, base)).toBeUndefined();
      expect(safeLink('data:text/html,x', base)).toBeUndefined();
    }
    expect(safeLink('ftp://localhost:8080/x', 'ftp://localhost:8080')).toBeUndefined();
  });
});
