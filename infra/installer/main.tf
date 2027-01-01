# The registration that lets the Atoll installer offer "Sign in with Cloudflare".
# Only the people who run the installer need this. Someone deploying a dashboard does not.
terraform {
  required_version = ">= 1.9, < 2.0"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.29.0"
    }
  }
}

variable "account_id" {
  description = "The Cloudflare account that owns the installer."
  type        = string
  nullable    = false

  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.account_id))
    error_message = "Enter the 32 character account ID."
  }
}

variable "redirect_uris" {
  description = "Where Cloudflare sends people after they approve, such as https://atoll.example.com/install/callback."
  type        = list(string)
  nullable    = false
}

variable "logo_uri" {
  description = "A picture for Cloudflare's approval page, at an address that opens without signing in. Needed before the registration can be public."
  type        = string
  default     = null

  validation {
    condition     = var.logo_uri == null || can(regex("^https://", var.logo_uri))
    error_message = "The logo's address must start with https://."
  }
}

variable "private_site" {
  description = "Whether the landing site is behind Access. Its version file then needs a way past the sign-in."
  type        = bool
  default     = false
}

locals {
  hostname = regex("^https://([^/]+)/", var.redirect_uris[0])[0]
}

# Private, because visibility is not set: only members of this account can approve it. Making it public is permanent.
resource "cloudflare_oauth_client" "installer" {
  account_id    = var.account_id
  client_name   = "Atoll installer"
  redirect_uris = var.redirect_uris
  logo_uri      = var.logo_uri

  # Cloudflare asks for proof that you own this domain before the registration can be public. After that, it is fixed.
  client_uri = "https://${local.hostname}"

  # Access lasts for one short sign-in, as there is no refresh token. PKCE replaces a client secret.
  grant_types                = ["authorization_code"]
  response_types             = ["code"]
  token_endpoint_auth_method = "none"

  # Only what an installation needs.
  scopes = [
    "account-settings.read",
    "workers-scripts.write",
    "access-org.write",
    "access-idp.write",
    "access-app.write",
    "access-policy.write",
  ]

  lifecycle {
    # Replacing it would change the client ID that the installer uses.
    prevent_destroy = true

    # Cloudflare fills in the first two. Without this, provider 5.29 tries to replace the registration on every run.
    # It also keeps its own copy of the logo, at another address. To change the logo, take logo_uri out of here first.
    ignore_changes = [oauth_client_id, visibility, logo_uri]
  }
}

# Dashboards in other accounts read this file to notice updates, so it needs no sign-in even when the rest of the site
# does. It holds only a version and a commit ID.
resource "cloudflare_zero_trust_access_application" "version_file" {
  count = var.private_site ? 1 : 0

  account_id           = var.account_id
  name                 = "Atoll version file"
  type                 = "self_hosted"
  domain               = "${local.hostname}/install/version.json"
  app_launcher_visible = false

  policies = [{
    name       = "Everyone"
    decision   = "bypass"
    precedence = 1
    include    = [{ everyone = {} }]
  }]
}

output "domain_verification" {
  description = "How far Cloudflare is with checking the domain."
  value       = cloudflare_oauth_client.installer.client_uri_verification
}

output "client_id" {
  value = cloudflare_oauth_client.installer.client_id
}
