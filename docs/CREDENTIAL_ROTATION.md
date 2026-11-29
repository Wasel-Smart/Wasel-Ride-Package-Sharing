# Credential Rotation Guide

This document outlines the required manual actions for rotating credentials used by the Wasel application. These credentials cannot be auto-rotated and require manual intervention.

## Critical Credentials Requiring Manual Rotation

### 1. Supabase Service Role Key
- **Location**: `SUPABASE_SERVICE_ROLE_KEY` environment variable
- **Rotation Frequency**: Every 90 days (recommended)
- **Process**:
  1. Go to Supabase Dashboard → Settings → API
  2. Generate new service role key
  3. Update in all deployment environments (Vercel, Azure, local .env)
  4. Restart all edge functions and workers
  5. Verify all services can connect to Supabase

### 2. Supabase anon / publishable key (client-visible)
- **Location**: `SUPABASE_ANON_KEY` (legacy) or `SUPABASE_PUBLISHABLE_KEY` / `sb_publishable_...`
- **Classification**: Public client identifier, not a privileged secret. It is expected to appear in browser/mobile builds.
- **Rotation Frequency**: No routine 90-day rotation solely because it appears in Git. Rotate only to replace a legacy key/JWT signing configuration, retire an old project key, or respond to a broader key compromise.
- **Process**:
  1. Confirm the key is the intended anon/publishable key, not `service_role`, a secret key, or JWT signing material.
  2. Verify RLS is enabled and policies prevent unauthorized access.
  3. If rotating, use Supabase Dashboard → Settings → API Keys, update frontend/mobile build variables, rebuild and smoke-test.
  4. Do not report a public anon key as a leaked privileged secret; record the classification and evidence.

### 3. Supabase JWT signing secret / signing keys
- **Location**: Supabase Auth JWT signing configuration
- **Classification**: Critical signing material. Treat exposure as compromise.
- **Process**:
  1. Review the active signing-key configuration and follow Supabase's supported rotation/rollover procedure.
  2. Plan session/token invalidation and service disruption before changing legacy JWT signing secrets.
  3. Update any services that verify or mint tokens with a custom secret; prefer supported asymmetric signing keys and JWKS verification where available.
  4. Verify authentication, Edge Function authorization and old-token behavior; document the transition and revoke the compromised key.

### 4. Database Password (PostgreSQL)
- **Location**: Supabase project settings
- **Rotation Frequency**: Every 90 days
- **Process**:
  1. Go to Supabase Dashboard → Settings → Database
  2. Reset database password
  3. Update connection strings in all services
  4. Restart all services

### 5. Stripe API Keys
- **Location**: `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`
- **Rotation Frequency**: Every 90 days
- **Process**:
  1. Go to Stripe Dashboard → Developers → API Keys
  2. Roll secret key (creates new one, old one valid for 24h)
  3. Update in all environments
  4. Update webhook signing secret if rotating

### 6. SendGrid API Key
- **Location**: `SENDGRID_API_KEY`
- **Rotation Frequency**: Every 90 days
- **Process**:
  1. Go to SendGrid Dashboard → Settings → API Keys
  2. Create new key with same permissions
  3. Update in all environments
  4. Delete old key after verification

### 7. Twilio Credentials
- **Location**: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`
- **Rotation Frequency**: Every 90 days
- **Process**:
  1. Go to Twilio Console → Account → API Keys & Tokens
  2. Create new API key/secret
  3. Update in all environments
  4. Delete old key after verification

### 8. Clerk/JWT Signing Keys
- **Location**: `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`
- **Rotation Frequency**: Every 90 days
- **Process**:
  1. Go to Clerk Dashboard → API Keys
  2. Rotate secret key
  3. Update in all environments
  4. Update JWT template if needed

### 9. Azure/Cloud Provider Credentials
- **Location**: Various (Azure CLI, GitHub Actions secrets, Vercel env vars)
- **Rotation Frequency**: Per provider recommendations
- **Process**:
  1. Follow provider-specific rotation procedures
  2. Update in CI/CD pipelines
  3. Update in deployment environments

### 10. Edge Function Secrets
- **Location**: Supabase Dashboard → Edge Functions → Secrets
- **Rotation Frequency**: Every 90 days
- **Process**:
  1. Update each secret in Supabase Dashboard
  2. Redeploy affected edge functions
  3. Verify function logs for errors

### 11. Worker Secrets
- **Location**: `OUTBOX_WORKER_SECRET`, `EVENT_BROKER_WORKER_SECRET`
- **Rotation Frequency**: Every 90 days
- **Process**:
  1. Generate new secure random strings
  2. Update in Supabase Edge Function secrets
  3. Update in worker deployment configs
  4. Restart workers

### 12. CliQ / bank-acquirer API key
- **Location**: provider-issued CliQ merchant/API credential, stored only as a Supabase Edge Function secret (for example `CLIQ_API_KEY`).
- **Process**:
  1. Request a replacement from the contracted bank/acquirer or JoPACC participant. Do not generate a key locally or assume a self-service endpoint exists.
  2. Confirm sandbox and production credentials are distinct and the merchant/account scope is correct.
  3. Set the replacement in Supabase Edge Function secrets and any authorized worker environment.
  4. Run a sandbox checkout/callback verification and confirm signature/authentication behavior.
  5. Revoke the old provider credential and record the provider confirmation.
- **Release gate**: do not mark rotated until the provider confirms the old key is invalid and the new key succeeds. Never include the value in a ticket or report.

## Rotation Checklist

- [ ] Inventory all credentials in use
- [ ] Set calendar reminders for 90-day rotations
- [ ] Document rotation procedure for each credential
- [ ] Test rotation in staging first
- [ ] Coordinate rotation across all environments
- [ ] Verify all services work post-rotation
- [ ] Update documentation with new rotation dates
- [ ] Audit access logs for unusual activity post-rotation

## Emergency Rotation

If a credential is compromised:
1. Immediately revoke the compromised credential
2. Generate replacement
3. Deploy replacement to all environments
4. Monitor for unauthorized access attempts
5. Rotate all related credentials as precaution
6. Document incident and response

## Automation Opportunities

While full auto-rotation isn't possible for all credentials, these can be partially automated:
- Use HashiCorp Vault or Azure Key Vault for secret storage
- Implement secret rotation operators for Kubernetes workloads
- Use Supabase Management API for programmatic key rotation
- Set up monitoring alerts for credential expiration