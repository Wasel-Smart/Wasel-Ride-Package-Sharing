## Current linked project migration state (verified 2026-12-14)

The connected production project `abkppuprydocccriuitk` was queried read-only with the Supabase migration listing on 2026-12-14. Its recorded versions are:

- `20260125000000` `profile_change_history`
- `20260210000000` `baseline_schema`
- `20260211000000` `profile_change_history_trigger`
- `20260302` `regionalization_schema`
- `20260326080000` `legacy_public_table_cutover`
- `20261204035438` `pin_application_function_search_path`
- `20261204035539` `harden_authenticated_policy_roles`
- `20261204035634` `restrict_country_config_rpc`
- `20261204035734` `index_uncovered_foreign_keys`
- `20261204035801` `remove_duplicate_indexes`
- `20261204035831` `optimize_rls_auth_function_calls`
- `20261204035912` `consolidate_permissive_policies`
- `20261204061745` `move_relocatable_extensions_to_extensions_schema`
- `20261204194321` `restore_canonical_user_contract_and_secure_driver_mode`
- `20261214010000` `restore_canonical_runtime_columns`
- `20261214123906` `create_trust_verification_tables`
- `20261214124023` `harden_verification_records_anonymous_access`
- `20261214125743` `create_security_alerts_table`
- `20261214132222` `restore_canonical_user_bootstrap_and_driver_mode_guard`
- `20261214132840` `harden_verified_phone_sync`
- `20261214133719` `expand_user_role_v2`
- `20261214133746` `preserve_both_role_on_driver_activation`
- `20261214140000` `add_missing_trips_columns`

This live snapshot supersedes the older 2026-11-03 and 2026-11-08 snapshots below. The remote history does **not** currently record several older local migrations, including `20260326080001_reconcile_legacy_operating_model_tables.sql`, `20260327090000_production_operating_model.sql`, `20260327110000_notifications_runtime_contract.sql`, and `20260720064151_ensure_ratings_runtime_table.sql`. Their absence is not proof that their effects are absent; the production schema has evolved through later migrations and targeted repairs.

**Do not run `supabase db push` from this checkout against production.** The production deploy workflow intentionally deploys Edge Functions only and does not apply migrations. A separate migration reconciliation must compare every local-only migration against the current production catalog, a production backup, and a disposable restored database before any push or manual migration repair.

The 2026-12-14 trust, verification, security-alert, canonical-user, role, and trip-column migrations listed above were applied and their live objects were checked before their exact versions were recorded in `supabase_migrations.schema_migrations`. This statement applies only to the listed versions, not to other local-only migrations.

---

# Wasel Database Migrations

This folder contains all Supabase SQL migrations for the Wasel platform.

## Rules

1. Never edit an existing migration file once it has been applied to any environment.
2. Always create a new file for schema changes using the timestamp naming convention below.
3. Test migrations locally against a Supabase dev project before running on staging or production.
4. Migrations run in filename (lexicographic) order — timestamps must be unique.
5. Every migration must have a corresponding rollback script in `rollback/`.
6. Every migration that modifies data or drops objects must be wrapped in `BEGIN`/`COMMIT`.

---

## Naming Convention

```text
YYYYMMDDHHMMSS_short_description.sql
```

Example: `20261101000000_trips_column_normalization.sql`

Rollback files mirror the forward migration name:

```text
rollback/YYYYMMDDHHMMSS_short_description_rollback.sql
```

**Important:** Two files must never share the same `YYYYMMDDHHMMSS` prefix. The Supabase CLI
records migrations by the numeric version; a duplicate version causes the second file to be
silently skipped or to error. If a collision is discovered after the fact, re-apply the
affected content under a new unique timestamp (see migration 20261102000000 for an example).

---

## Historical linked-project snapshot (verified 2026-11-03; superseded)

The linked project history was queried with `supabase migration list --linked`, and
the missing remote migration files were fetched with `supabase migration fetch --linked`.
This exposed a real mismatch between the repository and the linked database. This
section supersedes any earlier “Applied” labels in this file.

Remote history includes `20260125000000`, `20260320000000`, `20260326080000`,
`20260327090000`, `20260327110000`, `20260401093000`, `20260401113000`,
`20260401133000`, `20260401143000`, the four `20260720*` migrations, and the four
`20261009*` migrations. The exact scripts for these versions are present locally now.

The CLI reports local-only versions `20260210000000`, `20261017000000`,
`20261018000000`, `20261019000000`,
`20261019000001`, `20261019000002`, `20261028000000`, `20261101000000`,
`20261101000001`, `20261102000000`, and `20261103000000`. It also reports
`20260302` and `20260310` as unmatched on both sides despite local files with those
names. The current checkout has one forward migration with the `20261018000000`
prefix; older notes about a duplicate forward file are historical. **Do not run
`supabase db push` from this checkout** until the migration history and local-only
changes have been reconciled against a backup and reviewed plan. No migrations
were applied during this audit.

Treat migration history on the linked project as authoritative. Do not use the
consolidated `20260210000000_baseline_schema.sql` as a production reset/cutover on
an existing project: it is not in the linked project's applied migration history.

### Follow-up audit snapshot (2026-11-08)

The linked history was queried again with `supabase migration list --linked` on
2026-11-08. The mismatch remains. In addition to the versions listed above, the
following local migrations were not present remotely at that time:

- `20261103230701_secure_sensitive_rpc_execution.sql`
- `20261107231309_align_chat_runtime_contract.sql`

The linked project did contain `20261103164909`, `20261107140000`, and
`20261107224630`. The chat contract migration is required by the current local
chat handler and must be applied before deploying that handler. Do not mark any
migration as applied manually or push this history until all local-only changes
and a backup-based cutover sequence have been reviewed.
This snapshot records read-only CLI output; it does not attest to the contents
or health of a deployed Edge Function.

The linked migration list was queried read-only again after the local security
changes below. The remote still has no record of `20261103230701`,
`20261107231309`, `20261108025826`, or `20261108120000`. Production catalog
inspection on 2026-11-08 confirmed RLS is already enabled on public tables,
participant-scoped policies exist for bookings and ratings, and direct client
grants are absent for precise driver locations. No extra migration was created
for those already-protected tables. This is a catalog snapshot, not a complete
application security certification.

The schema cleanup migration `20261108014245_remove_retired_identity_schema.sql`
was executed transactionally with `supabase db query --linked` on 2026-11-08 and
verified against the linked schema. The version was then marked applied with
`supabase migration repair 20261108014245 --status applied --linked` so the
database history matches the already-executed SQL. This repairs only that exact
version. Other local-only migrations remain unresolved; do not push them until
the broader history is reconciled.

---

## Rollback Coverage

Every migration has a corresponding rollback script:

| Migration | Rollback Script |
|-----------|----------------|
| `20260210000000_baseline_schema.sql` | `rollback/20260210000000_baseline_schema_rollback.sql` |
| `20260401093000_database_hardening.sql` | *(additive constraints only — drop constraints to revert)* |
| `20261017000000_rls_price_and_view_hardening.sql` | `rollback/20261017_rls_price_and_view_hardening_rollback.sql` |
| `20261018000000_fix_profiles_rls_soft_delete.sql` | `rollback/20261018_fix_profiles_rls_soft_delete_rollback.sql` |
| `20261018000000_lock_communication_delivery_client_inserts.sql` | `rollback/20261018_lock_communication_delivery_client_inserts_rollback.sql` |
| `20261019000000_materialize_user_stats.sql` | `rollback/20261019000000_materialize_user_stats_rollback.sql` |
| `20261019000001_fix_unique_active_booking_constraint.sql` | `rollback/20261019000001_fix_unique_active_booking_constraint_rollback.sql` |
| `20261019000002_ledger_wallet_balance.sql` | `rollback/20261019000002_ledger_wallet_balance_rollback.sql` |
| `20261028000000_close_wallet_pin_hash_client_access.sql` | `rollback/20261028000000_close_wallet_pin_hash_client_access_rollback.sql` |
| `20261101000000_trips_column_normalization.sql` | `rollback/20261101000000_trips_column_normalization_rollback.sql` |
| `20261101000001_ledger_drift_alert_and_schema_health.sql` | `rollback/20261101000001_ledger_drift_alert_and_schema_health_rollback.sql` |
| `20261102000000_schema_hygiene_completeness.sql` | `rollback/20261102000000_schema_hygiene_completeness_rollback.sql` |
| `20261107231309_align_chat_runtime_contract.sql` | `rollback/20261107231309_align_chat_runtime_contract_rollback.sql` |
| `20261108222428_event_notification_idempotency.sql` | `rollback/20261108222428_event_notification_idempotency_rollback.sql` |
| `20261110000000_outbox_persistent_claims.sql` | `rollback/20261110000000_outbox_persistent_claims_rollback.sql` |

---

## Database quality audit

Run `supabase/ops/database_quality_audit.sql` against staging and production before
release reviews. It is read-only and reports:

- RLS disabled on ordinary and partitioned public tables, plus intentionally
  policy-free tables for owner confirmation.
- Foreign keys without a valid supporting index.
- Invalid indexes and unvalidated constraints.
- Public views that do not use `security_invoker`.
- SECURITY DEFINER functions without a pinned search path or callable by anon.
- Client CREATE privileges on the public schema.
- Workload statistics that may indicate sequential-scan hotspots or unused indexes.

Treat HIGH findings as release blockers. MEDIUM findings require review. INFO
findings are diagnostic only: do not add or drop indexes based only on counters;
inspect real endpoint plans with `EXPLAIN (ANALYZE, BUFFERS)` and account for
statistics-reset time and workload seasonality.

The audit does not apply fixes. Any proposed schema change must be a new uniquely
versioned migration, tested against a disposable/staging database, with a rollback
plan and verified against the actual production migration history.

## Applying migrations safely

There is no valid production cutover sequence documented yet. First reconcile local
and remote migration versions, review every local-only migration against the current
remote schema, and test the ordered result on a disposable project restored from a
production backup. Only then prepare
a separate reviewed deployment plan. `supabase db push` is deliberately not part of
this development task.

Migration `20261108025826_harden_supabase_admin_default_privileges.sql` is prepared
but not applied. It changes defaults for objects created by `supabase_admin`, so it
must be applied by a role authorized to alter that role's default privileges. Apply
it only after the migration-history reconciliation above; it revokes implicit
`anon`/`authenticated` access to future tables, sequences, and functions, plus the
global default `PUBLIC` function execution grant. Existing object grants are
unchanged and required access must be granted explicitly.

### Post-migration validation

```sql
-- 1. Run the production readiness audit (read-only).
--    Expected: zero HIGH rows.
\i supabase/ops/production-readiness-audit.sql

-- 2. Run the client privilege probe (read-only).
--    Expected: zero rows on queries 2, 4, 5.
\i supabase/ops/audit_client_privileges.sql

-- 3. Verify all SECURITY DEFINER functions have search_path pinned.
SELECT p.oid::regprocedure AS function
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef
  AND NOT EXISTS (
    SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}'::text[])) cfg
    WHERE cfg LIKE 'search_path=%'
  );
-- Expected: zero rows.

-- 4. Verify all views are SECURITY INVOKER.
SELECT relname AS view_name
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'v'
  AND NOT COALESCE(c.reloptions::text, '') LIKE '%security_invoker=true%';
-- Expected: only views that are intentionally owner-rights (document each one).

-- 5. Verify no table in public has RLS disabled.
SELECT relname FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity;
-- Expected: zero rows.

-- 6. Verify wallet ledger integrity.
SELECT * FROM public.reconcile_wallet_balances(false);
-- Expected: zero rows (no drift).

-- 7. Check schema health view.
SELECT * FROM public.v_schema_health ORDER BY status DESC;
-- Expected: all rows show status = 'ok' or 'unknown' (never 'alert' or 'stale').
```

---

## Schema Design Notes

- The `trips` table previously carried three overlapping coordinate column sets accumulated across migration passes. Migration `20261101000000` dropped the redundant alias columns (`origin_lat/lng`, `destination_lat/lng`, `origin`, `destination`). The canonical columns are `from_lat/from_lng`, `to_lat/to_lng`, and the derived GEOGRAPHY columns `from_location_geom`/`to_location_geom` kept in sync by `trg_sync_trip_geography`.
- `GRANT` statements are explicit per-table (enforced by `20261101000000`). The broad `GRANT … ON ALL TABLES IN SCHEMA public TO authenticated` has been revoked. New tables are denied to `authenticated` by default (fail-closed) until an explicit grant is added.
- All `SECURITY DEFINER` functions must include `SET search_path = public, pg_temp` as a function attribute (not inside the body). This is enforced by `20261102000000` and verified by the post-migration query above.
- All views that expose user data must be created with `WITH (security_invoker = true)` so RLS applies to the calling role, not the view owner.
- All `updated_at` triggers use a single `update_updated_at_column()` function — no duplicate definitions.
- Future migrations must use full `YYYYMMDDHHMMSS` timestamps and must never reuse an existing prefix.

---

## How to Apply a New Migration

```bash
supabase db push
```

Or manually:

```bash
psql "$SUPABASE_DB_URL" -f migrations/20261101000000_my_change.sql
```

## Seed Packs

Mock engine seed assets live in `supabase/seeds/`.

- `mock_engine_launch_pack.sql`
- `mock_engine_smoke_checks.sql`

---

## Reference Schema Files

| File | Purpose |
|------|---------|
| `schema.sql` | Full current schema snapshot for reference only — not applied by the CLI |
| `ai_schema.sql` | AI and intelligence layer schema reference |
| `supabase/ops/production-readiness-audit.sql` | Read-only security audit — run against production before any release |
| `supabase/ops/audit_client_privileges.sql` | Read-only client privilege probe — run against production after any grant change |

---

## Rollback Policy

Supabase does not support automatic rollbacks. Before any destructive migration:

1. Take a manual backup from the Supabase dashboard.
2. Prepare and test the compensating rollback script.
3. Keep the rollback script ready before production rollout.
4. Execute rollbacks in **reverse order** of the forward migrations.

See `ROLLBACK_STRATEGY.md` for the full dependency graph and risk assessments.
