terraform {
  required_version = ">= 1.9, < 2.0"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.29.0"
    }
  }
}

locals {
  allowed_email = lower(trimspace(var.allowed_email))
  account_id    = var.zone_name == null ? var.account_id : data.cloudflare_zone.domain[0].account.id
}

# Fails unless the token can read exactly one active zone with this name.
data "cloudflare_zone" "domain" {
  count = var.zone_name == null ? 0 : 1

  filter = {
    name   = var.zone_name
    status = "active"
  }
}

data "cloudflare_zero_trust_organization" "team" {
  account_id = local.account_id
}

# One reusable policy covers every hostname below.
resource "cloudflare_zero_trust_access_policy" "owner" {
  account_id = local.account_id
  name       = "${var.dashboard_name} owner"
  decision   = "allow"

  include = [{
    email = { email = local.allowed_email }
  }]
}

# Replacing this application changes its audience and locks out the Worker until ACCESS_AUD is updated.
module "dashboard" {
  source = "./modules/access-app"

  account_id       = local.account_id
  hostname         = var.dashboard_hostname
  name             = var.dashboard_name
  logo_url         = var.logo_url
  session_duration = var.session_duration
  policy_ids       = [cloudflare_zero_trust_access_policy.owner.id]
}

# Monzo reports changes here and cannot sign in. Only this exact address skips sign-in, and the key in it is a secret.
resource "cloudflare_zero_trust_access_application" "monzo_hook" {
  count = nonsensitive(var.webhook_key != null) ? 1 : 0

  account_id           = local.account_id
  name                 = "${var.dashboard_name} updates from Monzo"
  type                 = "self_hosted"
  domain               = "${var.dashboard_hostname}/hook/${var.webhook_key}"
  app_launcher_visible = false

  policies = [{
    name       = "Everyone"
    decision   = "bypass"
    precedence = 1
    include    = [{ everyone = {} }]
  }]
}

# AI assistants sign in here with OAuth, which Access handles. The audience differs from the dashboard's, so what an
# assistant is given opens nothing else.
resource "cloudflare_zero_trust_access_application" "mcp" {
  count = var.mcp_redirect_uris == null ? 0 : 1

  account_id           = local.account_id
  name                 = "${var.dashboard_name} assistants"
  type                 = "self_hosted"
  domain               = "${var.dashboard_hostname}/mcp"
  session_duration     = var.session_duration
  app_launcher_visible = false

  policies = [{
    id         = cloudflare_zero_trust_access_policy.owner.id
    precedence = 1
  }]

  oauth_configuration = {
    enabled = true
    dynamic_client_registration = {
      enabled                = true
      allow_any_on_localhost = true
      allow_any_on_loopback  = true
      allowed_uris           = var.mcp_redirect_uris
    }
    grant = {
      access_token_lifetime = "15m"
      session_duration      = "336h"
    }
  }
}

module "demo" {
  source = "./modules/access-app"
  count  = var.demo_hostname == null ? 0 : 1

  account_id       = local.account_id
  hostname         = var.demo_hostname
  name             = "Atoll demo"
  logo_url         = var.logo_url
  session_duration = var.session_duration
  policy_ids       = [cloudflare_zero_trust_access_policy.owner.id]
}

module "landing" {
  source = "./modules/access-app"
  count  = var.site_hostname == null ? 0 : 1

  account_id       = local.account_id
  hostname         = var.site_hostname
  name             = "Atoll site"
  logo_url         = var.logo_url
  session_duration = var.session_duration
  policy_ids       = [cloudflare_zero_trust_access_policy.owner.id]
}

# Deployments made before the module existed keep the same application.
moved {
  from = cloudflare_zero_trust_access_application.dashboard
  to   = module.dashboard.cloudflare_zero_trust_access_application.this
}
