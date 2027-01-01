mock_provider "cloudflare" {
  mock_data "cloudflare_zone" {
    defaults = { account = { id = "11111111111111111111111111111111", name = "Test" } }
  }
  mock_data "cloudflare_zero_trust_organization" {
    defaults = { auth_domain = "unit-test.cloudflareaccess.com" }
  }
}

variables {
  allowed_email      = " Owner@Example.com "
  zone_name          = "example.com"
  dashboard_hostname = "fin.example.com"

  # The defaults, so that a local terraform.tfvars does not change the tests.
  account_id       = null
  demo_hostname    = null
  site_hostname    = null
  dashboard_name   = "Atoll"
  logo_url         = null
  session_duration = "30m"
  webhook_key      = null

  mcp_redirect_uris = null
}

run "dashboard_only_by_default" {
  assert {
    condition     = module.dashboard.application.domain == "fin.example.com" && module.dashboard.application.type == "self_hosted"
    error_message = "The dashboard needs an Access application on its hostname."
  }
  assert {
    condition     = cloudflare_zero_trust_access_policy.owner.decision == "allow"
    error_message = "The owner policy must allow, not bypass, sign-in."
  }
  assert {
    condition     = one(cloudflare_zero_trust_access_policy.owner.include).email.email == "owner@example.com"
    error_message = "Only the normalised owner email may be allowed."
  }
  assert {
    condition     = length(module.demo) == 0 && length(module.landing) == 0
    error_message = "The demo and landing site are off by default."
  }
  assert {
    condition     = length(cloudflare_zero_trust_access_application.monzo_hook) == 0
    error_message = "Nothing may skip sign-in by default."
  }
  assert {
    condition     = length(cloudflare_zero_trust_access_application.mcp) == 0 && output.mcp_audience == null
    error_message = "AI assistants have no address by default."
  }
  assert {
    condition     = output.access_issuer == "https://unit-test.cloudflareaccess.com" && output.account_id == "11111111111111111111111111111111"
    error_message = "The outputs must come from the zone's account and team."
  }
}

run "demo_and_site_share_the_owner_policy" {
  variables {
    demo_hostname = "demo.example.com"
    site_hostname = "example.com"
  }

  assert {
    condition = alltrue([
      for app in [module.dashboard, module.demo[0], module.landing[0]] :
      one(app.application.policies).id == cloudflare_zero_trust_access_policy.owner.id
    ])
    error_message = "Every application must use only the owner policy."
  }
  assert {
    condition     = module.demo[0].application.domain == "demo.example.com" && module.landing[0].application.domain == "example.com"
    error_message = "Each application must cover its own hostname."
  }
}

run "workers_dev_without_a_zone" {
  variables {
    zone_name          = null
    account_id         = "22222222222222222222222222222222"
    dashboard_hostname = "atoll.example.workers.dev"
  }

  assert {
    condition     = module.dashboard.application.account_id == "22222222222222222222222222222222"
    error_message = "A workers.dev deployment uses the given account."
  }
}

run "rejects_an_invalid_email" {
  command = plan
  variables { allowed_email = "everyone" }
  expect_failures = [var.allowed_email]
}

run "rejects_a_hostname_outside_the_zone" {
  command = plan
  variables { dashboard_hostname = "fin.example.org" }
  expect_failures = [var.dashboard_hostname]
}

run "rejects_a_lookalike_zone" {
  command = plan
  variables {
    zone_name          = "shop.example.com"
    dashboard_hostname = "fin.shop.example.com"
    demo_hostname      = "workshop.example.com"
  }
  expect_failures = [var.demo_hostname]
}

run "rejects_a_shared_hostname" {
  command = plan
  variables { site_hostname = "fin.example.com" }
  expect_failures = [var.site_hostname]
}

run "rejects_a_zone_with_an_account" {
  command = plan
  variables { account_id = "22222222222222222222222222222222" }
  expect_failures = [var.account_id]
}

run "rejects_an_insecure_logo" {
  command = plan
  variables { logo_url = "http://example.com/logo.svg" }
  expect_failures = [var.logo_url]
}

run "only_the_exact_hook_address_skips_sign_in" {
  variables { webhook_key = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1" }

  assert {
    condition     = cloudflare_zero_trust_access_application.monzo_hook[0].domain == "fin.example.com/hook/${var.webhook_key}"
    error_message = "The address must end in the whole key."
  }
}

run "rejects_a_short_webhook_key" {
  command = plan
  variables { webhook_key = "a1" }
  expect_failures = [var.webhook_key]
}

run "assistants_sign_in_separately_as_the_owner" {
  variables { mcp_redirect_uris = ["https://assistant.example.com/callback"] }

  assert {
    condition     = cloudflare_zero_trust_access_application.mcp[0].domain == "fin.example.com/mcp"
    error_message = "Assistants must reach only their own address."
  }
  assert {
    condition     = one(cloudflare_zero_trust_access_application.mcp[0].policies).id == cloudflare_zero_trust_access_policy.owner.id
    error_message = "Only the owner may connect an assistant."
  }
  assert {
    condition     = output.mcp_audience == cloudflare_zero_trust_access_application.mcp[0].aud && output.mcp_audience != output.access_audience
    error_message = "Assistants need an audience of their own."
  }
  assert {
    condition     = one(cloudflare_zero_trust_access_application.mcp[0].oauth_configuration.dynamic_client_registration.allowed_uris) == "https://assistant.example.com/callback"
    error_message = "Only the listed addresses may be returned to."
  }
}

run "assistants_on_this_computer_only" {
  variables { mcp_redirect_uris = [] }

  assert {
    condition     = length(cloudflare_zero_trust_access_application.mcp) == 1 && length(cloudflare_zero_trust_access_application.mcp[0].oauth_configuration.dynamic_client_registration.allowed_uris) == 0
    error_message = "An empty list turns assistants on without any other address."
  }
}

run "rejects_an_insecure_redirect" {
  command = plan
  variables { mcp_redirect_uris = ["http://example.com/callback"] }
  expect_failures = [var.mcp_redirect_uris]
}

run "rejects_a_wildcard_redirect" {
  command = plan
  variables { mcp_redirect_uris = ["https://*.example.com/callback"] }
  expect_failures = [var.mcp_redirect_uris]
}
