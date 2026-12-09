import { isConfirmedActive, isConfirmedInactive } from './index';

describe('directory activity helpers', () => {
  it('only a confirmed state counts', () => {
    expect(isConfirmedInactive('inactive')).toBe(true);
    expect(isConfirmedInactive('unknown')).toBe(false);
    expect(isConfirmedInactive(undefined)).toBe(false);
    expect(isConfirmedInactive({ email: 'a@example.com', activity: 'inactive', attributes: {} })).toBe(true);
    expect(isConfirmedActive('active')).toBe(true);
    expect(isConfirmedActive('unknown')).toBe(false);
  });
});
