# Read-only IAM for the gcp-core backend identity (docs/iam-permissions.md). Least privilege: grant only what the
# modes you enabled need. The identity is the Backstage backend's service account, used through Workload Identity
# Federation or an attached service account (no key). Plugins of the suite add their own write roles.

variable "backend_service_account" {
  description = "E-mail of the Backstage backend service account, e.g. <name>@<project-id>.iam.gserviceaccount.com"
  type        = string
}

variable "quota_project_id" {
  description = "Project billed for API quota (gcpCore.quotaProject)"
  type        = string
}

variable "organization_id" {
  description = "Organization id for the gcp-iam resolver search scope (empty = use folder_ids)"
  type        = string
  default     = ""
}

variable "folder_ids" {
  description = "Folder ids for the gcp-iam resolver search scope when organization_id is empty"
  type        = list(string)
  default     = []
}

variable "enable_gcp_iam_resolver" {
  description = "Grant what the gcp-iam access resolver needs (Cloud Asset Inventory searches)"
  type        = bool
  default     = true
}

locals {
  member = "serviceAccount:${var.backend_service_account}"
}

# x-goog-user-project: the caller needs serviceusage.services.use on the quota project.
# https://docs.cloud.google.com/docs/quotas/set-quota-project
resource "google_project_iam_member" "quota_consumer" {
  project = var.quota_project_id
  role    = "roles/serviceusage.serviceUsageConsumer"
  member  = local.member
}

# gcp-iam resolver: searchAllIamPolicies and searchAllResources on the organization or folders.
# https://docs.cloud.google.com/asset-inventory/docs/access-control
resource "google_organization_iam_member" "asset_viewer" {
  count  = var.enable_gcp_iam_resolver && var.organization_id != "" ? 1 : 0
  org_id = var.organization_id
  role   = "roles/cloudasset.viewer"
  member = local.member
}

resource "google_folder_iam_member" "asset_viewer" {
  for_each = var.enable_gcp_iam_resolver && var.organization_id == "" ? toset(var.folder_ids) : toset([])
  folder   = "folders/${each.value}"
  role     = "roles/cloudasset.viewer"
  member   = local.member
}

# Cloud Identity group membership reads (cloud-identity-group resolver, transitive group search) are granted in the
# Google Workspace / Cloud Identity admin console, not through IAM: see docs/iam-permissions.md.
