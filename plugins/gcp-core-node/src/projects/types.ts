import type { ProjectAccessLevel, ScopedGcpProject } from '@gcp-backstage/backstage-plugin-gcp-core-common';

/**
 * Answers "which GCP projects can the signed-in user view or configure, and at which level?" (spec §3.1).
 * `userEmail` is the lowercased e-mail; `userGroups` the group e-mails (or catalog group refs) known for the user.
 */
export interface GcpProjectAccessResolver {
  readonly id: string;
  listUserProjects(
    userEmail: string,
    userGroups: string[],
    minLevel?: ProjectAccessLevel,
  ): Promise<ScopedGcpProject[]>;
  checkProjectAccess(
    userEmail: string,
    userGroups: string[],
    projectId: string,
    requiredLevel: ProjectAccessLevel,
  ): Promise<boolean>;
  /** Drops cached answers (one user, or everyone when no e-mail is given). No-op for uncached resolvers. */
  invalidate?(userEmail?: string): void;
}
