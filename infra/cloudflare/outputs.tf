output "account_id" {
  description = "Value for accountId in deployment.json."
  value       = local.account_id
}

output "access_issuer" {
  description = "Value for the Worker ACCESS_ISSUER secret."
  value       = "https://${trimprefix(trimsuffix(data.cloudflare_zero_trust_organization.team.auth_domain, "/"), "https://")}"
}

output "access_audience" {
  description = "Value for the Worker ACCESS_AUD secret."
  value       = module.dashboard.audience
}

output "access_allowed_email" {
  description = "Value for the Worker ACCESS_ALLOWED_EMAIL secret."
  value       = local.allowed_email
  sensitive   = true
}

output "mcp_audience" {
  description = "Value for the Worker ACCESS_MCP_AUD secret. Null unless mcp_redirect_uris is set."
  value       = one(cloudflare_zero_trust_access_application.mcp[*].aud)
}
