# ABOUTME: Runs the published MCP images on Scaleway Serverless Containers.
# ABOUTME: Exposes HTTPS URLs for the MCP client and health check.

terraform {
  backend "s3" {
    key          = "deployment/terraform.tfstate"
    use_lockfile = true
  }

  required_providers {
    scaleway = {
      source  = "scaleway/scaleway"
      version = "2.94.1"
    }
  }
}

provider "scaleway" {
  region     = var.region
  project_id = var.project_id
}

resource "scaleway_container_namespace" "mcp" {
  name = "open-data-mcps-tofu"
}

resource "scaleway_container" "mcp" {
  for_each = var.services

  namespace_id = scaleway_container_namespace.mcp.id
  name         = each.key
  image        = local.images[each.key]
  port         = 8080

  privacy                = "public"
  https_connections_only = true
  cpu_limit              = each.value.cpu_limit
  memory_limit_bytes     = each.value.memory_limit_bytes
  min_scale              = each.value.min_scale
  max_scale              = each.value.max_scale

  liveness_probe {
    http {
      path = "/health"
    }
    failure_threshold = 3
    interval          = "30s"
    timeout           = "5s"
  }
}

resource "scaleway_container_domain" "mcp" {
  for_each = var.custom_domains

  container_id = scaleway_container.mcp[each.key].id
  hostname     = each.value
}

locals {
  images = {
    berlin-open-data-mcp = var.berlin_image
    datawrapper-mcp      = var.datawrapper_image
  }

  endpoints = {
    for name, container in scaleway_container.mcp :
    name => contains(keys(var.custom_domains), name) ? "https://${scaleway_container_domain.mcp[name].hostname}" : container.public_endpoint
  }
}

output "default_hostnames" {
  description = "Scaleway hostnames to use as CNAME targets."
  value = {
    for name, container in scaleway_container.mcp :
    name => trimprefix(container.public_endpoint, "https://")
  }
}

output "mcp_urls" {
  value = { for name, endpoint in local.endpoints : name => "${endpoint}/mcp" }
}

output "health_urls" {
  value = { for name, endpoint in local.endpoints : name => "${endpoint}/health" }
}
