import { z } from 'zod';
import { PROJECT_ACCESS_LEVELS } from './access';

/** Zod contracts of the optional REST API `/api/gcp-core/v1` (SUITE §4 gcp-core-backend). */
export const projectAccessLevelSchema = z.enum(PROJECT_ACCESS_LEVELS);

export const scopedGcpProjectSchema = z.object({
  projectId: z.string().min(1),
  projectNumber: z.string().optional(),
  displayName: z.string(),
  environment: z.string().optional(),
  folderId: z.string().optional(),
  ancestorFolderIds: z.array(z.string()).optional(),
  billingAccountId: z.string().optional(),
  labels: z.record(z.string(), z.string()),
  accessLevel: projectAccessLevelSchema,
  accessSource: z.string(),
  owners: z.array(z.string()).optional(),
});

export const myProjectsQuerySchema = z.object({
  minLevel: projectAccessLevelSchema.default('read'),
});

export const myProjectsResponseSchema = z.object({
  items: z.array(scopedGcpProjectSchema),
});

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  shadowMode: z.boolean(),
  modes: z.record(z.string(), z.string()),
});

export type MyProjectsQuery = z.infer<typeof myProjectsQuerySchema>;
export type MyProjectsResponse = z.infer<typeof myProjectsResponseSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;
