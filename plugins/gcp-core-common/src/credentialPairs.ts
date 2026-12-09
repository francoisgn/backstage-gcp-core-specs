/**
 * Credential pairs for redactText and redactValue (redact.ts): which key names a credential, and where its value is
 * in free text. Not exported from the package: redactText and redactValue are the interface.
 *
 * No pattern has a nested or ambiguous quantifier, and every rule reads the text from left to right, each part of it a
 * bounded number of times: linear time. A read that could go on to the end of the text from every key is bounded
 * instead, and fails closed past its bound (the whole run hidden, or the part left to another rule): a prose value
 * (PROSE_MAX), a bracketed value (BRACKET_MAX), a closing tag (CLOSE_MAX), a named field (FIELD_AFTER, FIELD_BEFORE),
 * the values read again inside a value (INNER_MAX). The line end is read once per line (lineEnd). redactText also cuts
 * its input before any rule; credentialPairs.test.ts and redactTime.test.ts hold a failing shape per rule.
 * What is out of reach, on purpose, is listed in the comments of the rule it concerns.
 */

import { isResourceName } from './resourceName';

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
    'cookie', 'assertion', 'signature', 'connectionstring', 'connstr', 'session(?:id|key)', 'sessid', 'verifier',
    'mnemonic', '(?:seed|recovery)phrase',
    '(?:api|access|account|private|priv|secret|signing|encryption|master|client|shared|storage|subscription|auth|ssh|' +
      'deploy|licen[cs]e|kms|sa|host|pass|functions?|serviceaccount|hmac|webhook|root|recovery|backup|consumer|app|' +
      'application)key',
    '(?:recovery|backup|verification|security|reset|access|auth|login|signin|otp|mfa|sms|confirmation)code',
    ...FOREIGN,
  ].join('|')})$`,
);
/**
 * Short names that are credentials as a whole word of the key (its last word): `pin`, `userPin`, `sid`, `csrf`, but
 * not `spin` or `consider`. The authentication scheme words are here too, so that `token = x` or `basic: x` is a pair.
 * `pat` is a personal access token (`GH_PAT`), `mdp` the French short form of "mot de passe", `skey` a secret key.
 */
const SHORT_NAME =
  /^(?:pass|pwd|pw|pswd|psw|pin|otp|totp|hotp|mfa|sid|sig|sas|o?auth|jwt|dsn|psk|session|bearer|basic|digest|negotiate|ntlm|csrf|xsrf|nonce|hmac|salt|cred|pat|mdp|skey)$/;
/**
 * Short names that are credentials also glued to a word before them (`dbpass`, `PGPASS`, `rootpw`, `proxyauth`,
 * `usersession`, `apisig`), as every short name was before this rule: except the ordinary words below.
 */
const GLUED_NAME = /(?:pass|pwd|pw|pswd|psw|auth|session|sig|sas|jwt|bearer)$/;
/**
 * Ordinary words that end with the letters of a glued name: never credentials as a whole word of the key (`compass`,
 * `my_bypass`), but a word glued in front still makes a credential (`bobsession` is `bob` + `session`).
 */
const ORDINARY_WORD =
  /^(?:compass|bypass|trespass|surpass|overpass|underpass|encompass|kansas|arkansas|possession|obsession|lowpass|highpass|bandpass|allpass|visas)$/;
/**
 * Words after a credential name that say the key holds something about the credential, not the credential itself:
 * `tokenUrl`, `secret_name`, `sessionCount`, `password_policy`, `token_type`, `TOKEN_TTL`, `cookie_domain`. Any other
 * word after a credential name keeps the key a credential: a qualifier (`TOKEN_GITHUB`, `PASSWORD_DB`, `token_prod`,
 * `password_for_db`, `token_v2`, `id_token_hint`), a form (`password_hash`, `secret_value`) or a number (`password1`).
 * A word missing here over-redacts, the safe direction.
 */
const META_WORD =
  /^(?:urls?|uris?|endpoints?|names?|counts?|types?|kinds?|length|len|policy|policies|expiry|expires|expiration|expired|ttl|lifetime|age|timeout|duration|interval|files?|paths?|dir|location|domain|min|max|size|format|mode|fields?|label|prompt|required|enabled|disabled|errors?|status|versions?|scopes?|provider|source|store|manager|rotation|rotated|created|updated|at|date|time|changed|strength|rules?|regex|pattern|validation|valid|invalid|missing|limits?|state|issuer|audience|algorithm|alg|method|env|var|ref|secure|samesite|httponly|exists|present|last|set)$/;
/** First words that make the key a count or a bound (`max_tokens`, `total_tokens`, `num_sessions`). */
const COUNT_LEAD = /^(?:max|min|num|total|count|number)$/;

/** `name` without its trailing digits (a loop: a pattern anchored at the end would start again at every digit). */
function withoutDigits(name: string): string {
  let end = name.length;
  while (end > 0 && name.charCodeAt(end - 1) >= 48 && name.charCodeAt(end - 1) <= 57) end--;
  return name.slice(0, end);
}

/** The name and its forms without a trailing number or plural `s`. */
const forms = (name: string) => [name, withoutDigits(name), name.endsWith('s') ? name.slice(0, -1) : name];

/** The words of a key: folded (see fold), lowercased, split at `_`, `-`, `.`, white space and camelCase boundaries. */
function keyWords(key: string): string[] {
  return fold(key)
    .split(/[_.\s-]+|(?<=[a-z0-9])(?=[A-Z])/u)
    .filter(w => w)
    .map(w => w.toLowerCase());
}

/**
 * Words that may follow a credential name, also after a blank, without changing what the key holds
 * (`password_confirmation`, `secret_value`, `tokenValue`, `password_hash`, `secret_id`, `private_key_pem`,
 * `client_secret_post`, `pin_code`, `auth_header`), as may a number (`password1`, `token_2`) or a plural (`tokens`).
 */
const SUFFIX_WORD =
  /^(?:value|val|values|hash|hashed|digest|salt|confirmation|confirm|confirmed|again|repeat|verify|verification|id|ids|pem|der|b64|base64|enc|encrypted|plain|plaintext|raw|text|str|string|data|post|code|codes|key|keys|header|old|new|current|hex|bytes)$/;

/** Whether the words, joined, end with a long name, or the last one is a short name or ends with a glued one. */
function namesCredential(words: string[]): boolean {
  const last = words[words.length - 1];
  if (forms(words.join('')).some(f => LONG_NAME.test(f))) return true;
  return forms(last).some(f => SHORT_NAME.test(f) || (GLUED_NAME.test(f) && !ORDINARY_WORD.test(f)));
}

/**
 * Whether a key names a credential, the one rule `redactValue` (object keys) and `redactText` (pairs) share. The key
 * is split into words (see keyWords); it counts when its words name a credential (namesCredential) once up to three
 * trailing words are set aside: suffix words or numbers anywhere (`password hash`, `token 2`), any other word inside
 * the last blank-free part of the key, the one written as a key (`TOKEN_GITHUB`, `password_for_db`, `id_token_hint`),
 * unless it is a META_WORD (`tokenUrl`, `secret_name`, `sessionCount`, `password_policy`). Prose words before a key
 * are not its qualifiers (`Basic acct`, `password 2026-12-07T10`). A key whose last part starts with a count word does
 * not count (`max_tokens`). `ticketKey`, `projectKey`, `compass` or `spin` do not count. A key that is only `key` or
 * `code` does not count either: they are the issue key of a Jira response and the status code of a Google API error
 * (out of reach; an API key or an OAuth code there is still caught by its shape, see redact.ts). Card numbers, `cvv`,
 * `ssn`, `refresh` and `pkey` are not credential names here: personal data or ambiguous words, a product choice.
 */
export function isCredentialKey(key: string): boolean {
  const parts = fold(key).trim().split(/\s+/);
  const own = keyWords(parts[parts.length - 1]);
  if (own.length > 1 && COUNT_LEAD.test(own[0])) return false;
  let words = keyWords(key);
  let ownLeft = own.length;
  // A last part that starts with a digit is a value written after a prose key (`password 2026-12-07T10`).
  const ownIsKey = parts.length === 1 || /^\p{L}/u.test(parts[parts.length - 1]);
  for (let step = 0; words.length && step < 4; step++) {
    if (namesCredential(words)) return true;
    const last = words[words.length - 1];
    if (words.length < 2 || META_WORD.test(last)) return false;
    if (!(/^\d+$/.test(last) || SUFFIX_WORD.test(last) || (ownLeft > 1 && ownIsKey))) return false;
    ownLeft--;
    words = words.slice(0, -1);
  }
  return false;
}

/** Plural credential names whose items are numbers (backup codes, PINs): a count of them is a number of 1 or 2 digits. */
const NUMERIC_ITEMS = /(?:code|pin|otp|passcode)$/;

/**
 * Whether `value`, under the credential key `key`, is a count and not a secret: the key is a plural (`tokens`,
 * `sessions`, `prompt_tokens`, `backup codes`) and the value a whole number of at most 6 digits (2 for backup codes
 * and PINs, whose items are numbers). `sessions: 3`, `prompt_tokens=12`; `pins: 1234`, `token: 12` are still hidden.
 */
export function isCount(key: string, value: string): boolean {
  const words = keyWords(key);
  const last = words[words.length - 1] ?? '';
  if (!/^\d{1,6}$/.test(value) || !last.endsWith('s') || last.endsWith('ss')) return false;
  const singular = [...words.slice(0, -1), last.slice(0, -1)].join('_');
  if (!isCredentialKey(singular)) return false;
  return !NUMERIC_ITEMS.test(singular) || value.length <= 2;
}

/** A key character: a letter of any script, a digit, a mark, an invisible character, `_`, `.`, `-`. */
const KC = '[\\p{L}\\p{N}\\p{M}\\p{Default_Ignorable_Code_Point}_.\\-]';
/**
 * Quotes that may close a key or open a value (typographic, fullwidth, corner, reversed, double-prime and ornament
 * quotes, primes and the acute accent used as one included).
 */
const QUOTES =
  '"\'`“”„‘’‚«»‹›「『＂＇‟‛〝❝❛' +
  '′″´';
/**
 * The closing quotes of each opening quote. An English “…” or ‘…’, a German „…“ or ‚…‘, a Swedish ”…”, French «…»,
 * Danish »…«, corner quotes 「…」 『…』, reversed ‟…” and ‛…’, double-prime 〝…〞, ornaments ❝…❞ and ❛…❜, primes ′…′
 * and ″…″, accents ´…´.
 */
const CLOSERS: Record<string, string> = {
  '"': '"', "'": "'", '`': '`', '“': '”“', '”': '”', '„': '“”',
  '‘': '’', '’': '’', '‚': '‘’', '«': '»', '»': '«',
  '‹': '›', '›': '‹', '「': '」', '『': '』', '＂': '＂', '＇': '＇',
  '‟': '”‟', '‛': '’‛', '〝': '〞〟', '❝': '❞', '❛': '❜',
  '′': '′', '″': '″', '´': '´',
};
/** Quotes written as a character reference or percent-encoded (`&quot;`, `&#34;`, `%22`): a quoted part is read to the same form. */
const ENCODED_QUOTE = '(?:&quot;|&apos;|&#0*3[49];|&#[xX]0*2[27];|%2[27])';
const ENCODED_QUOTE_AT = new RegExp(ENCODED_QUOTE, 'y');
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
/**
 * A separator: one of SEP_CHARS, or `:` or `=` percent-encoded (once or twice: `%3D`, `%253D`), as an HTML character
 * reference (with or without `;`, leading zeros, `x` or `X`), or as a `\x3d` / `=` escape; or the R assignment `<-`.
 */
const SEP = `(?:[${SEP_CHARS}]|%(?:25)?3[aAdD]|&#0*(?:58|61);?|&#[xX]0*3[aAdD];?|&(?:colon|equals);|\\\\x3[aAdD]|\\\\u003[aAdD]|<-)`;
/** A compound operator before a separator: `+=`, `?=`, `||=`, `!=`, `~=`, `^=`, `*=`, `.=`, `?:`. */
const OPERATOR = `(?:[+?!~^*|.]{1,2}(?=[${SEP_CHARS}]))`;
/** A quote after a key: a quote character, escaped or not, or its encoded form. */
const KEY_QUOTE = `(?:\\\\*(?:[${QUOTES}]|${ENCODED_QUOTE}))`;
/** An index after a key: `[]`, `[0]`, `%5B%5D` (a named one, `user[password]`, is a key of its own). */
const INDEX = `(?:\\[\\d{0,9}\\]|%5[bB]\\d{0,9}%5[dD])`;
/** White space, or a space percent-encoded. */
const BLANK = '(?:\\s|%20)';
/**
 * A key and a separator. The key: a run of key characters, optionally after `[`, `(` or `%5B` and before `]`, `)` or
 * `%5D` (`user[password]`), optionally quoted before or after that bracket (`config["password"]`), the quote escaped
 * or not (`\"password\":`) or encoded (`&quot;password&quot;:`, `%22password%22%3A`), then up to four indexes
 * (`password[]`, `user[password][0]`); the words just before it count too (see keyBefore). The separator: SEP after an
 * optional operator, repeated or followed by `>`/`|` (`:=`, `=>`, `==`, `: =`, `+=`, YAML `: >`), `(` before a quote
 * (`setPassword("…")`), or `,` before a quote (`map.put("password", "…")`, checked in strongPairs), white space around.
 * The match starts only at the start of a run of key characters, or right after a percent-encoded separator, whose
 * digits and letter are key characters (`a%3Dpass:x`, `q=a%3Dpassword%3Dx`), so each run is read at most twice:
 * linear time.
 */
const PAIR_HEAD = new RegExp(
  `(?:(?<!${KC})|(?<=%(?:25)?3[aAdD]))(?:(?<=%)5[bB])?(${KC}+)` +
    `((?:${KEY_QUOTE})?(?:[\\])]|%5[dD])?(?:${KEY_QUOTE})?(?:${INDEX}){0,4}${BLANK}*` +
    `(?:${OPERATOR}?${SEP}(?:[ \\t]*(?:${SEP}|[>|][+-]?\\d?))*|\\((?=[ \\t]*\\\\*[${QUOTES}])|,(?=[ \\t]*\\\\*[${QUOTES}]))${BLANK}*)`,
  'gu',
);
const ONE_KC = new RegExp(`^${KC}$`, 'u');
/** Longest word read before a key (a credential name is short: a longer word is not part of it). */
const WORD_MAX = 64;
/** Most blanks between the words of a key (`Api   Key`). */
const BLANKS_MAX = 4;

/**
 * The key that ends at `end` and starts at `start`, with up to two words before it when at most BLANKS_MAX spaces or
 * tabs separate them (`pass word`, `api key`, `secret key`, `mot de passe`); each such word is at most WORD_MAX
 * characters, so this reads a bounded part of the text.
 */
function keyBefore(text: string, start: number, end: number): string {
  let from = start;
  for (let words = 0; words < 2; words++) {
    let blank = from;
    while (blank > 0 && from - blank < BLANKS_MAX && (text[blank - 1] === ' ' || text[blank - 1] === '\t')) blank--;
    if (blank === from) break;
    let k = blank;
    while (k > 0 && blank - k < WORD_MAX + 1 && ONE_KC.test(codePointBefore(text, k))) k -= codePointBefore(text, k).length;
    if (k === blank || blank - k > WORD_MAX || (k > 0 && ONE_KC.test(codePointBefore(text, k)))) break;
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
 * it), optionally followed by `:` or `=` (`Bearer:`), is followed by the credential itself.
 */
const SCHEME_WORD =
  /(?:^|[^A-Za-z0-9_])(?:bearer|basic|token|negotiate|digest|ntlm|oauth|apikey|sharedkey(?:lite)?|hawk|dpop|gnap|privatetoken|ssws|scram-sha-(?:1|256)|aws4-hmac-sha256)[:=]?$/i;
/**
 * A plain word, never a credential: letters with at most a capital first (`expired`, `Next`, at most 15 of them, a
 * random token is longer) or a short version number (`2`, `2.0`), with a closing punctuation mark.
 */
const PLAIN_WORD = /^(?:[A-Za-z][a-z]{0,14}|\d{1,3}(?:\.\d{1,3}){0,3})[.,;:!?]?$/;

/** The last line read by lineEnd: a text, a start in it and the end of that start's line. */
let lastLine = { text: '', from: 0, end: -1 };

/**
 * End of the line that holds index `i` (the index of its `\r` or `\n`, or the end of the text). The last line read
 * is kept, so asking again from anywhere in it (one key after the other on a long line) does not read it again.
 */
function lineEnd(text: string, i: number): number {
  if (text === lastLine.text && i >= lastLine.from && i <= lastLine.end) return lastLine.end;
  let k = i;
  while (k < text.length && text[k] !== '\n' && text[k] !== '\r') k++;
  lastLine = { text, from: i, end: k };
  return k;
}

/** Start of the line that holds index `i`. */
function lineStart(text: string, i: number): number {
  let k = i;
  while (k > 0 && text[k - 1] !== '\n' && text[k - 1] !== '\r') k--;
  return k;
}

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

/**
 * End of the part quoted with an encoded quote at `i` (`&quot;a b&quot;`, `%22a%22`): after the same form further on
 * the line, else the end of the line; -1 when no encoded quote is at `i`.
 */
function encodedQuoteEnd(text: string, i: number): number {
  ENCODED_QUOTE_AT.lastIndex = i;
  const m = ENCODED_QUOTE_AT.exec(text);
  if (!m) return -1;
  const close = text.indexOf(m[0], i + m[0].length);
  if (close >= 0 && !/[\r\n]/.test(text.slice(i, close))) return close + m[0].length;
  return lineEnd(text, i + m[0].length);
}

/** The closing bracket of each opening bracket. */
const BRACKETS: Record<string, string> = { '[': ']', '(': ')', '{': '}' };
/** Longest bracketed value read whole (a longer one is read as a word, see valueEnd). */
const BRACKET_MAX = 512;

/**
 * End of the bracketed value opened at `open` (`["a", "b"]`, `(a b)`, `{"x": "y"}`): after its matching closing
 * bracket, plain quoted parts and escaped characters read as such; -1 when it is not closed on its line within
 * BRACKET_MAX characters.
 */
function bracketEnd(text: string, open: number): number {
  if (BRACKETS[text[open]] === undefined) return -1;
  const closers: string[] = [];
  const limit = Math.min(text.length, open + BRACKET_MAX);
  for (let i = open; i < limit; ) {
    const c = text[i];
    if (c === '\n' || c === '\r') return -1;
    if (BRACKETS[c] !== undefined) {
      closers.push(BRACKETS[c]);
      i++;
    } else if (c === ']' || c === ')' || c === '}') {
      if (closers.pop() !== c) return -1;
      i++;
      if (!closers.length) return i;
    } else if (c === '"' || c === "'" || c === '`') {
      i = quotedEnd(text, i, 0);
    } else {
      i += c === '\\' ? 2 : 1;
    }
  }
  return -1;
}

/** What may come before a quote inside a value: a literal prefix (`b"…"`, `u'…'`, `@"…"`) or calls (`String("…")`). */
const QUOTE_PREFIX = /^(?:[\p{L}\p{N}_.:]{0,64}\()*[\p{L}@$]{0,2}$/u;

/**
 * End of the value that starts at `start`: an optional YAML tag, anchor or list mark (`!secret `, `&anchor `, `- `),
 * then a bracketed value read to its matching bracket on the line (`["a", "b"]`, `(a b)`), and a word read to the
 * next white space (the word goes on after the bracket unless a delimiter follows). A quote opens a quoted part, read to its closing quote (spaces included), at the start of the word,
 * after a literal prefix or a call (QUOTE_PREFIX) or right after another quoted part; elsewhere it is a character of
 * the word (`abc"def`). An encoded quote opens one the same way (`&quot;a b&quot;`). After a quoted part the word goes
 * on unless a delimiter follows (`""abc`, `b"abc"`, `String("a b")` are one value; `"a","b"` is not), or the part is
 * empty and `>` is glued to more text (`“”>abc`). A leading delimiter is part of the value (`=,abc`). A scheme word
 * value takes the next word too (`token: Bearer abc`). `start` when there is no value.
 * Out of reach by nature: an unquoted value with a space (`password=correct horse` keeps `horse`), a value on the
 * next line that is not indented under its key (see blockEnd).
 */
function valueEnd(text: string, start: number): number {
  let i = start;
  const prefix = /(?:[!&][^\s]*[ \t]+|-[ \t]+)(?=\S)/y;
  prefix.lastIndex = i;
  if (prefix.test(text)) i = prefix.lastIndex;
  const wordStart = i;
  // Bracketed values read whole, one after the other (`[]{…}`); text glued after them goes on as a plain word.
  for (let close = bracketEnd(text, i); close > 0; close = bracketEnd(text, i)) {
    i = close;
    if (i >= text.length || AFTER_QUOTE_END.test(text[i])) return i;
  }
  let afterQuote = false;
  while (i < text.length && !/\s/u.test(text[i])) {
    // A credential element opened inside the word ends it (`x=1<auth>…`): the element rule reads that element.
    if (text[i] === '<' && i > wordStart && opensCredentialElement(text, i)) break;
    let slashes = 0;
    while (text[i + slashes] === '\\') slashes++;
    const canOpen = afterQuote || (i - wordStart <= 200 && QUOTE_PREFIX.test(text.slice(wordStart, i)));
    const encoded = canOpen && !slashes ? encodedQuoteEnd(text, i) : -1;
    const open = i + slashes;
    if (encoded >= 0 || (canOpen && CLOSERS[text[open]] !== undefined)) {
      i = encoded >= 0 ? encoded : quotedEnd(text, open, slashes);
      afterQuote = true;
      const emptyThenText = encoded < 0 && i === open + 2 && text[i] === '>' && /[^\s<]/u.test(text[i + 1] ?? ' ');
      if (emptyThenText) i++;
      else if (i >= text.length || AFTER_QUOTE_END.test(text[i])) break;
    } else {
      i += slashes || 1;
      afterQuote = false;
    }
  }
  i = schemeValueEnd(text, wordStart, i);
  return i === wordStart ? start : i;
}

/**
 * Whether `word` names a credential key by itself, written as a key: a bare name, a flag or a tag, letters only
 * (`password`, `--pw`, `<token>`, `DB_PASSWORD:`); a word with digits is more likely a value (`mypass123`).
 */
function keyWord(word: string): boolean {
  const core = word.replace(/^(?:--?|<\/?|\\*["'`])/, '').replace(/(?:["'`]|[>:=])+$/, '');
  return core.length <= WORD_MAX && /^\p{L}[\p{L}_.-]*$/u.test(core) && isCredentialKey(core);
}

/**
 * End of a value that is the word `text[start, end)`: past the next word too when the value ends with a scheme word,
 * and so on while the word taken ends with one (`Basic x.Bearer abc`). The next word may be on a later line, as for
 * redactSchemes, whose search would no longer see the scheme word once the value is replaced (`token: Bearer` then
 * the credential on the next line). The value is read without its trailing white space: an unclosed quoted value runs
 * to the line end, blanks included (`sid='Bearer ` then the credential on the next line). The next word is read whole,
 * quotes included (`token: Basic "a b"`). It is not taken when it is a credential key (`token: Bearer` then
 * `password x` on the next line: the rules read that pair), or, across a line end, a plain word (`Next paragraph`).
 * Each word is read once (linear time).
 */
function schemeValueEnd(text: string, start: number, end: number): number {
  let from = start;
  let to = end;
  while (to > from && SCHEME_WORD.test(text.slice(from, to).trimEnd())) {
    let next = to;
    while (next < text.length && /\s/u.test(text[next])) next++;
    if (next >= text.length) break;
    const after = wordEndBeforeElement(text, next);
    const word = text.slice(next, after);
    if (!SCHEME_WORD.test(word)) {
      // A key (`Bearer password=x`) or `is` (`token is x`, prose read by weakPairs) is not a credential.
      if (keyWord(word) || /^(?:is|was)$/.test(word)) break;
      if (/[\r\n]/.test(text.slice(to, next)) && PLAIN_WORD.test(word)) break;
    }
    from = next;
    to = after;
  }
  return to;
}

/**
 * End of a YAML-style block value that starts at `from`, on a line after its key (the key at `keyStart`): the lines
 * indented deeper than the key (`secrets:` then `  db: x`, a block scalar `password: |` then its lines, blank lines
 * inside included), or, when the first starts with `- `, the list items at the key's own indentation too. -1 when the
 * value is not such a block. Each line is read once.
 */
function blockEnd(text: string, keyStart: number, from: number): number {
  let first = from;
  while (first > 0 && (text[first - 1] === ' ' || text[first - 1] === '\t')) first--;
  if (first > 0 && text[first - 1] !== '\n' && text[first - 1] !== '\r') return -1;
  const keyColumn = keyStart - lineStart(text, keyStart);
  const isItem = (at: number) => text[at] === '-' && (text[at + 1] === ' ' || text[at + 1] === '\t');
  const list = isItem(from);
  const inside = (indent: number, at: number) => indent > keyColumn || (list && indent === keyColumn && isItem(at));
  if (!inside(from - first, from)) return -1;
  let end = lineEnd(text, from);
  let pos = end;
  while (pos < text.length) {
    let next = pos + (text[pos] === '\r' && text[pos + 1] === '\n' ? 2 : 1);
    const lineFrom = next;
    while (next < text.length && (text[next] === ' ' || text[next] === '\t')) next++;
    const to = lineEnd(text, next);
    if (to > next) {
      if (!inside(next - lineFrom, next)) break;
      end = to;
    }
    pos = to;
  }
  return end;
}

/** A credential element opened at an index, optionally after a quote (`<secret>`, `"<auth `). */
const OPEN_TAG_AT = new RegExp(`\\\\*["'\`]?<(?!redacted>)((?:${KC}+:)?${KC}+)[\\s>]`, 'uy');
function opensCredentialElement(text: string, i: number): boolean {
  OPEN_TAG_AT.lastIndex = i;
  const m = OPEN_TAG_AT.exec(text);
  // A name without digits (`<password>`, `<wsse:Password>`): `<Zq7xWtoken` is a value that starts with `<`.
  return m !== null && !/\d/.test(m[1]) && isCredentialKey(m[1]);
}

/** End of the word at `start` (wordEnd), before a credential element opened inside it (`bob","<secret>`). */
function wordEndBeforeElement(text: string, start: number): number {
  const end = wordEnd(text, start);
  for (let k = start + 1; k < end; k++) if (text[k] === '<' && opensCredentialElement(text, k)) return k;
  return end;
}

/**
 * What may stand between a credential key and its value in prose or on a command line: white space, a bar, a comma,
 * an arrow, a dash, `is`, `was`.
 */
const WEAK_SEP = /(?:[ \t]*(?:->|→|=>|[|,—–])[ \t]*|[ \t]+(?:(?:-|is|was)[ \t]+)?)(?=\S)/uy;
/** A separator of a strong pair right after a key (see PAIR_HEAD). */
const PAIR_SEP_AT = new RegExp(`(?:${KEY_QUOTE})?${BLANK}*${OPERATOR}?${SEP}`, 'uy');

/** Inner values read again per replaced value (see strongPairs). */
const INNER_MAX = 8;
/** A part of a value that is only opening punctuation (`{"`, `[{`, `(`): written as it is, it holds nothing. */
const OPENING_ONLY = /^[\s{[(\\"'`]*$/;
/** A part of a value, replaced unless it is only opening punctuation. */
const hidden = (part: string) => (OPENING_ONLY.test(part) ? part : R);
/** A whole number at the start of a value, ended by a delimiter (`12`, `12,` in compact JSON). */
const LEADING_NUMBER = /\d{1,7}(?=[\s,;&)}\]]|$)/y;

/**
 * End of the value of the credential pair whose key `key` starts at `keyStart` and whose separator `sep` ends at
 * `start`; `start` when there is none. A comment after the separator (`password: # x`) or a line end in it moves the
 * value to the lines below: a block indented under the key is read whole (blockEnd). A value that opens a credential
 * element is left to the element rule. When `outer`, a value that holds no secret is left as it is: a count under a
 * plural key (isCount), a Google resource name of two collections or more (`projects/p/secrets/s`). A value that is
 * itself a credential name followed by a prose value (`pw=pw x1y`) takes that value too.
 */
function pairValueEnd(text: string, key: string, keyStart: number, sep: string, start: number, outer: boolean): number {
  let from = start;
  let crossed = /[\r\n]/.test(sep);
  if (text[from] === '#' && /\s$/.test(sep)) {
    from = lineEnd(text, from);
    while (from < text.length && /\s/u.test(text[from])) from++;
    crossed = true;
  }
  if (crossed) {
    const block = blockEnd(text, keyStart, from);
    if (block > from) return schemeValueEnd(text, from, block);
    if (from !== start) return start;
  }
  if (opensCredentialElement(text, start)) return start;
  if (outer) {
    LEADING_NUMBER.lastIndex = start;
    const number = LEADING_NUMBER.exec(text);
    if (number && isCount(key, number[0])) return start;
  }
  let end = trailingProseKey(text, start, valueEnd(text, start));
  if (outer && end > start) {
    const word = text.slice(start, end).replace(/^\\*["'`]|\\*["'`]?[.,;]?$/g, '');
    if (isResourceName(word) && word.split('/').length >= 4) return start;
    if (keyWord(text.slice(start, end))) {
      WEAK_SEP.lastIndex = end;
      if (WEAK_SEP.test(text)) {
        const next = WEAK_SEP.lastIndex;
        const after = wordEnd(text, next);
        if (after > next && secretShaped(text.slice(next, after))) end = after;
      }
    }
  }
  return end;
}

/** The run of key characters that ends a word. */
const LAST_RUN = new RegExp(`(?<!${KC})${KC}+$`, 'u');

/**
 * End of the value `text[start, end)` without a credential key glued at its end that starts a prose pair of its own
 * (`api_key:[v0]["secret` then ` is "x"`): the key is then read by the prose rule. Only when that pair has a value to
 * hide (written like a secret, see secretShaped), so the cut never shows a part of the value for nothing.
 */
function trailingProseKey(text: string, start: number, end: number): number {
  // A `,` or `|` glued to the key is the separator of that pair (`password, x`).
  const keyEnd = end > start && /[,|]/.test(text[end - 1]) ? end - 1 : end;
  const run = LAST_RUN.exec(text.slice(start, keyEnd));
  if (!run || run.index === 0 || !keyWord(run[0])) return end;
  WEAK_SEP.lastIndex = keyEnd;
  if (!WEAK_SEP.test(text)) return end;
  const next = WEAK_SEP.lastIndex;
  // A scheme word and its credential after a blank (`(Basic x`) stay in the value (see schemeValueEnd).
  if (SCHEME_WORD.test(run[0]) && !text.slice(keyEnd, next).trim()) return end;
  const after = wordEnd(text, next);
  return after > next && secretShaped(text.slice(next, after)) ? start + run.index : end;
}

/** `(` and a quote just before a key: the key is the first argument of a call (`map.put("password", …)`). */
const CALL_BEFORE = /\(\s*\\*["'`]$/;

/**
 * Every `key=value` / `key: value` pair whose key names a credential, with its value replaced (see pairValueEnd). The
 * scan goes on inside a value, so a value that holds another credential pair never hides that pair's key from it: in
 * `auth: user=bob password=x y` the value of `auth` reads `user=bob`, and the inner pair, whose value goes past it, is
 * found there. The replaced part then runs to the end of the inner value, and is replaced whole, inner keys included:
 * a key read inside a value may be part of the secret (`password=Zq7xWpass:abc`), so nothing of a value is ever shown
 * that a value read whole would have hidden. The scan only moves forward. An inner value that starts inside the value
 * being replaced is read again from its start, so at most INNER_MAX of them are read per value; past that bound the
 * scan fails closed: the replaced part runs to the end of the text, unread (the end of the line would not do: a
 * separator may cross a line end, and so may a scheme word's credential). A `,` separator counts only after the first
 * argument of a call (`os.Setenv("TOKEN", "…")`), not in a list (`["password", "user"]`). Each part of the text is read
 * a bounded number of times, linear time.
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
    const key = keyBefore(text, keyStart, keyStart + m[1].length);
    // The scan goes on right after the separator: a later key is still seen.
    if (!isCredentialKey(key)) continue;
    if (/,(?:\s|%20)*$/.test(m[2]) && !CALL_BEFORE.test(text.slice(Math.max(0, keyStart - 16), keyStart))) continue;
    const start = PAIR_HEAD.lastIndex;
    if (keyStart < valueTo) {
      // A credential pair inside the value being replaced: the replaced part runs to the end of its value too.
      if (start < valueTo && ++reread > INNER_MAX) {
        // Past the bound, the scan fails closed: the value being replaced runs to the end of the text, unread.
        valueTo = text.length;
        break;
      }
      valueTo = Math.max(valueTo, pairValueEnd(text, key, keyStart, m[2], start, false));
      continue;
    }
    const end = pairValueEnd(text, key, keyStart, m[2], start, true);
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
 * The head of a named field: a `key` or `name` field whose value is a key (`name: DB_PASSWORD`, `"key":"password"`,
 * `name="password"`), or a Terraform `variable "password"` block.
 */
const FIELD_HEAD = new RegExp(
  `\\b(?:(?:key|name)(?:\\\\*["'])?\\s*[:=]\\s*\\\\*["']?((?:${KC}+:)?${KC}+)|(?:variable|output)\\s+"(${KC}+)")`,
  'giu',
);
/** The value of a named field (`value`, `val`, `default`, HTML `content`). */
const VALUE_FIELD = /\b(?:value|val|default|content)(?:\\*["'])?\s*[:=]\s*/giu;
/** How far a named field reaches after its name, and before it (its value written first). */
const FIELD_AFTER = 512;
const FIELD_BEFORE = 256;

/** End of the record that goes on at `from`: its first `}` or `>` outside a quoted part, at most `to`. */
function recordEnd(text: string, from: number, to: number): number {
  for (let i = from; i < to; ) {
    const c = text[i];
    if (c === '}' || c === '>') return i;
    i = c === '"' || c === "'" ? quotedEnd(text, i, 0) : i + 1;
  }
  return to;
}

/**
 * A key named by a sibling field: `key="password" value="…"` (.NET settings), `name: DB_PASSWORD` then `value: …`
 * (Kubernetes env), `{"name":"token","type":"string","value":"…"}`, `{"value":"…","name":"token"}`, an HTML
 * `<input name="password" … value="…">` or `<meta name="csrf-token" content="…">`, Terraform
 * `variable "password" { default = "…" }`. The value field is looked for in the same record: after the name, up to the
 * first `}` or `>`, the next named field or FIELD_AFTER characters; before it, from a `{` or `<` on the same line, after
 * the previous named field and at most FIELD_BEFORE characters back. Each record is read a bounded number of times.
 */
function namedPairs(text: string): string {
  const heads: Array<{ start: number; end: number; credential: boolean }> = [];
  FIELD_HEAD.lastIndex = 0;
  for (let m = FIELD_HEAD.exec(text); m; m = FIELD_HEAD.exec(text)) {
    heads.push({ start: m.index, end: FIELD_HEAD.lastIndex, credential: isCredentialKey(m[1] ?? m[2]) });
  }
  const spans: Array<[number, number]> = [];
  let done = 0;
  heads.forEach((head, n) => {
    if (!head.credential) return;
    const previousEnd = n > 0 ? heads[n - 1].end : 0;
    const nextStart = n + 1 < heads.length ? heads[n + 1].start : text.length;
    const to = recordEnd(text, head.end, Math.min(nextStart, head.end + FIELD_AFTER));
    let from = head.end;
    for (let k = head.start - 1; k >= Math.max(previousEnd, head.start - FIELD_BEFORE); k--) {
      if (text[k] === '\n' || text[k] === '\r') break;
      if (text[k] === '{' || text[k] === '<') {
        from = k;
        break;
      }
    }
    from = Math.max(from, done);
    const record = text.slice(from, to);
    VALUE_FIELD.lastIndex = 0;
    for (let v = VALUE_FIELD.exec(record); v; v = VALUE_FIELD.exec(record)) {
      const at = from + v.index;
      if (at >= head.start && at < head.end) continue;
      const start = from + VALUE_FIELD.lastIndex;
      const end = trailingProseKey(text, start, valueEnd(text, start));
      if (end === start || start < done) continue;
      spans.push([start, end]);
      done = end;
      VALUE_FIELD.lastIndex = end - from;
    }
  });
  let out = '';
  let last = 0;
  for (const [start, end] of spans) {
    out += text.slice(last, start) + R;
    last = end;
  }
  return out + text.slice(last);
}

/**
 * An XML or HTML element (`<password>…</password>`, `<wsse:Password Type="…">`): its name (with its namespace
 * prefix), its attributes and its text up to the next `<` that does not open a replaced value. In the opening tag,
 * where the prose rule may have replaced an attribute (`<secret <redacted> name="db">`), a replaced value ends the tag:
 * it may have taken the `>` (`<token bob>` becomes `<token <redacted>`), so what follows it is read as the element
 * text, the attributes after it included. A replaced value does not open an element: the search starts only at
 * another `<`, and an opening tag reads at most up to the next one (linear time).
 */
const ELEMENT = new RegExp(
  `<(?!redacted>)((?:${KC}+:)?${KC}+)((?:\\s(?:[^<>]|${R})*?)?)(?:>|(?<=${R}))((?:[^<]|${R})*)`,
  'gu',
);
/** An attribute that names the element's value (`<param name="password">`, `<entry key="token">`). */
const NAME_ATTRIBUTE = new RegExp(`(?:^|\\s)(?:name|key)\\s*=\\s*\\\\*["']?((?:${KC}+:)?${KC}+)`, 'u');
/** The closing tag of a label element, then the opening tag of the element that holds its value. */
const LABEL_THEN_VALUE = new RegExp(
  `</((?:${KC}+:)?${KC}+)\\s*>\\s*<((?:${KC}+:)?${KC}+)(?:\\s[^<>]*)?>`,
  'uy',
);
/** A label text that names a credential (`Password`, `API key`). */
const LABEL = /^\p{L}[\p{L} _.-]{0,40}$/u;
/** How far the closing tag of a credential element is looked for. */
const CLOSE_MAX = 512;

/** Index of the closing tag `</name>` within CLOSE_MAX characters of `from` (any case), or -1. */
function closingTag(text: string, name: string, from: number): number {
  const needle = `</${name.toLowerCase()}`;
  const window = text.slice(from, from + CLOSE_MAX + needle.length + 1).toLowerCase();
  for (let k = window.indexOf(needle); k >= 0; k = window.indexOf(needle, k + 1)) {
    const c = window[k + needle.length];
    if (c === '>' || (c !== undefined && /\s/u.test(c))) return from + k;
  }
  return -1;
}

/**
 * End of the text of an element that starts at `from` and stops at `stop` (a `<`): its closing tag when it comes
 * within CLOSE_MAX characters (child elements, `<![CDATA[…]]>` and a `<` inside the value included), else `stop`, or,
 * when the text ends with a scheme word then an opening quote (`token\n'`), the quoted credential after it.
 */
function elementTextEnd(text: string, name: string, from: number, stop: number): number {
  const close = closingTag(text, name, from);
  if (close >= 0) return close;
  let k = stop;
  while (k > from && /[\s"'`\u201C\u2018]/u.test(text[k - 1])) k--;
  if (k === stop || !SCHEME_WORD.test(text.slice(from, k))) return stop;
  while (k < stop && /\s/u.test(text[k])) k++;
  return k < stop ? Math.max(stop, schemeValueEnd(text, k, wordEnd(text, k))) : stop;
}

/**
 * Elements that hold a credential: one named like a credential (`<password>`, `<wsse:Password>`), or whose `name` or
 * `key` attribute does (`<param name="password">`), has its text replaced, up to its closing tag when it comes soon
 * (elementTextEnd); and an element whose text is a credential name (`<td>password</td>`, `<key>password</key>`,
 * `<dt>API key</dt>`) has the text of the element right after it replaced (`<td>…</td>`, `<string>…</string>`). This
 * rule runs after the pair rules, so that a pair inside the element keeps its whole value hidden, also one that starts
 * with `<` (`<auth>password: <x></auth>`); a value they replaced does not end the text
 * (`<password>pin=<redacted> x</password>`). Out of reach: an element without its closing tag whose text holds a `<`
 * (`<pw>b<x`): that `<` reads as the next tag.
 */
function elements(text: string): string {
  let out = '';
  let last = 0;
  ELEMENT.lastIndex = 0;
  for (let m = ELEMENT.exec(text); m; m = ELEMENT.exec(text)) {
    const [all, name, attributes, body] = m;
    const bodyStart = m.index + all.length - body.length;
    const bodyStop = bodyStart + body.length;
    let from = bodyStart;
    let to = -1;
    const named = NAME_ATTRIBUTE.exec(attributes);
    if (isCredentialKey(name) || (named !== null && isCredentialKey(named[1]))) {
      to = elementTextEnd(text, name, bodyStart, bodyStop);
    } else if (LABEL.test(body.trim()) && isCredentialKey(body.trim())) {
      LABEL_THEN_VALUE.lastIndex = bodyStop;
      const next = LABEL_THEN_VALUE.exec(text);
      if (next !== null && next[1].toLowerCase() === name.toLowerCase()) {
        from = LABEL_THEN_VALUE.lastIndex;
        let stop = from;
        while (stop < text.length && text[stop] !== '<') stop = text.startsWith(R, stop) ? stop + R.length : stop + 1;
        to = elementTextEnd(text, next[2], from, stop);
      }
    }
    if (to < 0 || !text.slice(from, to).trim()) continue;
    out += text.slice(last, from) + R;
    last = to;
    ELEMENT.lastIndex = to;
  }
  return out + text.slice(last);
}

/**
 * End of one word: a quoted string (escaped or not) read to its closing quote, and the text glued after it
 * (`"a b"x1`), else a run up to white space; with `max`, -1 when that run is longer.
 */
function wordEnd(text: string, start: number, max = Infinity): number {
  let slashes = 0;
  while (text[start + slashes] === '\\') slashes++;
  let i = start;
  if (CLOSERS[text[start + slashes]] !== undefined) {
    i = quotedEnd(text, start + slashes, slashes);
    if (i >= text.length || AFTER_QUOTE_END.test(text[i])) return i;
  }
  while (i < text.length && !/\s/u.test(text[i])) {
    if (i - start >= max) return -1;
    i++;
  }
  return i;
}

/**
 * A run of key characters (a CLI flag `--password` included: `-` is a key character). The search goes on from the end
 * of the previous run or value, so each run is read whole, once.
 */
const KEY_RUN = new RegExp(`${KC}+`, 'gu');
/** Punctuation that may close a sentence after a value (`password Zq7xW.`), read from the end of the word. */
const TRAILING_PUNCTUATION = /[.,;:!?)\]}]/;
/**
 * A word written like a secret: letters and digits mixed, mixed case after the first letter, or a symbol inside. Not
 * a date or timestamp, nor a Google resource name, bracketed or not (`[projects/p1/secrets/s]`).
 */
function secretShaped(word: string): boolean {
  let end = word.length;
  while (end > 0 && TRAILING_PUNCTUATION.test(word[end - 1])) end--;
  const w = word.slice(0, end);
  if (CLOSERS[w.replace(/^\\+/, '')[0]] !== undefined) return true;
  if (w.length < 4 || /^\d{4}-\d{2}-\d{2}/.test(w) || isResourceName(w.replace(/^[[(]/, ''))) return false;
  return (/\d/.test(w) && /\p{L}/u.test(w)) || /^.+\p{Lu}/u.test(w) && /\p{Ll}/u.test(w) || /[!@#$%^&*+=~|\\<>]/.test(w);
}

/** Longest prose value read as a word (a secret word is shorter; a longer run after a credential key is hidden whole). */
const PROSE_MAX = 256;

/**
 * End of the prose value `text[start, end)` without a credential key that starts a pair of its own after `,`, `;`,
 * `&` or `|`, or right after a value a pair rule replaced, opening brackets between (`x1,api_key "…"`, `x1,(pw -> x`,
 * `<redacted>,auth x`,
 * `<redacted>}Basic x`): the key is then read on its own. A key not followed by a separator stays in the value
 * (`a&session((x`). A quoted value is kept whole.
 */
function proseValueEnd(text: string, start: number, end: number): number {
  let slashes = 0;
  while (text[start + slashes] === '\\') slashes++;
  if (CLOSERS[text[start + slashes]] !== undefined) return end;
  const word = text.slice(start, end);
  const delimited = new RegExp(`(?:[,;&|]|(?<=${R})[)}\\]])[([{]{0,4}(${KC}+)`, 'gu');
  for (let d = delimited.exec(word); d; d = delimited.exec(word)) {
    const keyEnd = start + d.index + d[0].length;
    if (!keyWord(d[1])) continue;
    WEAK_SEP.lastIndex = keyEnd;
    PAIR_SEP_AT.lastIndex = keyEnd;
    if (WEAK_SEP.test(text) || PAIR_SEP_AT.test(text)) return start + d.index + d[0].length - d[1].length;
  }
  return end;
}


/**
 * A credential key followed by its value without `=` or `:`: a command-line flag (`--password x`, `--api-key x`:
 * the next word whatever it is), or prose (`password Zq7xW`, `password is Zq7xW`, `password -> Zq7xW`: the next word
 * when it is written like a secret, see secretShaped, so `password authentication failed` stays readable). A value
 * that ends with an authentication scheme word takes the word after it too (`--token Bearer Zq7xW`). A value ends
 * before a credential key that starts a pair of its own (proseValueEnd), and a value that opens a credential element
 * is left to the element rule (`token <secret> x`).
 * Out of reach: a secret made of lower-case letters only in prose (`password letmein`), a word between the key and
 * the value (`password for bob is x`, `password set to x`), a value on the next line (`password\nx`), single-letter
 * flags (`-p` is a port for psql and ssh, a password for mysql). A candidate value longer than PROSE_MAX is hidden
 * whole and read once, so each key costs at most PROSE_MAX characters: linear time.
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
    if (opensCredentialElement(text, start)) continue;
    let wordTo = wordEnd(text, start, PROSE_MAX);
    if (wordTo < 0) {
      wordTo = schemeValueEnd(text, start, wordEnd(text, start));
      out += text.slice(last, start) + R;
      last = KEY_RUN.lastIndex = wordTo;
      continue;
    }
    for (let k = start + 1; k < wordTo; k++) {
      if (text[k] === '<' && opensCredentialElement(text, k)) {
        wordTo = k;
        break;
      }
    }
    wordTo = trailingProseKey(text, start, proseValueEnd(text, start, wordTo));
    const flag = /^--?[^\s-]/.test(m[0]) && /^\s+$/.test(text.slice(KEY_RUN.lastIndex, start));
    if (wordTo === start || !(flag || secretShaped(text.slice(start, wordTo)))) continue;
    // A value that ends with a scheme word takes the credential after it (`--token Bearer abc`).
    const end = trailingProseKey(text, start, schemeValueEnd(text, start, wordTo));
    out += text.slice(last, start) + R;
    last = KEY_RUN.lastIndex = end;
  }
  return out + text.slice(last);
}

/**
 * A user and password given to a command-line flag (`curl -u bob:x`, `--user bob:x`, `--proxy-user bob:x`): the part
 * after the first `:` is replaced, unless both parts are numbers (`docker run -u 1000:1000`, a user and group id).
 * `sshpass -p x`: the word after `-p`.
 */
const USER_FLAG = /(?<![\w-])(?:(?:-u|-U|--user|--proxy-user|--basic-auth)(?:[ \t]+|=)(?!-)([^\s:@]+):(\S+)|sshpass[ \t]+-p[ \t]*)/gu;

function userFlags(text: string): string {
  let out = '';
  let last = 0;
  USER_FLAG.lastIndex = 0;
  for (let m = USER_FLAG.exec(text); m; m = USER_FLAG.exec(text)) {
    let start = USER_FLAG.lastIndex;
    let end = start;
    if (m[1] === undefined) {
      end = wordEnd(text, start);
    } else if (!(/^\d+$/.test(m[1]) && /^\d+$/.test(m[2]))) {
      start = end - m[2].length;
    }
    if (end === start) continue;
    out += text.slice(last, start) + R;
    last = USER_FLAG.lastIndex = end;
  }
  return out + text.slice(last);
}

/** Every credential pair of the text, with its value replaced (see the rules above). */
export function redactCredentialPairs(text: string): string {
  return elements(weakPairs(strongPairs(namedPairs(userFlags(text)))));
}

/** Auth-params (RFC 9110 §11.4): `name=value` or `name="value"`, separated by commas. */
const AUTH_PARAMS =
  '[\\w-]+[ \\t]*=[ \\t]*(?:"(?:[^"\\\\\\r\\n]|\\\\.)*"?|[^\\s,]*)(?:[ \\t]*,[ \\t]*[\\w-]+[ \\t]*=[ \\t]*(?:"(?:[^"\\\\\\r\\n]|\\\\.)*"?|[^\\s,]*))*';

/**
 * Credentials after an authentication scheme word, from the IANA HTTP Authentication Scheme Registry
 * (https://www.iana.org/assignments/http-authschemes/http-authschemes.xhtml: Basic, Bearer, Digest, DPoP, GNAP,
 * Negotiate, OAuth, PrivateToken, SCRAM-SHA-1, SCRAM-SHA-256) and in common use outside it (Token, NTLM, ApiKey,
 * SharedKey, Hawk, SSWS, AWS4-HMAC-SHA256): a quoted string, a list of `name=value` parameters (RFC 9110 §11.4
 * auth-params: `Hawk id="…", mac="…"`), or a token (`acct:signature` included). The word and the credential are
 * separated by white space, invisible characters, `%20` or `+` (`Bearer%20abc`), or, in a list, by a comma before a
 * quote (`"Bearer", "abc"`). A separator after the word was a pair, handled before.
 */
const SCHEME = new RegExp(
  '\\b(Bearer|Basic|Token|Negotiate|Digest|NTLM|OAuth|ApiKey|SharedKey(?:Lite)?|Hawk|DPoP|GNAP|PrivateToken|SSWS|' +
    'SCRAM-SHA-(?:1|256)|AWS4-HMAC-SHA256)((?:[\\s\\u200B-\\u200D\\u2060\\uFEFF+]|%20)+|["\'`]?[ \\t]*,[ \\t]*(?=["\']))(?![=:])' +
    `(?:"(?:[^"\\\\\\r\\n]|\\\\.)*"?|'(?:[^'\\\\\\r\\n]|\\\\.)*'?|${AUTH_PARAMS}|` +
    '[A-Za-z0-9._~+/=:-]+)',
  'gi',
);
/**
 * Schemes whose word is also an ordinary word, matched with their case and only on the credential form they use:
 * `AWS <access key id>:<signature>` (AWS signature version 2,
 * https://docs.aws.amazon.com/AmazonS3/latest/userguide/RESTAuthentication.html), `MAC kid="…", …` with any
 * parameters (OAuth 2.0 MAC tokens, https://datatracker.ietf.org/doc/html/draft-ietf-oauth-v2-http-mac-05; `Mac`
 * too), `Splunk <token>`
 * (https://docs.splunk.com/Documentation/Splunk/latest/Data/UsetheHTTPEventCollector) and `Key <key>`, the last two
 * only when the word is written like a secret.
 */
const OTHER_SCHEME = new RegExp(
  `\\b(?:AWS[ \\t]+[A-Za-z0-9._~+/=-]+:[A-Za-z0-9._~+/=-]+|(?:MAC|Mac)[ \\t]+${AUTH_PARAMS}|(Splunk|Key)[ \\t]+([A-Za-z0-9._~+/=-]+))`,
  'g',
);

/**
 * A credential that itself ends with a scheme word (`Bearer "Bearer` then the credential on the next line) takes the
 * word after it too, as a pair value does (see schemeValueEnd): the search goes on after it, so it would not be seen.
 * Only a credential written like one counts: a plain word or a version number after the scheme word is text
 * (`Bearer token expired`, `Hawk eye`, `OAuth 2.0 client`), and so is a scheme word in a list (`["Basic", "Bearer"]`).
 */
export function redactSchemes(text: string): string {
  let out = '';
  let last = 0;
  SCHEME.lastIndex = 0;
  for (let m = SCHEME.exec(text); m; m = SCHEME.exec(text)) {
    const credentialStart = m.index + m[1].length + m[2].length;
    const credential = text.slice(credentialStart, SCHEME.lastIndex);
    const list = m[2].includes(',');
    if (PLAIN_WORD.test(list ? credential.slice(1, -1) : credential)) {
      SCHEME.lastIndex = m.index + m[1].length;
      continue;
    }
    const end = schemeValueEnd(text, credentialStart, SCHEME.lastIndex);
    out += `${text.slice(last, m.index)}${m[1]}${list ? m[2] : ' '}${R}`;
    last = SCHEME.lastIndex = end;
  }
  out += text.slice(last);
  return out.replace(OTHER_SCHEME, (all: string, word?: string, credential?: string) => {
    if (word === undefined) return `${all.slice(0, all.search(/[ \t]/))} ${R}`;
    return secretShaped(credential ?? '') ? `${word} ${R}` : all;
  });
}
