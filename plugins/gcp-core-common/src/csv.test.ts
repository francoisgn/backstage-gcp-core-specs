import { sanitizeCsvCell, toCsv, toCsvLines } from './csv';

describe('sanitizeCsvCell', () => {
  it.each([
    ['=SUM(A1)', "'=SUM(A1)"],
    ['+1', "'+1"],
    ['-2', "'-2"],
    ['@cmd', "'@cmd"],
    ['\tTab', "'\tTab"],
    ['\rCR', "'\rCR"],
    ['plain', 'plain'],
  ])('neutralises formula prefixes: %j', (input, expected) => {
    expect(sanitizeCsvCell(input)).toBe(expected);
  });

  it('formats null, undefined, numbers, booleans and dates', () => {
    expect(sanitizeCsvCell(null)).toBe('');
    expect(sanitizeCsvCell(undefined)).toBe('');
    expect(sanitizeCsvCell(-5)).toBe('-5');
    expect(sanitizeCsvCell(true)).toBe('true');
    expect(sanitizeCsvCell(new Date('2026-12-06T10:00:00Z'))).toBe('2026-12-06T10:00:00.000Z');
  });
});

describe('toCsv', () => {
  const columns = [
    { key: 'email', header: 'E-mail' },
    { key: 'note', header: 'Note' },
  ];

  it('writes a header and quotes cells that hold the delimiter, quotes or line breaks', () => {
    const csv = toCsv(
      [
        { email: 'a@example.com', note: 'x;y' },
        { email: 'b@example.com', note: 'say "hi"\nbye' },
      ],
      columns,
      { delimiter: ';' },
    );
    expect(csv).toBe(
      'E-mail;Note\r\na@example.com;"x;y"\r\nb@example.com;"say ""hi""\nbye"\r\n',
    );
  });

  it('uses the comma by default and sanitises formula cells, the header included', () => {
    const csv = toCsv([{ email: '=1+1', note: 'ok' }], [
      { key: 'email', header: '@E' },
      { key: 'note', header: 'Note' },
    ]);
    expect(csv).toBe("'@E,Note\r\n'=1+1,ok\r\n");
  });

  it('refuses a delimiter other than ; or ,', () => {
    expect(() => toCsv([], columns, { delimiter: '|' as any })).toThrow(/delimiter/);
  });

  it('toCsvLines yields the header then one line per row, lazily', () => {
    const lines = [...toCsvLines([{ email: 'a', note: 'b' }], columns)];
    expect(lines).toEqual(['E-mail,Note\r\n', 'a,b\r\n']);
  });
});
