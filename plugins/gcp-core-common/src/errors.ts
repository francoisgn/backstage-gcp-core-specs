/** Error codes of the suite and their HTTP status (SUITE §5 "REST": `{ error: { code, message, details? } }`). */
export const GCP_CORE_ERROR_CODES = {
  INVALID_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  PROJECT_OUT_OF_SCOPE: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  LOCKED: 423,
  CONFIG_INVALID: 500,
  UPSTREAM_ERROR: 502,
  UPSTREAM_UNAVAILABLE: 503,
  INTERNAL: 500,
} as const;

/** Suite error code; each maps to one HTTP status. */
export type GcpCoreErrorCode = keyof typeof GCP_CORE_ERROR_CODES;

/** Error envelope every suite REST route returns (SUITE.md §5). */
export interface ErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

/** Error carrying a suite code, so routers answer with the right status and envelope. */
export class GcpCoreError extends Error {
  readonly code: GcpCoreErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: GcpCoreErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'GcpCoreError';
    this.code = code;
    this.status = GCP_CORE_ERROR_CODES[code];
    this.details = details;
  }
}

/** The error envelope; an unknown error never leaks its message. */
export function toErrorBody(error: unknown): ErrorBody {
  if (error instanceof GcpCoreError) {
    return {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    };
  }
  return { error: { code: 'INTERNAL', message: 'Internal error' } };
}
