import {
  compareAccessLevels,
  maxAccessLevel,
  meetsAccessLevel,
  PROJECT_ACCESS_LEVELS,
} from './access';

describe('project access levels', () => {
  it('orders read < configure < admin', () => {
    expect(PROJECT_ACCESS_LEVELS).toEqual(['read', 'configure', 'admin']);
    expect(compareAccessLevels('read', 'configure')).toBeLessThan(0);
    expect(compareAccessLevels('admin', 'configure')).toBeGreaterThan(0);
    expect(compareAccessLevels('read', 'read')).toBe(0);
  });

  it('meetsAccessLevel is true when the granted level is at least the required one', () => {
    expect(meetsAccessLevel('admin', 'read')).toBe(true);
    expect(meetsAccessLevel('configure', 'configure')).toBe(true);
    expect(meetsAccessLevel('read', 'configure')).toBe(false);
  });

  it('maxAccessLevel returns the highest level, undefined for none', () => {
    expect(maxAccessLevel(['read', 'admin', 'configure'])).toBe('admin');
    expect(maxAccessLevel([])).toBeUndefined();
  });
});

describe('unknown access levels fail closed', () => {
  it('throws instead of comparing an unknown level', () => {
    expect(() => meetsAccessLevel('read', 'Admin' as any)).toThrow(/unknown access level/);
    expect(() => compareAccessLevels('owner' as any, 'read')).toThrow(/unknown access level/);
  });
});
