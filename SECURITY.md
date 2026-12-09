# Security

## Supported versions

The project is **pre-alpha**: no version is released yet. Until npm publication the four packages are consumed as a
Yarn git dependency pinned to a commit (SUITE.md §2); the latest commit of the integration branch is supported, and
a fix is a new commit that consumers pin.

## Reporting a vulnerability

**In private, never in an issue, a PR or a public discussion.**

- [Open a private report](https://github.com/gcp-backstage-plugins/backstage-gcp-core/security/advisories/new) (the
  repository's Security tab, "Report a vulnerability";
  [GitHub docs](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)).
- Include: the commit, the file concerned, the steps to reproduce, the effect (what an attacker gets), and a fix if
  you have one. No real secret, project id or hostname of your company in the report.

## What to expect

- Acknowledgement within **7 days**.
- Then: confirmation or a reasoned refusal, a fix and a published advisory, with your name if you wish. The project
  is maintained in spare time: no guaranteed delay for the fix.
- Please disclose nothing before the fix is published. A flaw here affects every plugin of the suite: the advisory
  names the sibling repositories to bump.

## Vulnerabilities in dependencies

The weekly Trivy scan of `harness.yml` (`security` job) is the regular CVE check; `bash scripts/local-check.sh` in
full mode runs `yarn npm audit` as a second opinion (INCOMPLETE when the registry is unreachable): every workspace,
development dependencies included, every advisory from low up, minus the dated exceptions of suite rule G5
(`scripts/yarn-audit.sh`, `docs/DECISIONS.md` › `deps.audit`). `@backstage/*`
packages move with `yarn backstage-cli versions:bump` only. A finding is tracked in a `type: security` issue that gives
the advisory id and the package only.

## Scope

| In scope | Examples |
|---|---|
| Project access resolution | A user listed on a project, or granted `configure`, without the IAM binding, group or catalog ownership that justifies it; the scope guard bypassed; a cached answer served to another user |
| Write boundary | An external write that runs in shadow mode, or that is not audited |
| Credentials | A token, a client secret or a directory payload logged, returned to the browser or written to the audit or telemetry tables; a static Google key accepted |
| REST and UI | Missing authorization on a route of `/api/gcp-core/v1`; cross-site scripting through project or directory data |
| Templates and playbook | A Terraform role wider than least privilege, a CI template with a long-lived key or an unpinned action, a step of `HOW_TO_INTEGRATE.md` that leaks a secret |
| Workflows of this repository | Injection through a title, a body or a comment; a token too broad |

Out of scope: your own Google Cloud organization, Backstage instance or IAM setup (report those to your security
team), Google Cloud, Backstage, GitLab, GitHub and Jira themselves (report them to their vendors), and reports from
automatic tools without an exploitation scenario.
