import express from 'express';
import Router from 'express-promise-router';
import type { HttpAuthService, LoggerService, PermissionsService } from '@backstage/backend-plugin-api';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import {
  gcpCoreProjectsReadPermission,
  GcpCoreError,
  myProjectsQuerySchema,
  toErrorBody, safeErrorSummary } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import type { GcpCoreService, UserIdentityResolver } from '@gcp-backstage/backstage-plugin-gcp-core-node';

const BACKSTAGE_ERRORS: Record<string, { status: number; code: string; message: string }> = {
  AuthenticationError: { status: 401, code: 'UNAUTHENTICATED', message: 'Authentication required' },
  NotAllowedError: { status: 403, code: 'FORBIDDEN', message: 'Not allowed' },
  InputError: { status: 400, code: 'INVALID_REQUEST', message: 'Invalid request' },
  NotFoundError: { status: 404, code: 'NOT_FOUND', message: 'Not found' },
};

/** Services the gcp-core REST router needs; supplied by the plugin from its dependencies. */
export interface RouterOptions {
  gcpCore: GcpCoreService;
  identity: UserIdentityResolver;
  httpAuth: HttpAuthService;
  permissions: PermissionsService;
  logger: LoggerService;
}

/** REST `/api/gcp-core/v1` (SUITE §4–5): `GET /v1/health` (public), `GET /v1/projects/mine?minLevel=`. */
export async function createRouter(options: RouterOptions): Promise<express.Router> {
  const { gcpCore, identity, httpAuth, permissions, logger } = options;
  const router = Router();
  router.use(express.json());

  router.get('/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      shadowMode: gcpCore.settings.shadowMode,
      modes: {
        accessResolver: gcpCore.projects.id,
        itsm: gcpCore.itsm.id,
        gitops: gcpCore.gitops.id,
        directory: gcpCore.directory.id,
        notifications: gcpCore.notifications.id,
        auth: gcpCore.auth.mode,
      },
    });
  });

  router.get('/v1/projects/mine', async (req, res) => {
    const parsed = myProjectsQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new GcpCoreError('INVALID_REQUEST', 'minLevel must be read, configure or admin');
    const credentials = await httpAuth.credentials(req, { allow: ['user'] });
    const [decision] = await permissions.authorize([{ permission: gcpCoreProjectsReadPermission }], { credentials });
    if (decision.result !== AuthorizeResult.ALLOW) throw new GcpCoreError('FORBIDDEN', 'Not allowed to list projects');
    const user = await identity.resolve(credentials);
    const items = await gcpCore.projects.listUserProjects(user.email, user.userGroups, parsed.data.minLevel);
    res.json({ items });
  });

  router.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    // Backstage errors (https://backstage.io/docs/reference/errors) thrown by httpAuth and core services.
    const mapped = BACKSTAGE_ERRORS[(error as Error)?.name];
    if (mapped) {
      res.status(mapped.status).json({ error: { code: mapped.code, message: mapped.message } });
      return;
    }
    if (error instanceof GcpCoreError) {
      res.status(error.status).json(toErrorBody(error));
      return;
    }
    // Code and redacted message only: an upstream message may quote a credentialed URL (#30).
    const safe = safeErrorSummary(error);
    logger.error('gcp-core request failed', { error: safe.code, message: safe.message });
    res.status(500).json(toErrorBody(error));
  });
  return router;
}
