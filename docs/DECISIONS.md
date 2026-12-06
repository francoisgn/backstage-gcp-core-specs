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
| 2026-12-06 | `suite.contract` | `docs/suite/SUITE.md` lives in this repository and is authoritative for the whole suite (names, packages, gcp-core shape, conventions, identity, README, delivery); a change to it is an issue first, here. | Operator, session of 2026-12-06 (SUITE.md preamble) | in force |
| 2026-12-06 | `upstream.issues` | Q8: forks and adopters report upstream first; `Upstream issues: ask` (the agent drafts, the owner approves); a local patch without an upstream issue is a defect of the integration. | Operator, session of 2026-12-06 (SUITE.md §7) | in force |
| 2026-12-06 | `adopter.kit` | D12: the repository ships `HOW_TO_INTEGRATE.md`, `templates/` (config, backend and frontend wiring, Terraform IAM, GitLab and GitHub CI) and `docs/iam-permissions.md` as a public contract; ITSM covers Jira Data Center and Cloud, GitOps covers GitLab self-managed and GitHub. | Operator, session of 2026-12-06 (SUITE.md §6) | in force |
| 2026-12-06 | `npm.publication` | D5: until npm publication, gcp-core packages are consumed as a Yarn 4 git dependency pinned to a commit of this repository; a bump is a normal PR. | Operator, session of 2026-12-06 (SUITE.md §2); ADR 0004 | in force |
| 2026-12-06 | `npm.scope` | D4: packages are named under the `@belayline` scope: `@belayline/backstage-plugin-gcp-core-common`, `-node`, `-backend`, `-react` (a rename before the first publication is a search and replace). | Operator, session of 2026-12-06 (SUITE.md §2); ADR 0001 | in force |
| 2026-12-06 | `core.shape` | D2: gcp-core is a service (`gcpCoreServiceRef`, default factory) plus libraries, not a plugin with extension points; adopters replace parts by overriding the service factory. | Operator, session of 2026-12-06 (SUITE.md §4); ADR 0003 | in force |
| 2026-12-06 | `platform.targets` | Backstage 1.57.4, Node 24 or 26 (`engines`), New Backend System only, new frontend system plus a legacy export, PostgreSQL 16 for runtime and tests (never SQLite). | Operator, session of 2026-12-06 (SUITE.md §3) | in force |
| 2026-12-06 | `writes.shadow` | Every external write goes through `shadowWrite()`; shadow mode is the default (`gcpCore.shadowMode: true`) and a skipped write is logged and audited as `shadow_skip`. | Operator, session of 2026-12-06 (SUITE.md §5) | in force |
| 2026-12-06 | `repo.genericity` | No company-specific value in the repository: no company, person, domain (except `example.com` / `.test` placeholders), project id, billing account, order id or group address; every such value is configuration overridden by the adopter's YAML in GitOps. | Operator, session of 2026-12-06 (common brief, hard rules) | in force |
