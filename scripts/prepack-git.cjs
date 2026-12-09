#!/usr/bin/env node
// `prepack` of every publishable package. It makes a package installable from a git checkout: a Yarn 4 git
// dependency (`git+https://…#workspace=<name>&commit=<sha>`) clones the repository, runs `yarn install`, then
// `yarn pack` in the workspace, which runs this script (https://yarnpkg.com/protocol/git). The script:
//   1. emits the declaration files once per checkout (`tsc` at the root writes `dist-types/`, which
//      `backstage-cli package build` bundles into `dist/index.d.ts`);
//   2. builds the package (`backstage-cli package build`);
//   3. applies `publishConfig` (`backstage-cli package prepack`; `postpack` restores package.json).
// Usage: run by Yarn from the package directory. No network, no secret.
'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const pkgDir = process.cwd();
const run = (args, cwd) => execFileSync(process.execPath, args, { cwd, stdio: 'inherit' });
const bin = (request) => require.resolve(request, { paths: [root] });

const stamp = path.join(root, 'dist-types', '.prepack-stamp');
if (!fs.existsSync(stamp)) {
  run([bin('typescript/bin/tsc'), '-p', root], root);
  fs.writeFileSync(stamp, `${new Date().toISOString()}\n`);
}
const cli = bin('@backstage/cli/bin/backstage-cli');
run([cli, 'package', 'build'], pkgDir);
run([cli, 'package', 'prepack'], pkgDir);
