// Import boundary (ADR 0001): `-common` is isomorphic. It imports no Backstage backend or frontend package and none
// of the other gcp-core packages. Only `@backstage/plugin-*-common` packages are allowed among Backstage plugins.
const boundary = require('../../scripts/eslint-import-boundary.cjs');

module.exports = boundary(__dirname, [
  '@belayline/backstage-plugin-gcp-core-node',
  '@belayline/backstage-plugin-gcp-core-node/**',
  '@belayline/backstage-plugin-gcp-core-backend',
  '@belayline/backstage-plugin-gcp-core-backend/**',
  '@belayline/backstage-plugin-gcp-core-react',
  '@belayline/backstage-plugin-gcp-core-react/**',
  '@backstage/backend-*',
  '@backstage/backend-*/**',
  '@backstage/plugin-*',
  '@backstage/plugin-*/**',
  '!@backstage/plugin-*-common',
  '!@backstage/plugin-*-common/**',
  '@backstage/core-*',
  '@backstage/core-*/**',
  '@backstage/frontend-*',
  '@backstage/frontend-*/**',
  'express',
  'express/**',
  'knex',
  'knex/**',
  'react',
  'react/**',
]);
