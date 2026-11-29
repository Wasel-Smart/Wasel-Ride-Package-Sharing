# Wasel production security checklist

**Status: BLOCKED — credentials were previously committed to Git history. Treat every
credential present in the affected historical environment files as compromised until
rotated at its provider, updated in every runtime, and old values revoked.**

Do not paste secrets into GitHub issues, pull requests, source files, or chat.

## Required credential rotation

- ❌ Supabase project JWT signing secret: rotate in Supabase, then verify all sessions and JWT consumers.
- ❌ Supabase anon/publishable and service-role keys: rotate, update Vercel and Edge Function consumers, then revoke old keys.
- ❌ Stripe API secret key: rotate the active key and update server-side runtime secrets.
- ❌ Stripe webhook signing secret: rotate the endpoint secret and verify signed webhook delivery and replay protection.
- ❌ Twilio Account Auth Token and API key pair: rotate, update Supabase Edge Function secrets, and verify SMS/Verify requests.
- ❌ CliQ/JOPACC merchant credentials and webhook signing secret: rotate with the contracted provider and validate against a signed sandbox callback before enabling live payments.
- ❌ Any other third-party credentials found in historical `.env.production*` files: rotate with the owning provider.

## Runtime and deployment verification

- ❌ Confirm every rotated value is present only in the correct provider secret store (Vercel or Supabase Edge Function secrets), never in `VITE_*` variables or source control.
- ❌ Redeploy/restart every consumer after rotation and verify no request uses an old credential.
- ❌ Revoke old credentials only after the new values are confirmed active across all consumers.
- ❌ Run the full Twilio OTP test with a phone number controlled by the operator: SMS delivered, wrong OTP rejected, correct OTP accepted, reused OTP rejected, and expired OTP rejected.
- ❌ Run Stripe test-mode payment, signed webhook, duplicate-event replay, refund, and dispute tests.
- ❌ Run CliQ signed sandbox callback tests and confirm whether amounts are expressed in JOD or fils before enabling live top-ups.
- ❌ Confirm production Vercel environment variables and successful deployment, then run production smoke tests.
- ❌ Confirm database backup, restore rehearsal, monitoring alerts, and rollback procedure.

## Completion evidence

For each item, record the provider change date, responsible operator, affected runtime, verification result, and revocation confirmation in a restricted operational record. Never record the secret value itself.

This checklist is intentionally fail-closed. Replace each `❌` only after the corresponding provider-side action and verification have actually completed.
