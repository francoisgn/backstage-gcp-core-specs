# Open-Source Backstage Plugin Specification: GCP Governance Core (`gcp-core`)

> **Document Type:** Shared Foundation Technical Specification (Outsourcing / RFP Ready)  
> **Target Ecosystem:** Backstage (New Backend System + React Frontend)  
> **Target License:** Apache License 2.0 (Open Source)  
> **Version:** 1.0  
> **Date:** 2026-12-02  

---

## 1. Purpose & Role in the Plugin Suite

`gcp-core` is a lightweight, open-source **shared foundation library and backend service** for a modular suite of GCP governance Backstage plugins:
- `gcp-spend-protection` (FinOps budgets, pacing alerts, soft/hard caps)
- `gcp-api-whitelist` (GitOps self-service API enablement)
- Future plugins (e.g., GCP CMDB / Catalog sync, IAM governance)

Instead of each plugin re-implementing GCP authentication, project discovery, user-to-project authorization, and ITSM/GitOps hooks, `gcp-core` provides **one consistent, pluggable contract** so every plugin answers the same fundamental question:

> **"Which GCP projects can the currently signed-in Backstage user view or configure, and with what level of privilege?"**

---

## 2. Package Layout

```text
plugins/
├── gcp-core-common/     # Shared TypeScript types, project/access DTOs, permission helpers
└── gcp-core-backend/    # New Backend System service & extension points (ADC/WIF, Project Access Resolver, Audit/ITSM hooks)
```

*(Lightweight and optional for standalone plugins like `gca-license-manager`, required by project-scoped plugins like `gcp-spend-protection` and `gcp-api-whitelist`.)*

---

## 3. Core Capabilities & Extension Points

### 3.1 `gcpProjectAccessResolverExtensionPoint` (User-to-Project Scoping)
Determines which GCP projects a Backstage user may `read` or `configure` (e.g., edit spend thresholds or toggle APIs).

```ts
export type ProjectAccessLevel = 'read' | 'configure' | 'admin';

export interface ScopedGcpProject {
  projectId: string;
  projectNumber?: string;
  displayName: string;
  environment?: string;          // e.g. dev | staging | prod (from label or catalog)
  folderId?: string;
  billingAccountId?: string;
  labels: Record<string, string>;
  accessLevel: ProjectAccessLevel;
  accessSource: string;          // e.g. "iam-role", "cloud-identity-group", "backstage-catalog"
  owners?: string[];             // Resolved accountable owner emails (for notifications)
}

export interface GcpProjectAccessResolver {
  readonly id: string;
  listUserProjects(
    userEmail: string,
    userGroups: string[],
    minLevel?: ProjectAccessLevel,
  ): Promise<ScopedGcpProject[]>;
  checkProjectAccess(
    userEmail: string,
    userGroups: string[],
    projectId: string,
    requiredLevel: ProjectAccessLevel,
  ): Promise<boolean>;
}
```

**Built-in OSS Resolvers (combinable in `app-config.yaml`):**
1. **`gcp-iam` (Cloud Asset Inventory / Resource Manager):** Maps GCP IAM roles on projects/folders to `read` (e.g., `roles/viewer`, `roles/browser`), `configure` (e.g., `roles/editor`, `roles/serviceusage.serviceUsageAdmin`, custom project-admin roles), or `admin` (platform FinOps/security groups). Supports both direct bindings and group-based bindings (via Cloud Identity Groups API).
2. **`cloud-identity-group`:** Matches user membership in naming-pattern or explicitly mapped Cloud Identity groups (e.g., `gcp-{project}-admins@example.com` → `configure`, `gcp-{project}-viewers@example.com` → `read`).
3. **`backstage-catalog`:** Resolves projects from Backstage Catalog entities annotated with `gcp.cloud.google.com/project-id` based on entity `spec.owner` and Backstage group membership.
4. **`simulated`:** Deterministic in-memory fixture of projects and permissions for local dev and CI.

### 3.2 `gcpItsmHookExtensionPoint` (Optional Ticket Recording)
Shared hook used by `gcp-api-whitelist` and `gcp-spend-protection` to record changes (who, when, project, diff, MR/PR link) in an external tracker.

```ts
export interface ItsmRecordInput {
  plugin: string;                // e.g. "gcp-api-whitelist" | "gcp-spend-protection"
  action: string;                // e.g. "api.toggle" | "budget.update" | "hardcap.trigger"
  actorEmail: string;
  projectId: string;
  summary: string;
  details: Record<string, unknown>;
  externalUrl?: string;          // e.g. GitLab MR / GitHub PR URL
}

export interface ItsmRecordResult {
  ticketKey?: string;
  ticketUrl?: string;
  status: 'recorded' | 'skipped' | 'failed';
  error?: string;
}

export interface GcpItsmHook {
  readonly id: string;
  recordEvent(input: ItsmRecordInput): Promise<ItsmRecordResult>;
}
```

**Built-in OSS Implementations:** `jira` (REST v2/v3, Data Center & Cloud), `gitlab-issue`, `github-issue`, `webhook`, `log` (no-op).

### 3.3 `gcpGitOpsProviderExtensionPoint` (Shared GitOps PR/MR & Pipeline Trigger)
Shared engine for plugins that apply changes via IaC instead of direct ClickOps:
- Reads target repository mapping (global monorepo or per-project repo from config / Backstage Catalog annotation).
- Creates a branch, applies a deterministic file mutation (YAML / JSON / `.tfvars` / HCL patch), opens a **GitLab Merge Request** or **GitHub Pull Request**, and optionally triggers or links CI/CD pipeline status (Terraform/OpenTofu plan & apply).

### 3.4 Shared GCP Auth, Caching & Guardrails
- **Auth:** Application Default Credentials (Workload Identity Federation / attached service account) only — **zero static service account JSON keys**.
- **Quota Project:** Automatic `X-Goog-User-Project` header injection.
- **Caching:** Short-TTL in-memory / PostgreSQL caching for user-to-project resolution (default 5 min, invalidated on demand) to prevent GCP API rate-limit exhaustion.
- **Scope Guard:** Configurable `scopeFolders` / `scopeProjects` allowlist so the plugin suite never scans or touches projects outside its designated perimeter.

---

## 4. Configuration Schema (`app-config.yaml`)

```yaml
gcpCore:
  quotaProject: ${GCP_QUOTA_PROJECT}
  scopeFolders: []                   # Optional: restrict discovery to specific GCP folder IDs
  accessResolver:
    mode: composite                  # gcp-iam | cloud-identity-group | backstage-catalog | composite | simulated
    cacheTtlSeconds: 300
    gcpIam:
      readRoles: ["roles/viewer", "roles/browser"]
      configureRoles: ["roles/editor", "roles/serviceusage.serviceUsageAdmin", "projects/*/roles/projectAdmin*"]
      platformAdminGroups: ["gcp-platform-admins@example.com"]
    groupPattern:
      enabled: false
      configurePattern: "gcp-{project}-admins@example.com"
      readPattern: "gcp-{project}-viewers@example.com"
  itsm:
    mode: log                        # jira | gitlab-issue | github-issue | webhook | log
    jira:
      baseUrl: https://jira.example.com
      projectKey: CLOUDOPS
      issueType: Change
      authType: bearer               # bearer (PAT) | basic
      token: ${JIRA_API_TOKEN}
  gitops:
    provider: gitlab                 # gitlab | github
    baseUrl: https://gitlab.example.com
    token: ${GITOPS_TOKEN}
    defaultBranch: main
```

---

## 5. Deliverables & Quality Gates
- TypeScript strict mode, Backstage New Backend System compliant, Apache-2.0 licensed.
- Unit & integration tests (including composite access resolution, cache invalidation, and simulated fixtures).
- Clear extension-point developer guide so adopting organizations can plug in custom internal IAM/CMDB/ITSM resolvers without forking.
