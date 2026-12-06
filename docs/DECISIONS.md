# Operator decisions

The operator's **standing** decisions, read by every agent before it acts. Only rows `in force` bind. A decision
given in a comment or in chat is not one until it is recorded here: the agent that receives it adds the row in its
next commit, quotes the source (link, date), and until then says "recorded: not yet". A new decision that contradicts
one in force names it: the old row becomes `replaced by <date>` (a freeze that ends: `lifted <date>`), so a scope key
has at most one row `in force` (`.harness/scripts/decisions-check.py`, run by the docs job; delete this file to
switch the rule off).

Newest first. Scope key: short and stable (`children.max`, `merge.policy`). One sentence per decision. Status:
`in force`, `replaced by <date>` or `lifted <date>`. Not here: architecture decisions (`docs/adr/`) and one-off
answers that are not standing rules.

| Date | Scope key | Decision | Source | Status |
|---|---|---|---|---|
| 2026-12-06 | `npm.scope` | G4: the suite is not named Belayline (Belayline is only the harness): organization `gcp-backstage-plugins`, npm scope `@gcp-backstage` (`@gcp-backstage/backstage-plugin-gcp-core-common`, `-node`, `-backend`, `-react`); the wording is "GCP plugin suite for Backstage"; gcp-core renames first and ships it in a pin, each plugin switches at that pin bump, outside `.harness/`. | Operator, session of 2026-12-06 (#34) | in force |
| 2026-12-06 | `merge.policy` | G2: one draft PR per repository from the session branch to `master`; agents keep pushing to the session branch, never merge and never change a PR's state; the orchestrator moves it to Ready and merges once every review verdict is APPROVED and CI is green. | Operator, session of 2026-12-06 | in force |
| 2026-12-06 | `deps.audit` | G5: transitive advisories are handled once for the suite with identical root `resolutions`, each version checked against its advisory and removed at the next Backstage bump: `ws` ^8.23.0; `websocket-driver` ^0.8.2 until 2026-12-08, then ^0.8.3 (no bypass of the 7-day age gate); `tar` ^7.5.24 with a dated exception in `scripts/yarn-audit.sh` for the tar advisories fixed only in tar 8 (risk accepted: tar 8 breaks Backstage's URL reader), removed when Backstage moves to tar 8 (#37). | Operator, session of 2026-12-06 (#26) | in force |
| 2026-12-06 | `notifications.deps` | `-node` depends on `nodemailer` and `@backstage/plugin-notifications-node` so the `smtp` and `backstage-notifications` modes work from configuration alone; injected overrides stay supported (ADR 0001 dependency budget). | Operator, session of 2026-12-06 (#29) | in force |
| 2026-12-06 | `iam.groupManager` | The `cloud-identity-group` mode needs the service account as Manager of the target groups only, no Workspace admin role; the `docs/iam-permissions.md` row stays "to verify" until checked on a real tenant. | Operator, session of 2026-12-06 (#17) | in force |
| 2026-12-06 | `suite.contract` | `docs/suite/SUITE.md` lives in this repository and is authoritative for the whole suite (names, packages, gcp-core shape, conventions, identity, README, delivery); a change to it is an issue first, here. | Operator, session of 2026-12-06 (SUITE.md preamble) | in force |
| 2026-12-06 | `upstream.issues` | Q8: forks and adopters report upstream first; `Upstream issues: ask` (the agent drafts, the owner approves); a local patch without an upstream issue is a defect of the integration. | Operator, session of 2026-12-06 (SUITE.md §7) | in force |
| 2026-12-06 | `adopter.kit` | D12: the repository ships `HOW_TO_INTEGRATE.md`, `templates/` (config, backend and frontend wiring, Terraform IAM, GitLab and GitHub CI) and `docs/iam-permissions.md` as a public contract; ITSM covers Jira Data Center and Cloud, GitOps covers GitLab self-managed and GitHub. | Operator, session of 2026-12-06 (SUITE.md §6) | in force |
| 2026-12-06 | `npm.publication` | D5: until npm publication, gcp-core packages are consumed as a Yarn 4 git dependency pinned to a commit of this repository; a bump is a normal PR. | Operator, session of 2026-12-06 (SUITE.md §2); ADR 0004 | in force |
| 2026-12-06 | `npm.scope` | D4: packages are named under the `@belayline` scope: `@belayline/backstage-plugin-gcp-core-common`, `-node`, `-backend`, `-react` (a rename before the first publication is a search and replace). | Operator, session of 2026-12-06 (SUITE.md §2); ADR 0001 | replaced by 2026-12-06 |
| 2026-12-06 | `core.shape` | D2: gcp-core is a service (`gcpCoreServiceRef`, default factory) plus libraries, not a plugin with extension points; adopters replace parts by overriding the service factory. | Operator, session of 2026-12-06 (SUITE.md §4); ADR 0003 | in force |
| 2026-12-06 | `platform.targets` | Backstage 1.57.4, Node 24 or 26 (`engines`), New Backend System only, new frontend system plus a legacy export, PostgreSQL 16 for runtime and tests (never SQLite). | Operator, session of 2026-12-06 (SUITE.md §3) | in force |
| 2026-12-06 | `writes.shadow` | Every external write goes through `shadowWrite()`; shadow mode is the default (`gcpCore.shadowMode: true`) and a skipped write is logged and audited as `shadow_skip`. | Operator, session of 2026-12-06 (SUITE.md §5) | in force |
| 2026-12-06 | `repo.genericity` | No company-specific value in the repository: no company, person, domain (except `example.com` / `.test` placeholders), project id, billing account, order id or group address; every such value is configuration overridden by the adopter's YAML in GitOps. | Operator, session of 2026-12-06 (common brief, hard rules) | in force |
