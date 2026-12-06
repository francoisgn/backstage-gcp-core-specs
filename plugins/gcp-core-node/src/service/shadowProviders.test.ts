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
    expect(await core.notifications.send(message)).toEqual({ status: 'skipped', provider: 'smtp' });
    expect(sendMail).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith('Write skipped (shadow mode)', expect.anything());
    expect(rows[0]).toMatchObject({ dryRun: true, details: expect.objectContaining({ outcome: 'shadow_skip' }) });
  });

  it('backstage-notifications: the attached service is not called', async () => {
    const { core } = build({ notifications: { mode: 'backstage-notifications' } }, { catalogUsers: users });
    const send = jest.fn();
    attachGcpCoreNotificationService(core, { send });
    expect((await core.notifications.send(message)).status).toBe('skipped');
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
    expect((await core.notifications.send(message)).status).toBe('skipped');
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
