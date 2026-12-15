# ABOUTME: Defines the Scaleway deployment inputs for each MCP service.
# ABOUTME: Keeps custom domains opt-in so deployment does not require DNS changes.

variable "project_id" {
  description = "ID of the Scaleway project from bootstrap."
  type        = string
  nullable    = false

  validation {
    condition     = can(regex("^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$", var.project_id))
    error_message = "Set the project ID to the UUID from the bootstrap outputs."
  }
}

variable "region" {
  description = "Scaleway region for the containers and state bucket."
  type        = string
  default     = "fr-par"
}

variable "berlin_image" {
  description = "Published Berlin Open Data MCP image reference."
  type        = string
  nullable    = false
}

variable "datawrapper_image" {
  description = "Published Datawrapper MCP image reference."
  type        = string
  nullable    = false
}

variable "services" {
  description = "Resources and scaling limits for each MCP container."
  type = map(object({
    cpu_limit          = optional(number, 1120)
    memory_limit_bytes = optional(number, 2048000000)
    min_scale          = optional(number, 0)
    max_scale          = optional(number, 1)
  }))

  default = {
    berlin-open-data-mcp = {}
    datawrapper-mcp = {
      cpu_limit          = 560
      memory_limit_bytes = 1024000000
    }
  }

  validation {
    condition     = length(var.services) > 0 && length(setsubtract(keys(var.services), keys(local.images))) == 0
    error_message = "Configure at least one of berlin-open-data-mcp or datawrapper-mcp."
  }
}

variable "custom_domains" {
  description = "Optional DNS hostnames keyed by container name. Add the CNAME records before enabling this."
  type        = map(string)
  default     = {}

  validation {
    condition     = length(setsubtract(keys(var.custom_domains), keys(var.services))) == 0
    error_message = "Every custom domain must refer to a configured service."
  }
}
