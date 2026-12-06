# IAM permissions of gcp-core

Public contract (D12). gcp-core reads; writes are made by the suite plugins, through `shadowWrite()`, with the roles
each plugin documents in its own `docs/iam-permissions.md`. Grant only what the modes you enabled need. The identity is
the Backstage backend's service account, through Workload Identity Federation or an attached service account
(Application Default Credentials, [ADC](https://docs.cloud.google.com/docs/authentication/application-default-credentials));
never a key file. Terraform: [`templates/terraform/`](../templates/terraform/main.tf).

| When | Permission (role) | On | Why | Source |
|---|---|---|---|---|
| Always with `clients.mode: google` and a `quotaProject` | `serviceusage.services.use` (`roles/serviceusage.serviceUsageConsumer`) | the quota project | Bill API quota to that project (`x-goog-user-project`) | [Set the quota project](https://docs.cloud.google.com/docs/quotas/set-quota-project) |
| `accessResolver` uses `gcp-iam` | `cloudasset.assets.searchAllIamPolicies`, `cloudasset.assets.searchAllResources` (`roles/cloudasset.viewer`) | the organization or the folders of `gcpIam.searchScope` | Find the projects where the user or their groups hold a read or configure role | [Cloud Asset Inventory access control](https://docs.cloud.google.com/asset-inventory/docs/access-control) |
| `accessResolver` uses `gcp-iam` (project metadata, folder ancestry) | `resourcemanager.projects.get`, `resourcemanager.folders.get` (`roles/browser`) | the same scope | Display names, labels, parent folders for the scope guard | [Resource Manager roles](https://docs.cloud.google.com/resource-manager/docs/access-control-proj) |
| `accessResolver` uses `cloud-identity-group`, or `gcp-iam` with group bindings | Read group memberships (Cloud Identity Groups API) | the Cloud Identity / Google Workspace account | Expand the user's groups transitively | [Cloud Identity Groups API setup](https://docs.cloud.google.com/identity/docs/how-to/setup) — LOT-002 confirms the minimum admin role or group setting and updates this row |
| A suite plugin uses `clients.serviceUsage` reads | `serviceusage.services.list`, `serviceusage.services.get` (`roles/serviceusage.serviceUsageViewer`) | the projects in scope | List enabled APIs | [Service Usage access control](https://docs.cloud.google.com/service-usage/docs/access-control) |
| A suite plugin uses `clients.bigQuery` | `bigquery.jobs.create` (`roles/bigquery.jobUser`) on the job project; `bigquery.tables.getData` (`roles/bigquery.dataViewer`) on the datasets read | the job project; the datasets | Run read-only parameterised queries (usage, billing export) | [BigQuery IAM roles](https://docs.cloud.google.com/bigquery/docs/access-control) |

Not needed by gcp-core: any `setIamPolicy`, any write on projects, any key creation. Third-party systems (Jira, GitLab,
GitHub, the HTTP directory, SMTP) use the tokens of `templates/app-config.example.yaml`, from environment variables;
give each the narrowest scope its mode needs (for example a GitLab project access token with `api` on the GitOps
repository only).
