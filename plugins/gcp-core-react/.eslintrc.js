// Import boundary (ADR 0001): the frontend library never imports a backend package or a Node-side Backstage
// package; shared types come from `-common`, data from the gcp-core REST API.
const boundary = require('../../scripts/eslint-import-boundary.cjs');

module.exports = boundary(__dirname, [
  '@belayline/backstage-plugin-gcp-core-node',
  '@belayline/backstage-plugin-gcp-core-node/**',
  '@belayline/backstage-plugin-gcp-core-backend',
  '@belayline/backstage-plugin-gcp-core-backend/**',
  '@backstage/backend-*',
  '@backstage/backend-*/**',
  '@backstage/plugin-*-backend',
  '@backstage/plugin-*-backend/**',
  '@backstage/plugin-*-backend-module-*',
  '@backstage/plugin-*-backend-module-*/**',
  '@backstage/plugin-*-node',
  '@backstage/plugin-*-node/**',
  'express',
  'express/**',
  'knex',
  'knex/**',
]);
