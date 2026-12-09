# Lot plan

The plan: scope, dependencies, model tier and priority of each lot. One lot = one epic issue, its tasks are
sub-issues. This file changes only when the plan changes (new lot, dependency, routing), **never to record
progress**: progress lives in the issues and in the README progress block (`.harness/docs/METHODOLOGY.md` §5).
Decisions behind the plan: [`docs/adr/`](adr/README.md). Intent: [`docs/spec/gcp-core-spec.md`](spec/gcp-core-spec.md);
suite order: [`docs/suite/SUITE.md`](suite/SUITE.md) §10 (gcp-core M1 unblocks the four plugins).

**Reading the table.** Difficulty is the model tier of the author (`.harness/docs/ORCHESTRATION.md` §2):
`trivial` fast · `easy` solid · `medium` strong · `hard` frontier; the reviewer is always another model. ★ marks the
critical path of the suite.

## Milestones

| Milestone | Outcome | Lot |
|---|---|---|
| **M1 Contracts and simulators** ★ | The four packages build from a git commit; every SUITE.md §4 contract exists with a deterministic simulated implementation; sibling plugins can start | LOT-001 |
| **M2 Real Google access and project resolution** | ADC/WIF auth, Google REST clients (Cloud Identity, Service Usage, Cloud Asset, BigQuery), `gcp-iam`, `cloud-identity-group`, `backstage-catalog` and `composite` resolvers on real data | LOT-002 |
| **M3 Integrations** | ITSM (Jira Data Center, Jira Cloud, GitLab issue, GitHub issue, webhook), GitOps (GitLab, GitHub: branch, commit, MR/PR, pipeline), directory (catalog, HTTP with OAuth2 client credentials), notifications (SMTP, Backstage notifications) | LOT-003 |
| **M4 REST, UI kit and adopter kit** | `gcp-core-backend` REST and `gcp-core-react` kit complete (new and legacy frontend systems), adopter templates verified in a fresh Backstage app, extension guide | LOT-004 |

## Lots

| Lot | Title | Depends on | Difficulty | Priority |
|---|---|---|---|---|
| LOT-001 ★ | Contracts and simulators: workspace, four packages, every SUITE.md §4 contract with its simulated twin, helpers, git-dependency packaging | — | medium | P0 |
| LOT-002 | Real Google access: Google clients over the shared HTTP client, `gcp-iam`, `cloud-identity-group`, `backstage-catalog` resolvers, composite wiring | LOT-001 | medium | P1 |
| LOT-003 | Integrations: ITSM, GitOps, directory, notifications providers | LOT-001 | medium | P1 |
| LOT-004 | REST, UI kit and adopter kit: backend REST hardening, React kit with legacy export, templates verified, extension guide | LOT-002, LOT-003 | easy | P2 |

## Dependency graph

```text
LOT-001 ★ ─┬─► LOT-002 ─┐
           └─► LOT-003 ─┴─► LOT-004
```

The four sibling plugins depend on LOT-001 only (contracts and simulators); they switch to real modes as LOT-002 and
LOT-003 land, without code changes (configuration only).
