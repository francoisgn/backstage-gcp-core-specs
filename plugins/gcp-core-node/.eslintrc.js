// Import boundary (ADR 0001): backend packages never import the frontend library or browser-side Backstage
// packages; shared types come from `-common`.
const boundary = require('../../scripts/eslint-import-boundary.cjs');

module.exports = boundary(__dirname, [
  '@belayline/backstage-plugin-gcp-core-backend',
  '@belayline/backstage-plugin-gcp-core-backend/**',
  '@belayline/backstage-plugin-gcp-core-react',
  '@belayline/backstage-plugin-gcp-core-react/**',
  '@backstage/core-*',
  '@backstage/core-*/**',
  '@backstage/frontend-*',
  '@backstage/frontend-*/**',
  '@backstage/plugin-*-react',
  '@backstage/plugin-*-react/**',
]);
