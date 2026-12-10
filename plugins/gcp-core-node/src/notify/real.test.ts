import { createBackstageNotificationProvider, createSmtpNotificationProvider } from './real';

// A script URL a hostile provider could return (built so linters do not flag the test itself).
const SCRIPT_URL = ['java', 'script:alert(1)'].join('');

const msg = { to: ['alice@example.com', 'carol@example.com'], cc: ['bob@example.com'], subject: 'Licence reclaimed', text: 'Unused for 30 days.', link: 'https://backstage.example.com/gca', topic: 'gca.reclaim', severity: 'high' as const };

describe('smtp notifications', () => {
  it('sends through the injected transport with the link appended', async () => {
    const sent: any[] = [];
    const p = createSmtpNotificationProvider({ transport: { sendMail: async m => sent.push(m) }, from: 'backstage@example.com' });
    expect(await p.send(msg)).toEqual({ status: 'sent', provider: 'smtp' });
    expect(sent[0]).toEqual({
      from: 'backstage@example.com',
      to: ['alice@example.com', 'carol@example.com'],
      cc: ['bob@example.com'],
      subject: 'Licence reclaimed',
      text: 'Unused for 30 days.\n\nhttps://backstage.example.com/gca',
    });
  });

  it('normalises recipients: trimmed, lowercased, deduplicated, invalid ones dropped, cc without the to', async () => {
    const sent: any[] = [];
    const p = createSmtpNotificationProvider({ transport: { sendMail: async m => sent.push(m) }, from: 'b@example.com' });
    await p.send({ ...msg, to: [' Alice@Example.com', 'alice@example.com', 'not-an-email'], cc: ['ALICE@example.com', 'bob@example.com'] });
    expect(sent[0].to).toEqual(['alice@example.com']);
    expect(sent[0].cc).toEqual(['bob@example.com']);
  });

  it('never throws and never copies the server text', async () => {
    const p = createSmtpNotificationProvider({ transport: { sendMail: async () => Promise.reject(new Error('550 alice@example.com rejected')) }, from: 'x@example.com' });
    const r = await p.send(msg);
    expect(r).toEqual({ status: 'failed', provider: 'smtp', error: 'SMTP send failed' });
    expect(await p.send({ ...msg, to: [], cc: [] })).toEqual({ status: 'skipped', provider: 'smtp', reason: 'no-recipient' });
  });

  it('is skipped with reason no-recipient when every "to" address is refused by the e-mail check', async () => {
    const sendMail = jest.fn();
    const p = createSmtpNotificationProvider({ transport: { sendMail }, from: 'b@example.com' });
    expect(await p.send({ ...msg, to: ['not-an-email'], cc: ['bob@example.com'] })).toEqual({ status: 'skipped', provider: 'smtp', reason: 'no-recipient' });
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe('Backstage notifications', () => {
  const users = {
    findUsersByEmail: async (emails: string[]) =>
      [
        { metadata: { name: 'alice', namespace: 'default' }, spec: { profile: { email: 'alice@example.com' } } },
        { metadata: { name: 'bob', namespace: 'corp' }, spec: { profile: { email: 'bob@example.com' } } },
      ].filter(u => emails.includes(u.spec.profile.email)),
  };

  it('counts recipients without a catalog user', async () => {
    const p = createBackstageNotificationProvider({
      sink: () => ({ send: async () => undefined }),
      users: { findUsersByEmail: async () => [{ metadata: { name: 'alice' }, spec: { profile: { email: 'alice@example.com' } } }] },
    });
    expect(await p.send(msg)).toEqual({ status: 'sent', provider: 'backstage-notifications', unmatchedRecipients: 2 });
  });

  it('maps e-mails to user entities and sends one notification', async () => {
    const sent: any[] = [];
    const p = createBackstageNotificationProvider({ sink: () => ({ send: async o => void sent.push(o) }), users });
    expect(await p.send(msg)).toEqual({ status: 'sent', provider: 'backstage-notifications', unmatchedRecipients: 1 });
    expect(sent[0]).toEqual({
      recipients: { type: 'entity', entityRef: ['user:corp/bob', 'user:default/alice'] },
      payload: { title: 'Licence reclaimed', description: 'Unused for 30 days.', link: 'https://backstage.example.com/gca', severity: 'high', topic: 'gca.reclaim' },
    });
  });

  it('an e-mail claimed by several User entities reaches none of them (counted unmatched)', async () => {
    const sent: any[] = [];
    const p = createBackstageNotificationProvider({
      sink: () => ({ send: async o => void sent.push(o) }),
      users: {
        findUsersByEmail: async () => [
          { metadata: { name: 'alice' }, spec: { profile: { email: 'alice@example.com' } } },
          { metadata: { name: 'impostor' }, spec: { profile: { email: 'Alice@Example.com' } } },
          { metadata: { name: 'bob' }, spec: { profile: { email: 'bob@example.com' } } },
          { metadata: { name: 'stray' }, spec: { profile: { email: 'not-asked@example.com' } } },
        ],
      },
    });
    expect(await p.send({ ...msg, to: ['alice@example.com', 'bob@example.com'], cc: [] })).toEqual({
      status: 'sent',
      provider: 'backstage-notifications',
      unmatchedRecipients: 1,
    });
    expect(sent[0].recipients.entityRef).toEqual(['user:default/bob']);
  });

  it('is failed before the sink is attached, skipped when nobody is in the catalog', async () => {
    expect((await createBackstageNotificationProvider({ sink: () => undefined, users }).send(msg)).status).toBe('failed');
    const p = createBackstageNotificationProvider({ sink: () => ({ send: async () => {} }), users });
    expect(await p.send({ ...msg, to: ['nobody@example.com'], cc: [] })).toEqual({ status: 'skipped', provider: 'backstage-notifications', reason: 'no-recipient' });
  });

  it('is skipped with reason no-recipient when no address passes the e-mail check', async () => {
    const send = jest.fn();
    const p = createBackstageNotificationProvider({ sink: () => ({ send }), users });
    expect(await p.send({ ...msg, to: ['not-an-email'], cc: [] })).toEqual({ status: 'skipped', provider: 'backstage-notifications', reason: 'no-recipient' });
    expect(send).not.toHaveBeenCalled();
  });
});

describe('notification links', () => {
  it('only an https link reaches the mail or the Backstage notification', async () => {
    const mails: any[] = [];
    const smtp = createSmtpNotificationProvider({ transport: { sendMail: async m => void mails.push(m) }, from: 'b@example.com' });
    await smtp.send({ to: ['a@example.com'], subject: 's', text: 't', link: SCRIPT_URL });
    await smtp.send({ to: ['a@example.com'], subject: 's', text: 't', link: 'https://backstage.example.com/x' });
    expect(mails.map(m => m.text)).toEqual(['t', 't\n\nhttps://backstage.example.com/x']);
    const sent: any[] = [];
    const bs = createBackstageNotificationProvider({
      sink: () => ({ send: async o => void sent.push(o) }),
      users: { findUsersByEmail: async () => [{ metadata: { name: 'a' }, spec: { profile: { email: 'a@example.com' } } }] },
    });
    await bs.send({ to: ['a@example.com'], subject: 's', text: 't', link: 'data:text/html,x' });
    expect(sent[0].payload.link).toBeUndefined();
  });
});


// #39: a recipient dropped because it is outside the suite's format is logged once (redacted), never silently.
describe('notifications: recipients outside the suite format', () => {
  it('smtp: the address is dropped and logged once, blank entries are not logged', async () => {
    const logger = { warn: jest.fn() };
    const sent: any[] = [];
    const p = createSmtpNotificationProvider({ transport: { sendMail: async m => sent.push(m) }, from: 'b@example.com', logger });
    await p.send({ ...msg, to: ['alice@example.com', 'john-@example.com', ' '], cc: [] });
    await p.send({ ...msg, to: ['alice@example.com', 'John-@example.com'], cc: [] });
    expect(sent[0].to).toEqual(['alice@example.com']);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/outside the suite's e-mail format/), { source: 'notifications', email: 'john-@example.com' });
  });

  it('backstage-notifications: the address is dropped and logged once', async () => {
    const logger = { warn: jest.fn() };
    const p = createBackstageNotificationProvider({
      sink: () => ({ send: async () => undefined }),
      users: { findUsersByEmail: async () => [{ metadata: { name: 'alice' }, spec: { profile: { email: 'alice@example.com' } } }] },
      logger,
    });
    await p.send({ ...msg, to: ['alice@example.com', 'x+@example.com'], cc: ['x+@example.com'] });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(expect.any(String), { source: 'notifications', email: 'x+@example.com' });
  });

  it('a display-name recipient is dropped and logged as a marker, never with the name', async () => {
    const logger = { warn: jest.fn() };
    const p = createSmtpNotificationProvider({ transport: { sendMail: async () => undefined }, from: 'b@example.com', logger });
    await p.send({ ...msg, to: ['alice@example.com', 'Jane Doe <jane@example.com>', 'a@b@example.com'], cc: [] });
    expect(logger.warn.mock.calls).toEqual([[expect.any(String), { source: 'notifications', email: '<not an address>' }]]);
  });
});
