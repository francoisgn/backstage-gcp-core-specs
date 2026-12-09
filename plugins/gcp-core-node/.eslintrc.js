// Import boundary (ADR 0001): backend packages never import the frontend library or browser-side Backstage
// packages; shared types come from `-common`.
const boundary = require('../../scripts/eslint-import-boundary.cjs');

module.exports = boundary(__dirname, [
  '@gcp-backstage/backstage-plugin-gcp-core-backend',
  '@gcp-backstage/backstage-plugin-gcp-core-backend/**',
  '@gcp-backstage/backstage-plugin-gcp-core-react',
  '@gcp-backstage/backstage-plugin-gcp-core-react/**',
  '@backstage/core-*',
  '@backstage/core-*/**',
  '@backstage/frontend-*',
  '@backstage/frontend-*/**',
  '@backstage/plugin-*-react',
  '@backstage/plugin-*-react/**',
]);
