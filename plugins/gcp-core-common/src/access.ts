import { GcpCoreError } from './errors';

/** Access levels a user can hold on a GCP project, from the weakest to the strongest (spec §3.1). */
export const PROJECT_ACCESS_LEVELS = ['read', 'configure', 'admin'] as const;

/** `read` views, `configure` changes plugin-managed settings of the project, `admin` is the platform level. */
export type ProjectAccessLevel = (typeof PROJECT_ACCESS_LEVELS)[number];

/** Negative when `a` is weaker than `b`, zero when equal, positive when stronger. */
export function compareAccessLevels(a: ProjectAccessLevel, b: ProjectAccessLevel): number {
  // Fail closed: an unknown level is a caller error, never "weaker than read" (indexOf -1 would grant).
  for (const level of [a, b]) {
    if (!isProjectAccessLevel(level)) throw new GcpCoreError('INVALID_REQUEST', `unknown access level "${String(level)}"`);
  }
  return PROJECT_ACCESS_LEVELS.indexOf(a) - PROJECT_ACCESS_LEVELS.indexOf(b);
}

/** True when `granted` is at least `required`. */
export function meetsAccessLevel(granted: ProjectAccessLevel, required: ProjectAccessLevel): boolean {
  return compareAccessLevels(granted, required) >= 0;
}

/** The strongest level of the list, `undefined` for an empty list. */
export function maxAccessLevel(levels: Iterable<ProjectAccessLevel>): ProjectAccessLevel | undefined {
  let best: ProjectAccessLevel | undefined;
  for (const level of levels) {
    if (best === undefined || compareAccessLevels(level, best) > 0) best = level;
  }
  return best;
}

/** Type guard for untrusted input (query string, config): true only for a known access level. */
export function isProjectAccessLevel(value: unknown): value is ProjectAccessLevel {
  return typeof value === 'string' && (PROJECT_ACCESS_LEVELS as readonly string[]).includes(value);
}
