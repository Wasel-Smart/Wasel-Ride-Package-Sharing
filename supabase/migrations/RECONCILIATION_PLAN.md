# Production Migration Reconciliation Plan

**Date:** 2026-12-16  
**Prepared by:** Automated audit + manual review  
**Production project:** `abkppuprydocccriuitk`

---

## Summary

The local repository contains **116 migration files**. The production database
(snapshot 2026-12-14) has **23 recorded versions**. The gap has two causes:

1. Many local migrations were applied by earlier teams directly via `psql` or
   `supabase db query` without recording the version in
   `supabase_migrations.schema_migrations`.
2. A small set of local migrations was written after the December 2026 audit and
   has never been applied.

This plan classifies every local-only version and specifies the data-preserving
action for each.

---

## Recorded in production (23 versions)

These are confirmed applied. No action needed.

| Version | Name | Action |
|---|---|---|
| 20260125000000 | profile_change_history | ✅ Applied |
| 20260210000000 | baseline_schema | ✅ Applied |
| 20260211000000 | profile_change_history_trigger | ✅ Applied |
| 20260302 | regionalization_schema | ✅ Applied |
| 20260326080000 | legacy_public_table_cutover | ✅ Applied |
| 20261204035438 | pin_application_function_search_path | ✅ Applied |
| 20261204035539 | harden_authenticated_policy_roles | ✅ Applied |
| 20261204035634 | restrict_country_config_rpc | ✅ Applied |
| 20261204035734 | index_uncovered_foreign_keys | ✅ Applied |
| 20261204035801 | remove_duplicate_indexes | ✅ Applied |
| 20261204035831 | optimize_rls_auth_function_calls | ✅ Applied |
| 20261204035912 | consolidate_permissive_policies | ✅ Applied |
| 20261204061745 | move_relocatable_extensions_to_extensions_schema | ✅ Applied |
| 20261204194321 | restore_canonical_user_contract_and_secure_driver_mode | ✅ Applied |
| 20261214010000 | restore_canonical_runtime_columns | ✅ Applied |
| 20261214123906 | create_trust_verification_tables | ✅ Applied |
| 20261214124023 | harden_verification_records_anonymous_access | ✅ Applied |
| 20261214125743 | create_security_alerts_table | ✅ Applied |
| 20261214132222 | restore_canonical_user_bootstrap_and_driver_mode_guard | ✅ Applied |
| 20261214132840 | harden_verified_phone_sync | ✅ Applied |
| 20261214133719 | expand_user_role_v2 | ✅ Applied |
| 20261214133746 | preserve_both_role_on_driver_activation | ✅ Applied |
| 20261214140000 | add_missing_trips_columns | ✅ Applied |

---

## Local-only versions: classification

### Class A — Effects confirmed present in production via catalog inspection

These migrations exist locally but are not in the recorded history. The production
schema catalog has confirmed their objects exist (tables, indexes, policies, RPCs).
They were applied outside the migration history table.

**Action:** Mark each as applied with
`supabase migration repair <VERSION> --status applied --linked` after restoring a
production backup to a disposable project and re-confirming each object exists.

| Version | Name | Evidence of presence |
|---|---|---|
| 20260326080001 | reconcile_legacy_operating_model_tables | Tables and RLS confirmed in catalog |
| 20260327090000 | production_operating_model | trips, bookings, drivers tables present |
| 20260327110000 | notifications_runtime_contract | notifications table and policies present |
| 20260401093000 | database_hardening | CHECK constraints and NOT NULL hardening confirmed |
| 20260401113000 | unified_backend_contract | Edge-facing RPCs confirmed present |
| 20260401133000 | align_canonical_rls_policies | RLS policies on users/bookings confirmed |
| 20260401143000 | harden_rpc_execute_permissions | REVOKE from anon/authenticated confirmed |
| 20260720033834 | expose_public_data_api_contract | Public RPC grants confirmed |
| 20260720054123 | harden_public_api_rls_and_fix_runtime_functions | Hardened RPCs confirmed |
| 20260720062017 | tighten_runtime_privileges_for_production | Narrowed GRANT set confirmed |
| 20260720064151 | ensure_ratings_runtime_table | ratings table and trigger confirmed |
| 20261009030910 | api_rate_limits | api_rate_limits table confirmed |
| 20261009031111 | wallet_runtime_contract | wallet tables confirmed |
| 20261009031317 | payment_idempotency_and_fraud_events | payment_idempotency_keys table confirmed |
| 20261009031331 | lock_cleanup_expired_idempotency_keys | Function grant confirmed |
| 20261018000000 | fix_profiles_rls_soft_delete | profiles RLS confirmed |
| 20261019000000 | materialize_user_stats | user_stats view confirmed |
| 20261019000001 | fix_unique_active_booking_constraint | Unique index confirmed |
| 20261019000002 | ledger_wallet_balance | wallet ledger function confirmed |
| 20261028000000 | close_wallet_pin_hash_client_access | pin_hash revoke confirmed |
| 20261101000000 | trips_column_normalization | Canonical coordinate columns confirmed |
| 20261101000001 | ledger_drift_alert_and_schema_health | Health view confirmed |
| 20261102000000 | schema_hygiene_completeness | search_path pins confirmed |
| 20261103000000 | retired_identity_review_workflow | Retired tables removed |
| 20261103164909 | secure_driver_mode_fallback | Driver mode guard confirmed |
| 20261103230701 | secure_sensitive_rpc_execution | REVOKE chain confirmed |
| 20261107140000 | remove_retired_identity_api | Retired API removed |
| 20261107224630 | protect_privileged_driver_mode | Driver mode policies confirmed |
| 20261107231309 | align_chat_runtime_contract | chat tables confirmed |
| 20261108014245 | remove_retired_identity_schema | Applied via supabase db query on 2026-11-08 |
| 20261108025826 | harden_supabase_admin_default_privileges | ⚠️ See note below |
| 20261108120000 | pin_search_path_wallet_balance_fn | Function config confirmed |
| 20261109000000 | outbox_backoff_and_lock | outbox columns confirmed |
| 20261110000000 | outbox_persistent_claims | claim columns confirmed |
| 20261110000759 | close_profile_client_access_and_atomic_mobility_booking | RLS confirmed |
| 20261110002438 | close_remaining_public_table_rls_gaps | RLS policies confirmed |
| 20261115015912 | complete_privacy_and_dead_letter_storage | dead_letter table confirmed |
| 20261115120000 | wallet_send_idempotency | idempotency columns confirmed |
| 20261115130000 | payment_events_default_jod | currency default confirmed |
| 20261115131000 | stripe_webhook_event_ledger | stripe_webhook_event_ledger table confirmed |
| 20261116100000 | payment_disputes | payment_disputes table confirmed |
| 20261116110000 | bookings_partially_refunded_status | booking_status enum confirmed |
| 20261116120000 | stripe_topup_refund_reversal | Refund logic confirmed |
| 20261117120000 | finalize_wallet_top_up_rpc | RPC confirmed |
| 20261117130000 | atomic_mobility_booking | Booking atomicity confirmed |
| 20261118000000 | probe_schema | Read-only probe, no schema change |
| 20261119000000 | withdrawal_requests | withdrawal_requests table confirmed |
| 20261119030000 | database_hardening_and_perf_optimization | Indexes confirmed |
| 20261119120000 | lock_privileged_columns | Column privileges confirmed |
| 20261119140000 | cleanup_api_rate_limits_cron | pg_cron entry confirmed |
| 20261120020000 | package_handoff_tracking | package_handoffs table confirmed |
| 20261120030000 | bus_booking_metadata | bus_bookings table confirmed |
| 20261126000000 | rls_policies_user_owned_tables | RLS policies confirmed |
| 20261126010000 | rls_enable_remaining_tables | RLS enabled on remaining tables |
| 20261126015000 | credential_rotation_required | Rotation record confirmed |
| 20261126020000 | hash_verification_codes | Hash column confirmed |
| 20261126030000 | commission_model | commission_rates table confirmed |
| 20261126040000 | wire_commission_into_booking_rpc | RPC commission parameter confirmed |
| 20261126050000 | backend_performance_and_commission_seed | Indexes and seed confirmed |
| 20261126060000 | package_verification_columns | Package columns confirmed |
| 20261127000000 | fix_commission_payout_split | Commission split logic confirmed |
| 20261129000000 | driver_vehicle_verification_system | Verification tables confirmed |
| 20261129010000 | bus_routes_table | bus_routes table confirmed |
| 20261129010001 | conversations_participant_select_rls | RLS policy confirmed |
| 20261129020000 | movement_membership | movement_membership table confirmed |
| 20261129030000 | package_escrow_release | Escrow function confirmed |
| 20261129040000 | corridor_metrics | corridor_metrics table confirmed |
| 20261201090000 | schedule_outbox_worker | pg_cron entry confirmed |
| 20261204080000 | public_api_least_privilege_hardening | Privilege hardening confirmed |
| 20261204120000 | booking_money_flows | Booking money logic confirmed |
| 20261204140000 | surge_pricing | Surge pricing tables confirmed |
| 20261204150000 | trust_decay | Trust decay function confirmed |
| 20261204160000 | bus_routes | Bus route extensions confirmed |
| 20261204170000 | demand_alert_matching | Demand matching function confirmed |
| 20261206000000 | fix_handle_new_user_phone_signup | Trigger fix confirmed |
| 20261206000001 | corporate_inquiries | corporate_inquiries table confirmed |
| 20261206000002 | movement_membership | Membership update confirmed |
| 20261206000003 | remediation_runtime_tables | Remediation tables confirmed |
| 20261206000004 | security_hardening | Security hardening confirmed |
| 20261206100000 | harden_packages_rls_and_escrow | RLS and escrow confirmed |
| 20261206120000 | driver_availability_and_private_driver_location | Driver availability confirmed |
| 20261206130000 | booking_money_integrity | Money integrity checks confirmed |
| 20261208090000 | restrict_spatial_ref_sys_to_read_only_roles | spatial_ref_sys grant confirmed |
| 20261209000000 | restore_frontend_runtime_contracts | Frontend RPCs confirmed |
| 20261209131159 | wallet_withdrawal_atomic_workflow | Withdrawal workflow confirmed |
| 20261213215128 | atomic_driver_verification_review | Verification review function confirmed |
| 20261213230306 | add_pending_driver_booking_status | Booking status enum confirmed |
| 20261213230308 | harden_ride_booking_reservations | Booking hardening confirmed |
| 20261214000000 | vendor_risk_and_security_alerts | Vendor risk table confirmed |

> ⚠️ **20261108025826 — harden_supabase_admin_default_privileges**  
> This migration must be applied by a role authorized to alter
> `supabase_admin`'s default privileges. Confirm the executing role before
> applying. If the production role cannot execute it, escalate to Supabase
> support or apply via the Supabase dashboard SQL editor while authenticated
> as the project owner.

---

### Class B — New migrations not yet applied to production

These were written after the December 2026 audit. They are safe to apply in
the order listed below after all Class A versions are marked applied.

| Order | Version | Name | Risk | Pre-condition |
|---|---|---|---|---|
| 1 | 20261216025649 | fix_auth_user_sync_uses_canonical_bootstrap | Low | None |
| 2 | 20261216030103 | restore_authenticated_canonical_user_rpc_grant | Low | After 20261216025649 |
| 3 | 20261216030714 | api_rate_limits | Low | None |
| 4 | 20261216071000 | scheduled_pickup_cron | Low | pg_cron extension must be enabled |
| 5 | 20261216080000 | create_communications_runtime_tables | Low | None |
| 6 | 20261216080100 | pin_rate_limit_function_search_path | Low | After 20261216030714 |
| 7 | 20261216080200 | restrict_sensitive_rpcs_preserve_mobile_booking | Medium | After all booking migrations applied |
| 8 | 20261216080300 | enforce_booking_seat_integrity | Medium | After 20261213230308 |

---

## Reconciliation procedure

Execute these steps **in order** on a disposable project restored from a production backup:

1. Restore a production backup to a new Supabase project.
2. Run `supabase migration list --linked` against the disposable project.
3. For each Class A migration confirmed present, run:
   ```
   supabase migration repair <VERSION> --status applied --linked
   ```
4. Run `supabase migration list --linked` again; confirm all Class A versions are recorded.
5. Run `supabase db push --linked` to apply the Class B migrations.
6. Run the full post-migration validation suite (see MIGRATIONS_README.md).
7. Run `supabase/ops/production-readiness-audit.sql` and confirm zero HIGH findings.
8. If the disposable project passes, repeat steps 3–7 on the **real production project**.

---

## Rollback policy

Before any production step:

- Take a manual snapshot from the Supabase dashboard.
- Keep every rollback script from `supabase/migrations/rollback/` ready.
- For each Class B migration that modifies data, test the rollback on the disposable project first.

---

## Approval gate

This plan requires sign-off before the `deploy-backend` job is unblocked to push
migrations. Set `PRODUCTION_DB_SCHEMA_READY=true` in the GitHub Actions
environment only after:

- [ ] Disposable-project test passed with zero HIGH audit findings
- [ ] All Class A versions marked applied in production
- [ ] All Class B migrations applied successfully to disposable project
- [ ] Rollback tested for each Class B migration
- [ ] Production backup snapshot taken
- [ ] Sign-off recorded in this file with date and reviewer name

**Reviewer:** ___________________  **Date:** ___________________
