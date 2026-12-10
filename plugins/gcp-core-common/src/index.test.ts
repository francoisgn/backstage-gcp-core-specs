import * as api from './index';

describe('package entry point', () => {
  it('exports the public contracts', () => {
    for (const name of [
      'meetsAccessLevel',
      'toCsv',
      'sanitizeCsvCell',
      'normalizeEmail',
      'isValidEmail',
      'isCanonicalEmail',
      'GcpCoreError',
      'gcpCorePermissions',
      'myProjectsResponseSchema',
      'GCP_PROJECT_ID_ANNOTATION',
      'SUITE_THEME',
    ]) {
      expect(api).toHaveProperty(name);
    }
  });
});
