# ABOUTME: Creates or selects the deployment project and provisions its state bucket.
# ABOUTME: Grants the deployment identity access only to the deployment state prefix.

terraform {
  required_providers {
    scaleway = {
      source  = "scaleway/scaleway"
      version = "2.94.1"
    }
  }
}

variable "region" {
  description = "Scaleway region for Object Storage."
  type        = string
  default     = "fr-par"
}

variable "existing_project_id" {
  description = "Existing project to use instead of creating one."
  type        = string
  default     = null
}

variable "project_name" {
  description = "Name of the project when bootstrap creates it."
  type        = string
  default     = "open-data-mcps"
}

variable "bootstrap_principal" {
  description = "Bootstrap identity in Scaleway bucket policy format: user_id:<uuid> or application_id:<uuid>."
  type        = string
  default     = null
}

variable "deploy_application_id" {
  description = "IAM application UUID for deployment. Supply with bootstrap_principal after creating the application."
  type        = string
  default     = null

  validation {
    condition     = (var.deploy_application_id == null) == (var.bootstrap_principal == null)
    error_message = "Set both deploy_application_id and bootstrap_principal to enable the state bucket policy."
  }

  validation {
    condition     = var.deploy_application_id == null ? true : lower(coalesce(var.bootstrap_principal, "unset")) != "application_id:${lower(var.deploy_application_id)}"
    error_message = "Use separate identities for bootstrap and deployment."
  }
}

provider "scaleway" {
  region = var.region
}

resource "scaleway_account_project" "mcp" {
  count = var.existing_project_id == null ? 1 : 0
  name  = var.project_name
}

locals {
  project_id = var.existing_project_id == null ? scaleway_account_project.mcp[0].id : var.existing_project_id
}

resource "scaleway_object_bucket" "state" {
  name       = "mcp-state-${local.project_id}"
  project_id = local.project_id

  versioning {
    enabled = true
  }
}

resource "scaleway_object_bucket_policy" "state" {
  count = var.deploy_application_id == null ? 0 : 1

  bucket     = scaleway_object_bucket.state.id
  project_id = local.project_id
  policy = jsonencode({
    Version = "2023-04-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { SCW = var.bootstrap_principal }
        Action    = ["s3:*"]
        Resource  = [scaleway_object_bucket.state.name, "${scaleway_object_bucket.state.name}/*"]
      },
      {
        Effect    = "Allow"
        Principal = { SCW = "application_id:${var.deploy_application_id}" }
        Action    = ["s3:ListBucket", "s3:GetBucketLocation"]
        Resource  = scaleway_object_bucket.state.name
      },
      {
        Effect    = "Allow"
        Principal = { SCW = "application_id:${var.deploy_application_id}" }
        Action    = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource  = "${scaleway_object_bucket.state.name}/deployment/*"
      },
    ]
  })
}

output "project_id" {
  value = local.project_id
}

output "state_bucket" {
  value = scaleway_object_bucket.state.name
}

output "region" {
  value = var.region
}
