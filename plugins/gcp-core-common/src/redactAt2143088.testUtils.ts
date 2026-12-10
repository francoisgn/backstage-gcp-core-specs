/**
 * redactText as it is on master at 2143088 (the merge of #41), kept for the old-versus-new tests
 * (redactRegression.test.ts): what master hides stays hidden (operator decision `redaction.over-redaction`).
 * credentialPairs.ts then redact.ts of that commit, verbatim, in one file (a test utility may not import another one),
 * but for four changes: the two file comments, replaced by this one; the imports, merged (the import of
 * credentialPairs.ts and the second definition of `R` dropped); `export` dropped from the credential-pair functions;
 * and the output cap, a parameter (300 by default) so that the tests can tell a value hidden by a rule from one only
 * cut off by the cap. resourceName.ts and userinfo.ts are unchanged since that commit. Not part of the package.
 */
import { isResourceName } from './resourceName';
import { redactUserinfo } from './userinfo';

const R = '<redacted>';

/**
 * Letters that look like Latin ones and that Unicode normalisation (NFKC, NFKD) does not fold: Cyrillic, Greek,
 * Armenian and Latin small capitals or IPA letters, each mapped to the Latin letter it looks like (the pairs of the
 * Unicode confusables data, UTS #39 https://www.unicode.org/reports/tr39/, for the letters credential names use).
 * Other scripts (Cherokee, Lisu…) are out of reach: closing them needs the whole confusables data file.
 */
const LOOK_ALIKE: Record<string, string> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ԛ: 'q', ԝ: 'w', һ: 'h',
  ӏ: 'l', к: 'k', г: 'r', А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X',
  Ѕ: 'S', І: 'I', Ј: 'J', Ү: 'Y', Ԛ: 'Q', Ԝ: 'W', Ӏ: 'I', α: 'a', ο: 'o', ρ: 'p', ν: 'v', ι: 'i', κ: 'k', υ: 'u',
  χ: 'x', γ: 'y', ϲ: 'c', ς: 'c', ϳ: 'j', Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N',
  Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X', Ϲ: 'C', Ϳ: 'J', օ: 'o', ս: 'u', ո: 'n', հ: 'h', զ: 'q', ց: 'g', ı: 'i',
  ɑ: 'a', ɡ: 'g', ɩ: 'i', ɪ: 'i', ꜱ: 's', ᴄ: 'c', ᴏ: 'o', ᴜ: 'u', ᴠ: 'v', ᴡ: 'w', ᴢ: 'z',
};
const LOOK_ALIKE_CHAR = new RegExp(`[${Object.keys(LOOK_ALIKE).join('')}]`, 'gu');
/** Combining marks and invisible characters (soft hyphen, zero-width space, word joiner…) inside a key. */
const MARK_OR_INVISIBLE = /[\p{M}\p{Default_Ignorable_Code_Point}]/gu;

/**
 * A key as compared with the names below: look-alike letters mapped, compatibility forms folded and accents dropped
 * (NFKD: `ＰＡＳＳＷＯＲＤ`, `contraseña`), marks and invisible characters removed (`pass\u00ADword`).
 */
function fold(key: string): string {
  const mapped = key.replace(LOOK_ALIKE_CHAR, c => LOOK_ALIKE[c]);
  return mapped.normalize('NFKD').replace(MARK_OR_INVISIBLE, '').replace(LOOK_ALIKE_CHAR, c => LOOK_ALIKE[c]);
}

/** "Password" in other languages (folded like a key, spaces removed): matched as the end of a key. */
const FOREIGN = [
  'passwort', 'kennwort', 'mot de passe', 'contraseña', 'senha', 'wachtwoord', 'lösenord', 'passord', 'adgangskode',
  'salasana', 'hasło', 'heslo', 'jelszó', 'şifre', 'пароль', '密码', '密碼', 'パスワード', '비밀번호', 'סיסמה',
  'كلمة المرور', 'รหัสผ่าน',
].map(w => fold(w).toLowerCase().replace(/\s+/g, ''));

/**
 * Names that are credentials as the end of a key, whatever comes before them (`PGPASSWORD`, `privateToken`,
 * `x-goog-iap-jwt-assertion`, `AWS_SECRET_ACCESS_KEY`, `JSESSIONID`, `hostkey`, `backup_codes`). Matched against the
 * key folded, lowercased, with its separators (`_`, `-`, `.`, white space) removed.
 */
const LONG_NAME = new RegExp(
  `(?:${[
    'token', 'secret', 'password', 'passwd', 'passphrase', 'passcode', 'credentials?', 'creds?', 'authorization',
    'cookie', 'assertion', 'signature', 'connectionstring', 'connstr', 'session(?:id|key)', 'sessid',
    '(?:api|access|account|private|secret|signing|encryption|master|client|shared|storage|subscription|auth|ssh|deploy|' +
      'licen[cs]e|kms|sa|host|pass|functions?|serviceaccount|hmac|webhook|root|recovery|backup)key',
    '(?:recovery|backup|verification|security|reset|access|auth|login|signin|otp|mfa|sms|confirmation)code',
    ...FOREIGN,
  ].join('|')})$`,
);
/**
 * Short names that are credentials as a whole word of the key (its last word): `pin`, `userPin`, `sid`, `csrf`, but
 * not `spin` or `consider`. The authentication scheme words are here too, so that `token = x` or `basic: x` is a pair.
 */
const SHORT_NAME =
  /^(?:pass|pwd|pw|pswd|psw|pin|otp|totp|hotp|mfa|sid|sig|sas|o?auth|jwt|dsn|psk|session|bearer|basic|digest|negotiate|ntlm|csrf|xsrf|nonce|hmac|salt|cred)$/;
/**
 * Short names that are credentials also glued to a word before them (`dbpass`, `PGPASS`, `rootpw`, `proxyauth`,
 * `usersession`, `apisig`), as every short name was before this rule: except the ordinary words below.
 */
const GLUED_NAME = /(?:pass|pwd|pw|pswd|psw|auth|session|sig|sas|jwt|bearer)$/;
/**
 * Ordinary words that end with the letters of a glued name: never credentials as a whole word of the key (`compass`,
 * `my_bypass`), but a word glued in front still makes a credential (`bobsession` is `bob` + `session`).
 */
const ORDINARY_WORD = /^(?:compass|bypass|trespass|surpass|overpass|underpass|encompass|kansas|arkansas|possession|obsession)$/;
/**
 * Words that may follow a credential name without changing what the key holds (`password_confirmation`,
 * `secret_value`, `tokenValue`, `password_hash`, `secret_id`, `private_key_pem`, `client_secret_post`, `pin_code`,
 * `auth_header`), as may a number (`password1`, `token_2`) or a plural (`tokens`, `secrets`).
 */
const SUFFIX_WORD =
  /^(?:value|val|values|hash|hashed|digest|salt|confirmation|confirm|confirmed|again|repeat|verify|verification|id|ids|pem|der|b64|base64|enc|encrypted|plain|plaintext|raw|text|str|string|data|post|code|codes|key|keys|header|old|new|current|hex|bytes)$/;

/** The name and its forms without a trailing number or plural `s`. */
const forms = (name: string) => [name, name.replace(/\d+$/, ''), name.replace(/s$/, '')];

/**
 * Whether a key names a credential, the one rule `redactValue` (object keys) and `redactText` (pairs) share. The key
 * is folded (see fold), split into words at `_`, `-`, `.`, white space and camelCase boundaries; up to three trailing
 * suffix words or numbers are set aside one by one, and at each step the key counts when its words joined end with a
 * long name, its last word is a short name, or its last word ends with a glued name and is not an ordinary word.
 * `tokenUrl`, `ticketKey`, `projectKey`, `sessionCount`, `compass` or `spin` do not count. A key that is only `key` or
 * `code` does not count either: they are the issue key of a Jira response and the status code of a Google API error
 * (out of reach; an API key or an OAuth code there is still caught by its shape, see redact.ts).
 */
function isCredentialKey(key: string): boolean {
  let words = fold(key)
    .split(/[_.\s-]+|(?<=[a-z0-9])(?=[A-Z])/u)
    .filter(w => w)
    .map(w => w.toLowerCase());
  for (let step = 0; words.length && step < 4; step++) {
    const last = words[words.length - 1];
    if (forms(words.join('')).some(f => LONG_NAME.test(f))) return true;
    if (forms(last).some(f => SHORT_NAME.test(f) || (GLUED_NAME.test(f) && !ORDINARY_WORD.test(f)))) return true;
    if (words.length < 2 || !(/^\d+$/.test(last) || SUFFIX_WORD.test(last))) return false;
    words = words.slice(0, -1);
  }
  return false;
}

/** A key character: a letter of any script, a digit, a mark, an invisible character, `_`, `.`, `-`. */
const KC = '[\\p{L}\\p{N}\\p{M}\\p{Default_Ignorable_Code_Point}_.\\-]';
/** Quotes that may close a key or open a value (typographic, fullwidth and corner quotes included). */
const QUOTES = '"\'`\u201C\u201D\u201E\u2018\u2019\u201A\u00AB\u00BB\u2039\u203A\u300C\u300E\uFF02\uFF07';
/**
 * The closing quotes of each opening quote. An English “…” or ‘…’, a German „…“ or ‚…‘, a Swedish ”…”, French «…»,
 * Danish »…«, corner quotes 「…」 『…』.
 */
const CLOSERS: Record<string, string> = {
  '"': '"', "'": "'", '`': '`', '\u201C': '\u201D\u201C', '\u201D': '\u201D', '\u201E': '\u201C\u201D',
  '\u2018': '\u2019', '\u2019': '\u2019', '\u201A': '\u2018\u2019', '\u00AB': '\u00BB', '\u00BB': '\u00AB',
  '\u2039': '\u203A', '\u203A': '\u2039', '\u300C': '\u300D', '\u300E': '\u300F', '\uFF02': '\uFF02', '\uFF07': '\uFF07',
};
/**
 * `:` and `=`, and the characters that look like them: every character whose Unicode name says colon (not semicolon),
 * ratio, two-dot punctuation or equals sign (fullwidth, small, superscript, subscript, modifier, presentation forms,
 * Syriac, Ethiopic, Mongolian, Bamum, SignWriting colons, `≔`, `≕`, `⩴`, `⩵`, `⩶`, `⫶`, `⦂`, heavy equals), and the
 * look-alikes named otherwise: Armenian full stop, Hebrew sof pasuq, Devanagari and Gujarati visarga, runic multiple
 * punctuation, Lisu tone letter mya jeu, `≡`, double hyphens.
 */
const SEP_CHARS =
  ':=\uFF1A\uFF1D\uFE13\uFE55\uFE66\uFE30\u2236\uA789\uA78A\u02D0\u02D1\u02F8\u207C\u208C\u0589\u05C3\u0703-\u0709' +
  '\u0903\u0A83\u1365\u1366\u1804\u16EC\u205A\u205D\u2254\u2255\u2261\u2982\u2A74-\u2A76\u2AF6\uA4FD\uA6F4\u30A0' +
  '\u2E40\u1400\u{10781}\u{1DA8A}\u{1F7F0}';
/** A separator: one of SEP_CHARS, or `:` or `=` percent-encoded or as an HTML character reference. */
const SEP = `(?:[${SEP_CHARS}]|%3[aAdD]|&#(?:58|61|x3[aAdD]);|&(?:colon|equals);)`;
/**
 * A key and a separator. The key: a run of key characters, optionally after `[`, `(` or `%5B` and before `]`, `)` or
 * `%5D` (`user[password]`), optionally quoted, the quote escaped or not (`\"password\":`); the words just before it
 * count too (see keyBefore). The separator: SEP, repeated or followed by `>`/`|` (`:=`, `=>`, `==`, `: =`, YAML
 * `: >`), or `(` before a quote (`setPassword("…")`), white space around. The match starts only at the start of a run
 * of key characters, or right after a percent-encoded separator, whose digits and letter are key characters
 * (`a%3Dpass:x`, `q=a%3Dpassword%3Dx`), so each run is read at most twice: linear time.
 */
const PAIR_HEAD = new RegExp(
  `(?:(?<!${KC})|(?<=%3[aAdD]))(?:(?<=%)5[bB])?(${KC}+)` +
    `((?:[\\])]|%5[dD])?(?:\\\\*[${QUOTES}])?\\s*(?:${SEP}(?:[ \\t]*(?:${SEP}|[>|][+-]?\\d?))*|\\((?=[ \\t]*\\\\*[${QUOTES}]))\\s*)`,
  'gu',
);
const ONE_KC = new RegExp(`^${KC}$`, 'u');
/** Longest word read before a key (a credential name is short: a longer word is not part of it). */
const WORD_MAX = 64;

/**
 * The key that ends at `end` and starts at `start`, with up to two words before it when one space or tab separates
 * them (`pass word`, `api key`, `secret key`, `mot de passe`); each such word is at most WORD_MAX characters, so this
 * reads a bounded part of the text.
 */
function keyBefore(text: string, start: number, end: number): string {
  let from = start;
  for (let words = 0; words < 2; words++) {
    if (text[from - 1] !== ' ' && text[from - 1] !== '\t') break;
    let k = from - 1;
    while (k > 0 && from - 1 - k < WORD_MAX + 1 && ONE_KC.test(codePointBefore(text, k))) k -= codePointBefore(text, k).length;
    if (k === from - 1 || from - 1 - k > WORD_MAX || (k > 0 && ONE_KC.test(codePointBefore(text, k)))) break;
    from = k;
  }
  return text.slice(from, end);
}

/** The character (one code point) that ends at index `i` of the text. */
function codePointBefore(text: string, i: number): string {
  const low = text.charCodeAt(i - 1);
  return low >= 0xdc00 && low <= 0xdfff && i >= 2 ? text.slice(i - 2, i) : text.slice(i - 1, i);
}

/** Characters that end a value right after its closing quote (JSON, form and argument lists). */
const AFTER_QUOTE_END = /[\s,;&)}\]>]/u;
/**
 * Authentication scheme words (those of redactSchemes): a value that is one of them, or ends with one after a
 * character other than a letter, digit or `_` (`x.token`, `{"Bearer`, `(Basic`, where redactSchemes would have seen
 * it), is followed by the credential itself.
 */
const SCHEME_WORD =
  /(?:^|[^A-Za-z0-9_])(?:bearer|basic|token|negotiate|digest|ntlm|oauth|apikey|sharedkey(?:lite)?|hawk|dpop|gnap|privatetoken|ssws|scram-sha-(?:1|256)|aws4-hmac-sha256)$/i;

/**
 * End of the quoted part opened at `open` (a quote preceded by `level` backslashes, `\"` inside a JSON string): the
 * first closing quote preceded by exactly `level` backslashes, or, for a plain quote, by an even number of them (`\"`
 * inside is part of the value). An unclosed quote runs to the end of the line.
 */
function quotedEnd(text: string, open: number, level: number): number {
  const closers = CLOSERS[text[open]];
  let slashes = 0;
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i];
    if (c === '\r' || c === '\n') return i;
    if (closers.includes(c) && (level ? slashes === level : slashes % 2 === 0)) return i + 1;
    slashes = c === '\\' ? slashes + 1 : 0;
  }
  return text.length;
}

/** What may come before a quote inside a value: a literal prefix (`b"…"`, `u'…'`, `@"…"`) or calls (`String("…")`). */
const QUOTE_PREFIX = /^(?:[\p{L}\p{N}_.:]{0,64}\()*[\p{L}@$]{0,2}$/u;

/**
 * End of the value that starts at `start`: an optional YAML tag or list mark (`!secret `, `- `), then a word read to
 * the next white space. A quote opens a quoted part, read to its closing quote (spaces included), at the start of the
 * word, after a literal prefix or a call (QUOTE_PREFIX) or right after another quoted part; elsewhere it is a
 * character of the word (`abc"def`). After a quoted part the word goes on unless a delimiter follows (`""abc`,
 * `b"abc"`, `String("a b")` are one value; `"a","b"` is not). A leading delimiter is part of the value (`=,abc`). A
 * scheme word value takes the next word too (`token: Bearer abc`). `start` when there is no value.
 */
function valueEnd(text: string, start: number): number {
  let i = start;
  const prefix = /(?:![^\s]*[ \t]+|-[ \t]+)(?=\S)/y;
  prefix.lastIndex = i;
  if (prefix.test(text)) i = prefix.lastIndex;
  const wordStart = i;
  let afterQuote = false;
  while (i < text.length && !/\s/u.test(text[i])) {
    let slashes = 0;
    while (text[i + slashes] === '\\') slashes++;
    const opens =
      CLOSERS[text[i + slashes]] !== undefined &&
      (afterQuote || (i - wordStart <= 200 && QUOTE_PREFIX.test(text.slice(wordStart, i))));
    if (opens) {
      i = quotedEnd(text, i + slashes, slashes);
      afterQuote = true;
      if (i >= text.length || AFTER_QUOTE_END.test(text[i])) break;
    } else {
      i += slashes || 1;
      afterQuote = false;
    }
  }
  i = schemeValueEnd(text, wordStart, i);
  return i === wordStart ? start : i;
}

/**
 * End of a value that is the word `text[start, end)`: past the next word too when the value ends with a scheme word,
 * and so on while the word taken ends with one (`Basic x.Bearer abc`). The next word may be on a later line, as for
 * redactSchemes, whose search would no longer see the scheme word once the value is replaced (`token: Bearer` then
 * the credential on the next line). The value is read without its trailing white space: an unclosed quoted value runs
 * to the line end, blanks included (`sid='Bearer ` then the credential on the next line). Each word is read once
 * (linear time).
 */
function schemeValueEnd(text: string, start: number, end: number): number {
  const next = /\s+(\S+)/y;
  let from = start;
  let to = end;
  while (to > from && SCHEME_WORD.test(text.slice(from, to).trimEnd())) {
    next.lastIndex = to;
    const word = next.exec(text);
    if (!word) break;
    from = next.lastIndex - word[1].length;
    to = next.lastIndex;
  }
  return to;
}

/** Inner values read again per replaced value (see strongPairs). */
const INNER_MAX = 8;
/** A part of a value that is only opening punctuation (`{"`, `[{`, `(`): written as it is, it holds nothing. */
const OPENING_ONLY = /^[\s{[(\\"'`]*$/;
/** A part of a value, replaced unless it is only opening punctuation. */
const hidden = (part: string) => (OPENING_ONLY.test(part) ? part : R);

/**
 * Every `key=value` / `key: value` pair whose key names a credential, with its value replaced. The scan goes on inside
 * a value, so a value that holds another credential pair never hides that pair's key from it: in
 * `{"auth": {"password": "x"}}` the value of `auth` reads `{"password":`, and the inner pair, whose value goes past it,
 * is found there. The replaced part then runs to the end of the inner value, and is replaced whole, inner keys
 * included (`{"auth": <redacted>}}`): a key read inside a value may be part of the secret (`password=Zq7xWpass:abc`),
 * so nothing of a value is ever shown that a value read whole would have hidden. The scan only moves forward. An
 * inner value that starts inside the value being replaced is read again from its start, so at most INNER_MAX of them
 * are read per value; past that bound the scan fails closed: the replaced part runs to the end of the text, unread
 * (the end of the line would not do: a separator may cross a line end, and so may a scheme word's credential).
 * Each part of the text is read a bounded number of times, linear time.
 */
function strongPairs(text: string): string {
  let out = '';
  // The text before `last` is written; the value being replaced is `[last, valueTo)`, empty when valueTo <= last.
  let last = 0;
  let valueTo = 0;
  let reread = 0;
  PAIR_HEAD.lastIndex = 0;
  for (let m = PAIR_HEAD.exec(text); m; m = PAIR_HEAD.exec(text)) {
    const keyStart = m.index + m[0].length - m[1].length - m[2].length;
    // The scan goes on right after the separator: a later key is still seen.
    if (!isCredentialKey(keyBefore(text, keyStart, keyStart + m[1].length))) continue;
    const start = PAIR_HEAD.lastIndex;
    if (keyStart < valueTo) {
      // A credential pair inside the value being replaced: the replaced part runs to the end of its value too.
      if (start < valueTo && ++reread > INNER_MAX) {
        // Past the bound, the scan fails closed: the value being replaced runs to the end of the text, unread.
        valueTo = text.length;
        break;
      }
      valueTo = Math.max(valueTo, valueEnd(text, start));
      continue;
    }
    const end = valueEnd(text, start);
    if (end === start) continue;
    if (valueTo > last) {
      out += hidden(text.slice(last, valueTo));
      last = valueTo;
    }
    out += text.slice(last, start);
    last = start;
    valueTo = end;
    reread = 0;
  }
  if (valueTo > last) {
    out += hidden(text.slice(last, valueTo));
    last = valueTo;
  }
  return out + text.slice(last);
}

/**
 * A key named by a sibling field: `key="password" value="…"` (.NET settings), `name: DB_PASSWORD` then
 * `value: …` (Kubernetes env), `{"name":"token","value":"…"}`.
 */
const NAMED = new RegExp(
  `\\b(?:key|name)[\\\\"']*\\s*[:=]\\s*[\\\\"']*(${KC}+)[\\\\"']*[\\s,]{1,16}[\\\\"']*value[\\\\"']*\\s*[:=]\\s*`,
  'giu',
);

function namedPairs(text: string): string {
  let out = '';
  let last = 0;
  NAMED.lastIndex = 0;
  for (let m = NAMED.exec(text); m; m = NAMED.exec(text)) {
    if (!isCredentialKey(m[1])) continue;
    const end = valueEnd(text, NAMED.lastIndex);
    if (end === NAMED.lastIndex) continue;
    out += text.slice(last, NAMED.lastIndex) + R;
    last = NAMED.lastIndex = end;
  }
  return out + text.slice(last);
}

/**
 * An XML or HTML element named like a credential (`<password>…</password>`): its text is replaced, up to the next `<`
 * that does not open a replaced value. This rule runs after the pair rules, so that a pair inside the element keeps
 * its whole value hidden, also one that starts with `<` (`<auth>password: <x></auth>`); a value they replaced does not
 * end the text (`<password>pin=<redacted> x</password>`). In the opening tag, where the prose rule may have replaced
 * an attribute (`<secret <redacted> name="db">`), a replaced value ends the tag: it may have taken the `>` (`<token bob>`
 * becomes `<token <redacted>`), so what follows it is hidden as the element text, the attributes after it included. A
 * replaced value does not open an element: the search starts only at another `<`, and an opening tag reads at most up
 * to the next one (linear time).
 */
const ELEMENT = new RegExp(`<(?!redacted>)(${KC}+)(?:\\s(?:[^<>]|${R})*?)?(?:>|(?<=${R}))((?:[^<]|${R})*)`, 'gu');

function elements(text: string): string {
  return text.replace(ELEMENT, (all, name: string, body: string) =>
    body.trim() && isCredentialKey(name) ? `${all.slice(0, all.length - body.length)}${R}` : all,
  );
}

/** End of one word: a quoted string (escaped or not) read to its closing quote, else a run up to white space. */
function wordEnd(text: string, start: number): number {
  let slashes = 0;
  while (text[start + slashes] === '\\') slashes++;
  if (CLOSERS[text[start + slashes]] !== undefined) return quotedEnd(text, start + slashes, slashes);
  let i = start;
  while (i < text.length && !/\s/u.test(text[i])) i++;
  return i;
}

/**
 * A run of key characters (a CLI flag `--password` included: `-` is a key character). The search goes on from the end
 * of the previous run or value, so each run is read whole, once.
 */
const KEY_RUN = new RegExp(`${KC}+`, 'gu');
/**
 * What may stand between a credential key and its value in prose or on a command line: white space, a bar, a comma,
 * an arrow, a dash, `is`, `was`.
 */
const WEAK_SEP = /(?:[ \t]*(?:->|→|=>|[|,—–])[ \t]*|[ \t]+(?:(?:-|is|was)[ \t]+)?)(?=\S)/uy;
/** Punctuation that may close a sentence after a value (`password Zq7xW.`), read from the end of the word. */
const TRAILING_PUNCTUATION = /[.,;:!?)\]}]/;
/** A word written like a secret: letters and digits mixed, mixed case after the first letter, or a symbol inside. */
function secretShaped(word: string): boolean {
  let end = word.length;
  while (end > 0 && TRAILING_PUNCTUATION.test(word[end - 1])) end--;
  const w = word.slice(0, end);
  if (CLOSERS[w.replace(/^\\+/, '')[0]] !== undefined) return true;
  if (w.length < 4 || /^\d{4}-\d{2}-\d{2}/.test(w) || isResourceName(w)) return false;
  return (/\d/.test(w) && /\p{L}/u.test(w)) || /^.+\p{Lu}/u.test(w) && /\p{Ll}/u.test(w) || /[!@#$%^&*+=~|\\<>]/.test(w);
}

/**
 * A credential key followed by its value without `=` or `:`: a command-line flag (`--password x`, `--api-key x`:
 * the next word whatever it is), or prose (`password Zq7xW`, `password is Zq7xW`, `password -> Zq7xW`: the next word
 * when it is written like a secret, see secretShaped, so `password authentication failed` stays readable). A value
 * that ends with an authentication scheme word takes the word after it too (`--token Bearer Zq7xW`). Out of
 * reach: a secret made of lower-case letters only in prose (`password letmein`), single-letter flags (`-p` is a port
 * for psql and ssh, a password for mysql).
 */
function weakPairs(text: string): string {
  let out = '';
  let last = 0;
  KEY_RUN.lastIndex = 0;
  for (let m = KEY_RUN.exec(text); m; m = KEY_RUN.exec(text)) {
    if (!isCredentialKey(keyBefore(text, m.index, KEY_RUN.lastIndex))) continue;
    WEAK_SEP.lastIndex = KEY_RUN.lastIndex;
    if (!WEAK_SEP.test(text)) continue;
    const start = WEAK_SEP.lastIndex;
    const wordTo = wordEnd(text, start);
    const flag = /^--?[^\s-]/.test(m[0]) && /^\s+$/.test(text.slice(KEY_RUN.lastIndex, start));
    if (wordTo === start || !(flag || secretShaped(text.slice(start, wordTo)))) continue;
    // A value that ends with a scheme word takes the credential after it (`--token Bearer abc`).
    const end = schemeValueEnd(text, start, wordTo);
    out += text.slice(last, start) + R;
    last = KEY_RUN.lastIndex = end;
  }
  return out + text.slice(last);
}

/** Every credential pair of the text, with its value replaced (see the rules above). */
function redactCredentialPairs(text: string): string {
  return elements(weakPairs(strongPairs(namedPairs(text))));
}

/**
 * Credentials after an authentication scheme word, from the IANA HTTP Authentication Scheme Registry
 * (https://www.iana.org/assignments/http-authschemes/http-authschemes.xhtml: Basic, Bearer, Digest, DPoP, GNAP,
 * Negotiate, OAuth, PrivateToken, SCRAM-SHA-1, SCRAM-SHA-256) and in common use outside it (Token, NTLM, ApiKey,
 * SharedKey, Hawk, SSWS, AWS4-HMAC-SHA256): a quoted string, a list of `name=value` parameters (RFC 9110 §11.4
 * auth-params: `Hawk id="…", mac="…"`), or a token (`acct:signature` included). A separator after the word was a
 * pair, handled before.
 */
const SCHEME = new RegExp(
  '\\b(Bearer|Basic|Token|Negotiate|Digest|NTLM|OAuth|ApiKey|SharedKey(?:Lite)?|Hawk|DPoP|GNAP|PrivateToken|SSWS|' +
    'SCRAM-SHA-(?:1|256)|AWS4-HMAC-SHA256)(\\s+)(?![=:])' +
    '(?:"(?:[^"\\\\\\r\\n]|\\\\.)*"?|\'(?:[^\'\\\\\\r\\n]|\\\\.)*\'?|' +
    '[\\w-]+[ \\t]*=[ \\t]*(?:"(?:[^"\\\\\\r\\n]|\\\\.)*"?|[^\\s,]*)(?:[ \\t]*,[ \\t]*[\\w-]+[ \\t]*=[ \\t]*(?:"(?:[^"\\\\\\r\\n]|\\\\.)*"?|[^\\s,]*))*|' +
    '[A-Za-z0-9._~+/=:-]+)',
  'gi',
);

/**
 * A credential that itself ends with a scheme word (`Bearer "Bearer` then the credential on the next line) takes the
 * word after it too, as a pair value does (see schemeValueEnd): the search goes on after it, so it would not be seen.
 */
function redactSchemes(text: string): string {
  let out = '';
  let last = 0;
  SCHEME.lastIndex = 0;
  for (let m = SCHEME.exec(text); m; m = SCHEME.exec(text)) {
    const end = schemeValueEnd(text, m.index + m[1].length + m[2].length, SCHEME.lastIndex);
    out += `${text.slice(last, m.index)}${m[1]} ${R}`;
    last = SCHEME.lastIndex = end;
  }
  return out + text.slice(last);
}

const INPUT_MAX = 4096;
const OUTPUT_MAX = 300;

/** The first INPUT_MAX characters, without the word the cut falls in (it may be part of a secret). */
function head(text: string): { text: string; cut: boolean } {
  if (text.length <= INPUT_MAX) return { text, cut: false };
  let end = INPUT_MAX;
  while (end > 0 && !/\s/.test(text[end])) end--;
  return { text: text.slice(0, end), cut: true };
}

/** The first `max` UTF-16 code units, one fewer when the cut would leave half of a surrogate pair. */
function cutWhole(text: string, max: number): string {
  const end = max > 0 && /[\uD800-\uDBFF]/.test(text[max - 1] ?? '') ? max - 1 : max;
  return text.slice(0, end);
}

export function redactText(text: string, outputMax = OUTPUT_MAX): string {
  const input = head(String(text));
  let out = input.text;
  // The scheme is bounded (32 characters) so that a long run without `://` costs linear time.
  out = out.replace(/\b[a-z][a-z0-9+.-]{0,31}:\/\/[^\s"'<>]+/gi, raw => {
    try {
      const u = new URL(raw);
      return `${u.protocol}//${u.host}${u.pathname === '/' && !raw.endsWith('/') ? '' : u.pathname}`;
    } catch {
      return '<url>';
    }
  });
  // Credential headers: everything up to the end of the value (any scheme: Bearer, Token, Negotiate, Digest…).
  out = out.replace(/\b((?:proxy-)?authorization|(?:set-)?cookie)(["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\r\n]*)/gi, `$1$2${R}`);
  // Pairs first (credentialPairs.ts): a scheme word used as a key (`token = x`) is a pair, its value whole.
  out = redactCredentialPairs(out);
  // Credentials after an auth scheme word (`Bearer abc`); a separator after the word was a pair, handled above.
  out = redactSchemes(out);
  // userinfo without a scheme: `user:password@host` or `//user:password@host` (userinfo.ts).
  out = redactUserinfo(out);
  out = out.replace(/\bya29\.[A-Za-z0-9._-]+/g, R);
  out = out.replace(/\bgh[pousr]_[A-Za-z0-9]{20,}/g, R);
  out = out.replace(/\bglpat-[A-Za-z0-9_-]{10,}/g, R);
  out = out.replace(/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, R);
  out = out.replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, R);
  // Opaque runs of 32+ characters, except Google resource names (`folders/<id>/projects/<project-id>`).
  out = out.replace(/(?<![<\w])[A-Za-z0-9_+/=-]{32,}/g, run => (isResourceName(run) ? run : R));
  out = out.replace(/(<redacted>)(\s*<redacted>)+/g, '$1');
  return out.length > outputMax || input.cut ? `${cutWhole(out, outputMax)}…` : out;
}

/**
 * Redacts every string inside a JSON-like value (objects and arrays walked, depth 5). A string under a credential key
 * (`password`, `token`, `authorization`…) is replaced whole; anything deeper than the limit is replaced, never
 * returned raw.
 */
export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= 5) return '<redacted>';
  if (Array.isArray(value)) return value.map(v => redactValue(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      k,
      isCredentialKey(k) && v !== null && v !== undefined ? '<redacted>' : redactValue(v, depth + 1),
    ]),
  );
}
