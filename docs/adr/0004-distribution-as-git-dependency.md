# 0004 — Distribution before npm: a Yarn git dependency pinned to a commit, built by `prepack`

**Status:** Accepted — 2026-12-06 (operator decision D5, SUITE.md §2)

## Context

Until npm publication, four sibling repositories consume gcp-core through
`git+https://github.com/gcp-backstage-plugins/backstage-gcp-core.git#workspace=<package>&commit=<sha>`. Yarn fetches a git
dependency by cloning the repository, installing it, then packing the named workspace, which runs its `prepack`
script ([Git protocol](https://yarnpkg.com/protocol/git), [Lifecycle scripts](https://yarnpkg.com/advanced/lifecycle-scripts)).
Packing applies `publishConfig` fields and turns `workspace:^` ranges into the semver range of the target version
([Workspaces](https://yarnpkg.com/features/workspaces#publishing-workspaces)).

## Decision

- Each package has `"prepack": "node ../../scripts/prepack-git.cjs"`: it runs the root `tsc` once per checkout
  (declarations in `dist-types/`), `backstage-cli package build`, then `backstage-cli package prepack`;
  `postpack` restores `package.json`. `publishConfig` points `main`/`types` (and `module`) at `dist/`.
- Inter-package ranges become `^<version>` when packed and do not exist on npm. Consumers therefore list every gcp-core
  package they use, directly or transitively, in their root `resolutions` with the same pinned spec (the spec lines are
  in the README, section "Use it from another repository"). Verified on 2026-12-06 in a throwaway Yarn 4 project:
  `-common`, `-node`, `-backend` and `-react` install, load and type-check from a pinned commit.
- A bump of the pinned commit in a consumer is a normal PR; the public exports change backward compatibly.

## Consequences

- A first install builds the repository (about one minute per package); Yarn caches the archive per commit.
- The day packages are published (D5), consumers replace the git specs with semver ranges and drop the resolutions.
