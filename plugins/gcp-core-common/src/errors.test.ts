import { GcpCoreError, GCP_CORE_ERROR_CODES, toErrorBody } from './errors';

describe('errors', () => {
  it('GcpCoreError carries a code, an HTTP status and optional details', () => {
    const err = new GcpCoreError('PROJECT_OUT_OF_SCOPE', 'project p is outside the scope', { projectId: 'p' });
    expect(err.code).toBe('PROJECT_OUT_OF_SCOPE');
    expect(err.status).toBe(403);
    expect(err.details).toEqual({ projectId: 'p' });
    expect(err).toBeInstanceOf(Error);
  });

  it('toErrorBody follows the suite error envelope', () => {
    expect(toErrorBody(new GcpCoreError('NOT_FOUND', 'missing'))).toEqual({
      error: { code: 'NOT_FOUND', message: 'missing' },
    });
    expect(toErrorBody(new Error('boom'))).toEqual({
      error: { code: 'INTERNAL', message: 'Internal error' },
    });
  });

  it('every code maps to an HTTP status', () => {
    for (const [code, status] of Object.entries(GCP_CORE_ERROR_CODES)) {
      expect(typeof code).toBe('string');
      expect(status).toBeGreaterThanOrEqual(400);
    }
  });
});
