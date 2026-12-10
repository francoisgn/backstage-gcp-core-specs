import { ConfigReader } from '@backstage/config';
import { mockServices } from '@backstage/backend-test-utils';
import type { AuditEntry } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { attachGcpCoreNotificationService, createGcpCoreService } from './index';
import type { GcpGitOpsProvider } from '../gitops';
import type { AuditLog } from '../helpers/audit';

const memoryAudit = () => {
  const rows: AuditEntry[] = [];
  const audit = { append: async (e: AuditEntry) => void rows.push(e) } as unknown as AuditLog;
  return { rows, audit };
};
const itsmInput = { plugin: 'p', action: 'a', actorEmail: 'u@example.com', projectId: 'demo-a', summary: 's', details: {} };
const message = { to: ['a@example.com'], subject: 's', text: 't' };
const users = { findUsersByEmail: async () => [{ metadata: { name: 'alice' }, spec: { profile: { email: 'a@example.com' } } }] };

function build(gcpCore: object, overrides: object = {}) {
  const logger = mockServices.logger.mock();
  const { rows, audit } = memoryAudit();
  const core = createGcpCoreService({ config: new ConfigReader({ gcpCore }), logger, overrides: { audit, ...overrides } as any });
  return { core, logger, rows };
}

describe('shadow mode holds back every external write', () => {
  it('smtp: nothing is mailed, the skip is logged and audited', async () => {
    const sendMail = jest.fn();
    const { core, logger, rows } = build({ notifications: { mode: 'smtp', smtp: { from: 'b@example.com' } } }, { smtpTransport: { sendMail } });
    expect(await core.notifications.send(message)).toEqual({ status: 'skipped', provider: 'smtp', reason: 'shadow' });
    expect(sendMail).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith('Write skipped (shadow mode)', expect.anything());
    expect(rows[0]).toMatchObject({ dryRun: true, details: expect.objectContaining({ outcome: 'shadow_skip' }) });
  });

  it('backstage-notifications: the attached service is not called', async () => {
    const { core } = build({ notifications: { mode: 'backstage-notifications' } }, { catalogUsers: users });
    const send = jest.fn();
    attachGcpCoreNotificationService(core, { send });
    expect(await core.notifications.send(message)).toEqual({ status: 'skipped', provider: 'backstage-notifications', reason: 'shadow' });
    expect(send).not.toHaveBeenCalled();
  });

  it('an ITSM override is wrapped too, and the skip is audited', async () => {
    const recordEvent = jest.fn();
    const { core, rows } = build({}, { itsm: { id: 'in-house', recordEvent } });
    expect(await core.itsm.recordEvent(itsmInput)).toEqual({ status: 'skipped' });
    expect(recordEvent).not.toHaveBeenCalled();
    expect(rows[0]).toMatchObject({ actor: 'u@example.com', dryRun: true });
  });

  it('a notification override is wrapped too', async () => {
    const send = jest.fn();
    const { core } = build({}, { notifications: { id: 'in-house', send } });
    expect(await core.notifications.send(message)).toEqual({ status: 'skipped', provider: 'in-house', reason: 'shadow' });
    expect(send).not.toHaveBeenCalled();
  });

  it('a GitOps override is planned from its reads and never asked to write', async () => {
    const openChangeRequest = jest.fn();
    const gitops = { id: 'in-house', readFile: async () => 'a = 1\n', openChangeRequest } as unknown as GcpGitOpsProvider;
    const { core, rows } = build({}, { gitops });
    const result = await core.gitops.openChangeRequest({
      repository: 'g/r',
      branch: 'b',
      title: 't',
      description: 'd',
      actorEmail: 'u@example.com',
      mutations: [{ path: 'x.tf', apply: () => 'a = 2\n' }],
    });
    expect(result).toEqual({ status: 'shadow_skip', files: [{ path: 'x.tf', before: 'a = 1\n', after: 'a = 2\n' }] });
    expect(openChangeRequest).not.toHaveBeenCalled();
    expect(rows[0]).toMatchObject({ action: 'gcpcore.gitops.change_request.open', dryRun: true });
  });

  it('out of shadow mode the write runs and is audited as executed', async () => {
    const recordEvent = jest.fn(async () => ({ status: 'recorded' as const, ticketRef: 'T-1' }));
    const { core, rows } = build({ shadowMode: false }, { itsm: { id: 'in-house', recordEvent } });
    expect((await core.itsm.recordEvent(itsmInput)).status).toBe('recorded');
    expect(rows[0]).toMatchObject({ dryRun: false, details: expect.objectContaining({ outcome: 'executed' }) });
  });
});

describe('the audit row states what the provider did (outcome from the result, not from "no exception")', () => {
  it('ITSM: failed is audited failed with its code, skipped as skipped, recorded as executed', async () => {
    const results = [
      { status: 'failed' as const, error: 'UPSTREAM_UNAVAILABLE (HTTP 503)' },
      { status: 'skipped' as const },
      { status: 'recorded' as const, ticketKey: 'T-1' },
    ];
    const recordEvent = jest.fn(async () => results.shift()!);
    const { core, rows } = build({ shadowMode: false }, { itsm: { id: 'in-house', recordEvent } });
    for (let i = 0; i < 3; i++) await core.itsm.recordEvent(itsmInput);
    expect(rows.map(r => [r.dryRun, r.details?.outcome, r.details?.error])).toEqual([
      [false, 'failed', 'UPSTREAM_UNAVAILABLE (HTTP 503)'],
      [false, 'skipped', undefined],
      [false, 'executed', undefined],
    ]);
  });

  it('notifications: failed and skipped are not audited as executed', async () => {
    const results = [{ status: 'failed' as const, provider: 'in-house', error: 'SMTP send failed' }, { status: 'skipped' as const, provider: 'in-house' }];
    const send = jest.fn(async () => results.shift()!);
    const { core, rows } = build({ shadowMode: false }, { notifications: { id: 'in-house', send } });
    await core.notifications.send(message);
    await core.notifications.send(message);
    expect(rows.map(r => [r.details?.outcome, r.details?.error])).toEqual([
      ['failed', 'SMTP send failed'],
      ['skipped', undefined],
    ]);
  });

  it('GitOps: no_change is audited as no_change, opened as executed', async () => {
    const results = [{ status: 'no_change' as const, files: [] }, { status: 'opened' as const, files: [] }];
    const gitops = { id: 'in-house', openChangeRequest: jest.fn(async () => results.shift()!) } as unknown as GcpGitOpsProvider;
    const { core, rows } = build({ shadowMode: false }, { gitops });
    const input = { repository: 'g/r', branch: 'b', title: 't', description: 'd', actorEmail: 'u@example.com', mutations: [] };
    await core.gitops.openChangeRequest(input);
    await core.gitops.openChangeRequest(input);
    expect(rows.map(r => r.details?.outcome)).toEqual(['no_change', 'executed']);
  });
});

describe('an audit failure never makes a "never throws" provider throw', () => {
  const failingAudit = { append: async () => Promise.reject(new Error('db down')) };

  it('ITSM: the ticket is returned with a warning when the audit row cannot be stored', async () => {
    const recordEvent = jest.fn(async () => ({ status: 'recorded' as const, ticketKey: 'T-1' }));
    const { core } = build({ shadowMode: false }, { itsm: { id: 'in-house', recordEvent }, audit: failingAudit });
    const r = await core.itsm.recordEvent(itsmInput);
    expect(r).toMatchObject({ status: 'recorded', ticketKey: 'T-1', warnings: [expect.stringMatching(/audit/)] });
    expect(recordEvent).toHaveBeenCalledTimes(1);
  });

  it('ITSM: in shadow mode a failed audit still returns skipped', async () => {
    const recordEvent = jest.fn();
    const { core } = build({}, { itsm: { id: 'in-house', recordEvent }, audit: failingAudit });
    expect(await core.itsm.recordEvent(itsmInput)).toMatchObject({ status: 'skipped' });
  });

  it('ITSM: a provider that throws (contract broken) gives failed, not an exception', async () => {
    const recordEvent = jest.fn(async () => Promise.reject(new Error('boom')));
    const { core, rows } = build({ shadowMode: false }, { itsm: { id: 'in-house', recordEvent } });
    expect(await core.itsm.recordEvent(itsmInput)).toMatchObject({ status: 'failed', error: 'INTERNAL' });
    expect(rows[0].details).toMatchObject({ outcome: 'failed' });
  });

  it('notifications: sent with a warning, skipped in shadow mode, failed when the provider throws', async () => {
    const send = jest.fn(async () => ({ status: 'sent' as const, provider: 'in-house' }));
    const live = build({ shadowMode: false }, { notifications: { id: 'in-house', send }, audit: failingAudit });
    expect(await live.core.notifications.send(message)).toMatchObject({ status: 'sent', warnings: [expect.stringMatching(/audit/)] });
    const shadow = build({}, { notifications: { id: 'in-house', send }, audit: failingAudit });
    expect(await shadow.core.notifications.send(message)).toMatchObject({ status: 'skipped', reason: 'shadow' });
    const throwing = build({ shadowMode: false }, { notifications: { id: 'in-house', send: async () => Promise.reject(new Error('x')) } });
    expect(await throwing.core.notifications.send(message)).toMatchObject({ status: 'failed', provider: 'in-house' });
  });
});

describe('the reason of a skipped notification', () => {
  it('out of shadow mode, a built-in provider with nobody to reach returns no-recipient through the service', async () => {
    const sendMail = jest.fn();
    const { core } = build({ shadowMode: false, notifications: { mode: 'smtp', smtp: { from: 'b@example.com' } } }, { smtpTransport: { sendMail } });
    expect(await core.notifications.send({ ...message, to: ['not-an-email'] })).toEqual({ status: 'skipped', provider: 'smtp', reason: 'no-recipient' });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("out of shadow mode, an override's skip is returned as is, with or without a reason (backward compatible)", async () => {
    const results = [{ status: 'skipped' as const, provider: 'in-house' }, { status: 'skipped' as const, provider: 'in-house', reason: 'no-recipient' as const }];
    const send = jest.fn(async () => results.shift()!);
    const { core } = build({ shadowMode: false }, { notifications: { id: 'in-house', send } });
    expect(await core.notifications.send(message)).toEqual({ status: 'skipped', provider: 'in-house' });
    expect(await core.notifications.send(message)).toEqual({ status: 'skipped', provider: 'in-house', reason: 'no-recipient' });
  });

  it('log mode says log-only, in shadow mode too (the built-in log provider skips the boundary)', async () => {
    const { core } = build({ notifications: { mode: 'log' } });
    expect(await core.notifications.send(message)).toEqual({ status: 'skipped', provider: 'log', reason: 'log-only' });
  });
});

describe('only the built-in local providers skip the boundary', () => {
  it('an override whose id is "log" or "simulated" is still held back in shadow mode', async () => {
    for (const id of ['log', 'simulated']) {
      const recordEvent = jest.fn();
      const send = jest.fn();
      const { core } = build({}, { itsm: { id, recordEvent }, notifications: { id, send } });
      expect((await core.itsm.recordEvent(itsmInput)).status).toBe('skipped');
      expect((await core.notifications.send(message)).status).toBe('skipped');
      expect(recordEvent).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    }
  });

  it('the built-in simulated ITSM still records in shadow mode (development fixture)', async () => {
    const { core, rows } = build({ itsm: { mode: 'simulated' } });
    expect((await core.itsm.recordEvent(itsmInput)).status).toBe('recorded');
    expect(rows).toHaveLength(0);
  });
});

describe('provider writes without an audit log are announced at start', () => {
  const start = (gcpCore: object, overrides: object = {}) => {
    const logger = mockServices.logger.mock();
    createGcpCoreService({ config: new ConfigReader({ gcpCore }), logger, overrides: overrides as any });
    return logger.warn.mock.calls.map(c => String(c[0]));
  };
  const smtp = { notifications: { mode: 'smtp', smtp: { from: 'b@example.com' } } };

  it('warns when a provider writes outside the process and no overrides.audit is given', () => {
    expect(start(smtp, { smtpTransport: { sendMail: jest.fn() } })).toContainEqual(expect.stringMatching(/overrides\.audit/));
  });

  it('stays silent with an audit log, or when every provider is local', () => {
    const { audit } = memoryAudit();
    expect(start(smtp, { smtpTransport: { sendMail: jest.fn() }, audit })).not.toContainEqual(expect.stringMatching(/overrides\.audit/));
    expect(start({ itsm: { mode: 'log' }, notifications: { mode: 'log' }, gitops: { provider: 'simulated' } })).not.toContainEqual(
      expect.stringMatching(/overrides\.audit/),
    );
  });
});
