# One hostname that Cloudflare Access protects.
terraform {
  required_providers {
    cloudflare = {
      source = "cloudflare/cloudflare"
    }
  }
}

variable "account_id" {
  type     = string
  nullable = false
}

variable "hostname" {
  description = "A custom domain or a workers.dev address, without a protocol or path."
  type        = string
  nullable    = false

  validation {
    condition     = can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z][a-z0-9-]*$", var.hostname))
    error_message = "Enter a lowercase hostname without a protocol, path or wildcard."
  }
}

variable "name" {
  type     = string
  nullable = false
}

variable "logo_url" {
  type    = string
  default = null
}

variable "session_duration" {
  type     = string
  nullable = false
}

variable "policy_ids" {
  description = "Access policies in order of precedence."
  type        = list(string)
  nullable    = false

  validation {
    condition     = length(var.policy_ids) > 0
    error_message = "An application needs at least one policy."
  }
}

resource "cloudflare_zero_trust_access_application" "this" {
  account_id                 = var.account_id
  name                       = var.name
  type                       = "self_hosted"
  domain                     = var.hostname
  session_duration           = var.session_duration
  enable_binding_cookie      = true
  app_launcher_visible       = true
  logo_url                   = var.logo_url
  http_only_cookie_attribute = true

  policies = [for index, id in var.policy_ids : {
    id         = id
    precedence = index + 1
  }]
}

output "audience" {
  value = cloudflare_zero_trust_access_application.this.aud
}

output "application" {
  description = "The settings the tests check."
  value = {
    account_id = cloudflare_zero_trust_access_application.this.account_id
    domain     = cloudflare_zero_trust_access_application.this.domain
    type       = cloudflare_zero_trust_access_application.this.type
    policies   = cloudflare_zero_trust_access_application.this.policies
  }
}
