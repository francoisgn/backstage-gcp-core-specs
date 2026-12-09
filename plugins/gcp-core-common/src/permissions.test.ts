import { gcpCorePermissions, gcpCoreProjectsReadPermission, isSuitePermissionName } from './permissions';

describe('permissions', () => {
  it('declares gcp.core.* permissions', () => {
    expect(gcpCoreProjectsReadPermission.name).toBe('gcp.core.projects.read');
    for (const p of gcpCorePermissions) expect(p.name.startsWith('gcp.core.')).toBe(true);
  });
  it('checks the suite naming rule <prefix>.<resource>.<action>', () => {
    expect(isSuitePermissionName('gca.license.assign')).toBe(true);
    expect(isSuitePermissionName('gcp.spend.budget.update')).toBe(true);
    expect(isSuitePermissionName('gcp.apiallowlist.request.create')).toBe(true);
    expect(isSuitePermissionName('other.thing.do')).toBe(false);
    expect(isSuitePermissionName('gca.license')).toBe(false);
  });
});
