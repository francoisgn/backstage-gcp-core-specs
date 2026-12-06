import type { DirectoryAccount, DirectoryActivity } from './types';

const activityOf = (x: DirectoryActivity | DirectoryAccount | undefined) => (typeof x === 'string' ? x : x?.activity);

/** True only when the directory confirmed the person is gone: the one state that may drive a purge or a reclaim. */
export function isConfirmedInactive(x: DirectoryActivity | DirectoryAccount | undefined): boolean {
  return activityOf(x) === 'inactive';
}

/** True only when the directory confirmed the person is active. */
export function isConfirmedActive(x: DirectoryActivity | DirectoryAccount | undefined): boolean {
  return activityOf(x) === 'active';
}
