/* eslint jest/expect-expect: ["warn", { "assertFunctionNames": ["expect", "hides", "keeps"] }] */
import { isCredentialKey } from './credentialPairs';
import { redactText, redactValue } from './index';

/**
 * Follow-up of the credential-pair rules (#46): more pair shapes whose value must not show, and ordinary log text that
 * must stay as it is. Each class has its leak cases (the value hidden) and its readable cases (the text unchanged, or
 * an exact output), so that a rule widened for the first cannot over-redact the second unseen.
 */
const S = 'Zq7xW';
const K = 'Kk9v';
const NEVER = /Zq7xW|Kk9v/;

const hides = (text: string) => expect([text, redactText(text)].join(' => ')).not.toMatch(new RegExp(`=> .*(?:${NEVER.source})`, 's'));
const keeps = (text: string) => expect(redactText(text)).toBe(text);

describe('a quoted key inside brackets or a call', () => {
  it.each([
    `config["password"] = "${S}"`,
    `os.environ['DB_PASSWORD'] = '${S}'`,
    `$_POST['password'] = '${S} ${K}'`,
    `map.put("password", "${S}")`,
    `os.Setenv("TOKEN", "${S} ${K}")`,
    `("password", "${S}")`,
    `headers.set('x-api-key', '${S}')`,
  ])('%j hides the value', text => hides(text));

  it.each([
    'required: ["password", "username"]',
    'map.put("name", "bob")',
    'os.Setenv("REGION", "eu")',
    'config["region"] = "eu"',
    'fields ("password", count) checked',
  ])('%j stays as it is', text => keeps(text));
});

describe('array and indexed keys', () => {
  it.each([
    `password[]=${S}`,
    `tokens[]=${S}&tokens[]=${K}`,
    `password[0]=${S}`,
    `user[password][]=${S}`,
    `password%5B%5D=${S}`,
    `user%5Bpassword%5D%5B0%5D=${S}`,
  ])('%j hides the value', text => hides(text));

  it.each(['items[0]=bob', 'ids[]=3&ids[]=4', 'user[name]=bob'])('%j stays as it is', text => keeps(text));
});

describe('compound assignment and comparison operators', () => {
  it.each([
    `password+=${S}`,
    `PASSWORD ?= ${S}`,
    `password ||= ${S}`,
    `password != ${S}`,
    `password ~= ${S}`,
    `password <- "${S}"`,
    `password ?: ${S}`,
    `password ^= ${S}`,
    `password *= ${S}`,
    `password+=+${S}`,
  ])('%j hides the value', text => hides(text));

  it.each(['count += 1', 'a != b', 'x <- 3', 'retries ?= 2'])('%j stays as it is', text => keeps(text));
});

describe('container values: brackets, YAML blocks, anchors and comments', () => {
  it.each([
    `"passwords": ["${S}", "${K}"]`,
    `password = [ "${S}" ]`,
    `password=["${S} ${K}"]`,
    `password=(${S} ${K})`,
    `secret: { ${S} }`,
    `{"password": {"x": "${S}"}}`,
    `{"auth": {"password": {"x": "${S}"}}}`,
    `password: {"value": "${S}"}`,
    `secrets: {"a": "${S}", "b": "${K}"} next`,
    `passwords:\n  - ${S}\n  - ${K}`,
    `passwords:\n- ${S}\n- ${K}`,
    `password: |\n  ${S}\n  ${K}`,
    `password: >-\n  ${S}\n\n  ${K}`,
    `  password: |\n    ${S}\n    ${K}\n  user: bob`,
    `password: &anchor ${S}`,
    `password: # comment\n  ${S}`,
    `secrets:\n  db: ${S}\n  api: ${K}`,
  ])('%j hides the value', text => hides(text));

  it.each([
    ['"names": ["a", "b"]', '"names": ["a", "b"]'],
    ['{"user": {"x": "y"}}', '{"user": {"x": "y"}}'],
    [`passwords:\n  - ${S}\nnext: b`, 'passwords:\n  <redacted>\nnext: b'],
    [`password: |\n  ${S}\nuser: bob`, 'password: |\n  <redacted>\nuser: bob'],
    [`  password: |\n    ${S}\n  user: bob`, '  password: |\n    <redacted>\n  user: bob'],
    [`{"password": {"x": "${S}"}, "user": "bob"}`, '{"password": <redacted>, "user": "bob"}'],
    [`password=(${S}) for bob`, 'password=<redacted> for bob'],
  ])('the container ends the value: %j becomes %j', (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });
});

describe('markup: namespaced names, CDATA, child elements, name attributes, label and value cells', () => {
  it.each([
    `<wsse:Password>${S}</wsse:Password>`,
    `<wsse:Password Type="PasswordText">${S}</wsse:Password>`,
    `<ns:password>${S}</ns:password>`,
    `<password><![CDATA[${S} ${K}]]></password>`,
    `<password><![CDATA[a<${S}]]></password>`,
    `<password><value>${S}</value></password>`,
    `<password>ab<${S}</password>`,
    `<param name="password">${S}</param>`,
    `<entry key="password">${S}</entry>`,
    `<string name="api_key">${S}</string>`,
    `<td>password</td><td>${S}</td>`,
    `<th>Password</th> <td>${S}</td>`,
    `<key>password</key>\n<string>${S}</string>`,
    `<dt>API key</dt><dd>${S}</dd>`,
  ])('%j hides the value', text => hides(text));

  it.each([
    '<param name="region">eu</param>',
    '<td>user</td><td>bob</td>',
    '<ns:name>bob</ns:name>',
    '<key>region</key><string>eu</string>',
    '<password/> <name>bob</name>',
    '<b>password</b> reset for bob',
  ])('%j stays as it is', text => keeps(text));

  it.each([
    [`<password><value>${S}</value></password> <user>bob</user>`, '<password><redacted></password> <user>bob</user>'],
    [`<td>password</td><td>${S}</td><td>bob</td>`, '<td>password</td><td><redacted></td><td>bob</td>'],
  ])('the element ends at its closing tag: %j becomes %j', (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });
});

describe('named fields: other fields between, the other order, markup attributes, Terraform', () => {
  it.each([
    `{"name":"password","type":"string","value":"${S}"}`,
    `{"value":"${S}","name":"password"}`,
    `<input name="password" type="text" value="${S}">`,
    `name=password; value=${S}`,
    `{"key":"password","val":"${S}"}`,
    `variable "password" { default = "${S}" }`,
    `variable "db_password" {\n  type = string\n  default = "${S}"\n}`,
    `- name: DB_PASSWORD\n  value: ${S}`,
  ])('%j hides the value', text => hides(text));

  it.each([
    '{"name":"region","type":"string","value":"eu"}',
    '{"value":"eu","name":"region"}',
    '<input name="user" type="text" value="bob">',
    'variable "region" { default = "eu" }',
    '{"name":"password","type":"string","required":true}',
  ])('%j stays as it is', text => keeps(text));

  it('a named credential field does not take the value of the next field', () => {
    expect(redactText(`- name: DB_PASSWORD\n  value: ${S}\n- name: REGION\n  value: eu`)).toBe(
      '- name: DB_PASSWORD\n  value: <redacted>\n- name: REGION\n  value: eu',
    );
    expect(redactText(`[{"name":"region","value":"eu"},{"value":"${S}","name":"token"}]`)).toBe(
      '[{"name":"region","value":"eu"},{"value":<redacted>,"name":"token"}]',
    );
  });
});

describe('encoded separators and quotes, more quote characters', () => {
  it.each([
    `password&#X3D;${S}`,
    `password&#061;${S}`,
    `password&#x003d;${S}`,
    `password&#61${S}`,
    `password\\x3d${S}`,
    `password\\u003d${S}`,
    `password%253D${S}`,
    `x=a%253Dpassword%253D${S}`,
    `a%3D%5Bpin%5D=${S}`,
    `password%20=%20${S}`,
    `%22password%22%3A%22${S}%22`,
    `&quot;password&quot;:&quot;${S} ${K}&quot;`,
    `&#34;password&#34;:&#34;${S} ${K}&#34;`,
    `password=′${S} ${K}′`,
    `password=´${S} ${K}´`,
    `password=‟${S} ${K}”`,
    `password=‛${S} ${K}’`,
    `password=〝${S} ${K}〞`,
    `password=❝${S} ${K}❞`,
  ])('%j hides the value', text => hides(text));

  it.each(['a&#61;b', 'x%3Dy', 'note: ′quoted′', '&quot;user&quot;:&quot;bob smith&quot;', 'q=a%253Db'])(
    '%j stays as it is',
    text => keeps(text),
  );
});

describe('authentication schemes: encoded or invisible blank, a list, more schemes, a quoted word in a pair', () => {
  it.each([
    `Bearer%20${S}`,
    `Bearer+${S}`,
    `"Bearer", "${S}"`,
    `Bearer\u200B${S}`,
    `AWS AKIDEXAMPLE:${S}`,
    `Mac id="${S}", ts="1", mac="${K}"`,
    `MAC kid="${S}", ts="1", mac="${K}"`,
    `Key ${S}9`,
    `Splunk ${S}`,
    `token: Basic "${S} ${K}"`,
    `token=Bearer Bearer ${S}`,
    `secret = Bearer: ${S}`,
    `token: Bearer\n"a ${S}"`,
    `Bearer abcdefghijklmnopqrstuvwxyz`.replace('abcdefghijklmnopqrstuvwxyz', `${S.toLowerCase()}abcdefghijklmnop`),
  ])('%j hides the value', text => {
    expect(redactText(text)).not.toMatch(/Zq7xW|zq7xw|Kk9v/);
  });

  it.each([
    'Basic plan',
    'Bearer token expired',
    'Bearer token is invalid for user bob',
    'Hawk eye',
    'ApiKey missing',
    'Expected OAuth 2 access token',
    'OAuth 2.0 client not found',
    'AWS region eu-west-1',
    'Mac address 00:11:22:33:44:55',
    'Key rotated',
    'Splunk index main',
    'schemes: ["Basic", "Bearer"]',
  ])('%j stays as it is', text => keeps(text));

  it('a scheme word value does not take the first word of the next paragraph', () => {
    expect(redactText('token: Bearer\n\n\nNext paragraph')).toBe('token: <redacted>\n\n\nNext paragraph');
  });
});

describe('key shapes: credential word first, version suffixes, more names', () => {
  const LEAK_KEYS = ['TOKEN_GITHUB', 'PASSWORD_DB', 'API_KEY_PROD', 'token_prod', 'password_for_db', 'SECRET_KEY_BASE',
    'token_v2', 'api_key_v2', 'password_2fa', 'id_token_hint', 'code_verifier', 'oauth_verifier', 'consumer_key', 'app_key',
    'privkey', 'priv_key', 'skey', 'PAT', 'GH_PAT', 'mnemonic', 'seed_phrase', 'Api   Key', 'mdp'];
  it.each(LEAK_KEYS)('%s=… hides the value, in text and in a value', key => {
    hides(`${key}=${S}`);
    hides(`${key}: ${S}`);
    expect(redactValue({ [key]: S })).toEqual({ [key]: '<redacted>' });
  });

  const NOT_KEYS = ['TOKEN_TTL', 'token_url', 'tokenUrl', 'password_policy', 'secret_name', 'session_timeout', 'token_expiry',
    'api_key_name', 'password_length', 'max_tokens', 'total_tokens', 'tokenizer', 'secret_version', 'auth_provider',
    'token_endpoint', 'token_type', 'sessionCount', 'password_min_length', 'lowpass', 'highpass',
    'visas'];
  it.each(NOT_KEYS)('%s is not a credential key', key => {
    expect(isCredentialKey(key)).toBe(false);
  });

  it.each([
    'TOKEN_TTL=3600',
    'password_policy=strict',
    'session_timeout=30',
    'api_key_name: ci',
    'max_tokens: 100',
    'token_type: Bearer',
    'lowpass: 20Hz',
    'visas: 3',
  ])('%j stays as it is', text => keeps(text));
});

describe('command lines: user and password flags', () => {
  it.each([
    `curl -u bob:${S} https://example.com`,
    `curl --user bob:${S}`,
    `curl --proxy-user bob:${S} x`,
    `sshpass -p ${S} ssh host`,
    `sshpass -p'${S} ${K}' ssh host`,
  ])('%j hides the value', text => hides(text));

  it.each([
    'curl -u bob https://example.com',
    'docker run --user 1000:1000 img',
    'docker run -u 1000:1000 img',
    'docker run -u root img',
    'grep -p x',
  ])('%j stays as it is', text => keeps(text));
});

describe('a value never swallows the next credential key', () => {
  it.each([
    `secret -> x1,api_key "${S}"`,
    `sid=>credential= ""}Basics ${S}`,
    `sid=>TOKEN: "",auth ${S}`,
    `token=>apikey: ""}session ${S}`,
    `a%3Dpw=pw ${S}`,
    `token ="pw": "",pw ${S}`,
    `password token ${S}`,
    `api_key = {a }["token is “${S}"`,
    `pw: {"a": "b"}'"password, ${S}`,
    `--sid x1,(password ->  ${S}" }`,
    `{api_key, “1”--session, '${S}"`,
    `pass|\\"apass:abcx.session=>'<api_key is \\"${S}";`,
    `password:(Bearer&x=1<auth>DB_PASSWORD=>[ ${S}}`,
    `["DB_PASSWORD=><${S}authorization (1 staple"`,
    `token = Bearer bob","<secret> ${S}`,
  ])('%j hides the value', text => hides(text));

  it.each([
    ['auth: {"a": "b"}, "password, then retry"', 'auth: <redacted>, "password, then retry"'],
    ['token=["x"]password is required', 'token=<redacted> is required'],
    ['pw: x1,(password -> reset', 'pw: <redacted> -> reset'],
    ['--token (Basic', '--token <redacted>'],
  ])('a key glued at the end of a value, without a secret after it, stays in the value: %j becomes %j', (text, out) => {
    expect(redactText(text)).toBe(out);
  });
});

describe('a scheme word at a line end before a credential key, an element, or a quoted credential', () => {
  it.each([
    `token: Bearer\npassword ${S}`,
    `auth=Basic\n--password ${S}`,
    `pw:Basic\npw ${S}`,
    `sid='Bearer \npw ${S}`,
    `pw 'token \npw ${S}`,
    `sid='Bearer \n--pw ${S}`,
    `pw "Bearer \npin\t${S}`,
    `pin|"Bearer \n<token>\n${S}`,
    `token: Bearer\npassword: ${S}`,
    `pass: \n\tsession, x.Bearer\n${S} x`,
  ])('%j hides the value', text => hides(text));
});

describe('a pair value that opens a credential element', () => {
  it.each([
    `password:\n<secret>\n  ${S}\n</secret>`,
    `pw:<auth> ${S}`,
    `token <secret> ${S}`,
    `sid=<.Basic> ${S}`,
    `pin=<pin.>\n${S}`,
    `pw: <secret >${S}`,
    `token "<secret>" ${S}`,
  ])('%j hides the value', text => hides(text));
});

describe('a credential element whose text ends with a scheme word', () => {
  it.each([
    `<pw a="1" b="2">token\n'<${S}`,
    `<secret ""Bearer\n"<${S}`,
    `<pw q7xW token\n'<${S}`,
    `<pw>token\n'<${S}`,
  ])('%j hides the value', text => hides(text));
});

describe('an empty quoted value glued to more text', () => {
  it.each([`pin=“”>${S}`, `apikey=“”>${S}`, `pin="">${S}`])('%j hides the value', text => hides(text));

  it.each([
    '{"pin":"","user":"bob"}',
    '<input pin=""> <b>x</b>',
  ])('an empty value followed by a delimiter holds nothing: %j stays as it is', text => keeps(text));
});

describe('ordinary log text that holds no secret stays readable', () => {
  it.each([
    'KMS key: projects/p/locations/l/keyRings/r/cryptoKeys/k',
    'secret: projects/p1/secrets/db-1',
    '"secret": "projects/p1/secrets/db-1/versions/3"',
    'Secret [projects/p1/secrets/s] not found',
    'max_tokens: 100',
    'prompt_tokens=12',
    'sessions: 3 active',
    'backup codes: 10 remaining',
    '{"usage":{"prompt_tokens":12,"completion_tokens":40}}',
  ])('%j stays as it is', text => keeps(text));

  it.each([
    `password: aa/${S}`,
    `secret: projects/${S}`,
    `backup codes: 12345678`,
    `recovery_codes=123456`,
    `pins: 1234`,
  ])('a value that only looks like a resource name or a count is still hidden: %j', text => {
    expect(redactText(text)).not.toMatch(/Zq7xW|12345678|123456|1234/);
  });

  it('redactValue keeps a count under a plural credential key, and hides a string there', () => {
    expect(redactValue({ prompt_tokens: 12, sessions: 3, tokens: 'abc' })).toEqual({
      prompt_tokens: 12,
      sessions: 3,
      tokens: '<redacted>',
    });
  });
});

describe('cost bounds', () => {
  const timed = (fn: () => void) => {
    fn();
    const start = performance.now();
    fn();
    return performance.now() - start;
  };

  it('redactValue: a long object key is not read by the key check, its value is hidden (fails closed)', () => {
    const key = `${'1'.repeat(100_000)}a`;
    let out: unknown;
    expect(timed(() => (out = redactValue({ [key]: 'x', ok: 'y' })))).toBeLessThan(100);
    expect(out).toEqual({ [key]: '<redacted>', ok: 'y' });
  });

  it.each([
    ['a key of a long digit run', `${'1'.repeat(4095)}a=x`],
    ['prose keys each followed by a comma', 'pw,́'.repeat(1024)],
    ['prose keys each followed by a comma, no mark', 'pw,'.repeat(1365)],
    ['keys whose value is a scheme word', 'token = '.repeat(512)],
    ['keys each followed by a comment', 'password: # '.repeat(341)],
    ['keys glued after quoted values', 'pw "a"token '.repeat(341)],
  ])('%s: under 15 ms at 4096 characters', (_name, text) => {
    expect(timed(() => redactText(text))).toBeLessThan(15);
  });

  it('isCredentialKey on a 100,000-character key of digits stays linear', () => {
    expect(timed(() => isCredentialKey(`pw${'1'.repeat(100_000)}x`))).toBeLessThan(50);
  });
});
