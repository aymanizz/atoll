variable "allowed_email" {
  description = "The one email address allowed to sign in."
  type        = string
  nullable    = false
  sensitive   = true

  validation {
    condition     = can(regex("^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$", trimspace(var.allowed_email)))
    error_message = "Enter one valid email address."
  }
}

variable "zone_name" {
  description = "The Cloudflare zone that holds your custom hostnames, such as example.com. Leave unset to use only workers.dev addresses."
  type        = string
  default     = null

  validation {
    condition     = var.zone_name == null || can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z][a-z0-9-]*$", var.zone_name))
    error_message = "Enter a lowercase domain without a protocol or path, such as example.com."
  }
}

variable "account_id" {
  description = "The Cloudflare account ID. Needed only when zone_name is unset, because a zone already identifies its account."
  type        = string
  default     = null

  validation {
    condition     = var.account_id == null || can(regex("^[0-9a-f]{32}$", var.account_id))
    error_message = "An account ID is 32 lowercase hexadecimal characters."
  }

  validation {
    condition     = (var.account_id == null) != (var.zone_name == null)
    error_message = "Set either zone_name or account_id, not both."
  }
}

variable "dashboard_hostname" {
  description = "Where the dashboard is served, such as fin.example.com or atoll.example.workers.dev."
  type        = string
  nullable    = false

  validation {
    condition     = endswith(var.dashboard_hostname, ".workers.dev") || var.dashboard_hostname == var.zone_name || endswith(var.dashboard_hostname, ".${coalesce(var.zone_name, "workers.dev")}")
    error_message = "The dashboard hostname must be in zone_name or end in .workers.dev."
  }
}

variable "demo_hostname" {
  description = "Where the demo is served. Leave unset if you do not deploy it."
  type        = string
  default     = null

  validation {
    condition     = var.demo_hostname == null || try(endswith(var.demo_hostname, ".workers.dev") || var.demo_hostname == var.zone_name || endswith(var.demo_hostname, ".${coalesce(var.zone_name, "workers.dev")}"), false)
    error_message = "The demo hostname must be in zone_name or end in .workers.dev."
  }

  validation {
    condition     = var.demo_hostname == null || var.demo_hostname != var.dashboard_hostname
    error_message = "The demo needs a different hostname from the dashboard."
  }
}

variable "site_hostname" {
  description = "Where the landing site is served. Leave unset if you do not deploy it."
  type        = string
  default     = null

  validation {
    condition     = var.site_hostname == null || try(endswith(var.site_hostname, ".workers.dev") || var.site_hostname == var.zone_name || endswith(var.site_hostname, ".${coalesce(var.zone_name, "workers.dev")}"), false)
    error_message = "The site hostname must be in zone_name or end in .workers.dev."
  }

  validation {
    condition     = var.site_hostname == null || !contains([var.dashboard_hostname, coalesce(var.demo_hostname, "none")], var.site_hostname)
    error_message = "The landing site needs a different hostname from the dashboard and demo."
  }
}

variable "dashboard_name" {
  description = "The name shown on the Access sign-in page and in the App Launcher."
  type        = string
  default     = "Atoll"
  nullable    = false

  validation {
    condition     = trimspace(var.dashboard_name) != ""
    error_message = "Enter a name."
  }
}

variable "logo_url" {
  description = "A public HTTPS image for the App Launcher tile. Optional."
  type        = string
  default     = null

  validation {
    condition     = var.logo_url == null || can(regex("^https://", var.logo_url))
    error_message = "The logo must be an https:// address."
  }
}

variable "session_duration" {
  description = "How long a sign-in lasts, such as 30m or 6h."
  type        = string
  default     = "30m"
  nullable    = false

  validation {
    condition     = can(regex("^[1-9][0-9]*(m|h)$", var.session_duration))
    error_message = "Enter a number of minutes or hours, such as 30m or 6h."
  }
}

variable "webhook_key" {
  description = "The secret part of the address where Monzo reports changes. Leave unset to go without live updates."
  type        = string
  default     = null
  sensitive   = true

  validation {
    condition     = var.webhook_key == null || can(regex("^[0-9a-f]{64}$", var.webhook_key))
    error_message = "Use the output of: openssl rand -hex 32"
  }
}

variable "mcp_redirect_uris" {
  description = "Lets AI assistants connect, and lists where they may return to after sign-in. Apps on your own computer always may, so an empty list allows only those. Leave unset to go without."
  type        = list(string)
  default     = null

  validation {
    condition     = var.mcp_redirect_uris == null || alltrue([for uri in coalesce(var.mcp_redirect_uris, []) : can(regex("^[a-z][a-z0-9+.-]*://[^[:space:]*]+$", uri)) && !startswith(uri, "http://")])
    error_message = "Enter whole addresses without wildcards, such as https://assistant.example.com/callback."
  }
}
