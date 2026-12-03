/** @vitest-environment node */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const activeMigrationPath = path.resolve(
  __dirname,
  '../../supabase/migrations/20261017000000_rls_price_and_view_hardening.sql',
);
const quarantinedMigrationPath = path.resolve(
  __dirname,
  '../../supabase/migrations_quarantine/20261017000000_rls_price_and_view_hardening.sql',
);
const quarantineReadmePath = path.resolve(
  __dirname,
  '../../supabase/migrations_quarantine/README.md',
);
const schemaHygienePath = path.resolve(
  __dirname,
  '../../supabase/migrations/20261102000000_schema_hygiene_completeness.sql',
);
const followupPath = path.resolve(
  __dirname,
  '../../supabase/migrations/20261102000001_reconcile_user_views_and_legacy_pricing_guard.sql',
);
const rollbackPath = path.resolve(
  __dirname,
  '../../supabase/migrations/rollback/20261017_rls_price_and_view_hardening_rollback.sql',
);

describe('legacy RLS / pricing migration quarantine', () => {
  const activeSql = fs.readFileSync(activeMigrationPath, 'utf8');
  const quarantinedSql = fs.readFileSync(quarantinedMigrationPath, 'utf8');
  const quarantineReadme = fs.readFileSync(quarantineReadmePath, 'utf8');

  it('keeps the unsafe legacy migration inert in the active migration chain', () => {
    expect(activeSql).toContain('Legacy migration placeholder');
    expect(activeSql).toContain('supabase/migrations_quarantine/');
    expect(activeSql).not.toContain('CREATE TRIGGER');
    expect(activeSql).not.toContain('guard_booking_pricing');
    expect(activeSql).not.toContain('public.shared_kv');
  });

  it('preserves the original SQL and explains why it must not be applied', () => {
    expect(quarantinedSql).toContain('guard_booking_pricing');
    expect(quarantinedSql).toContain('FROM public.trips t');
    expect(quarantinedSql).toContain('WHERE t.id = NEW.trip_id');
    expect(quarantineReadme).toContain('must not be pushed to');
    expect(quarantineReadme).toContain('trips.trip_id');
  });

  it('reconciles regular and materialized user stats views safely', () => {
    const sql = fs.readFileSync(schemaHygienePath, 'utf8');
    expect(sql).toContain('DROP MATERIALIZED VIEW public.v_user_stats');
    expect(sql).toContain('cron.unschedule');
    expect(sql).toContain('DROP VIEW IF EXISTS public.v_user_bookings');
    expect(sql).not.toContain('CREATE VIEW public.v_user_bookings');
    expect(sql).toContain('DROP TRIGGER IF EXISTS a_bookings_pricing_guard');
    expect(sql).toContain('DROP FUNCTION IF EXISTS public.guard_booking_pricing()');
  });

  it('ships an idempotent follow-up for installations that already applied the old migration', () => {
    const sql = fs.readFileSync(followupPath, 'utf8');
    expect(sql).toContain('DROP MATERIALIZED VIEW public.v_user_stats');
    expect(sql).toContain('cron.unschedule');
    expect(sql).toContain('DROP TRIGGER IF EXISTS a_bookings_pricing_guard');
    expect(sql).not.toContain('CREATE VIEW public.v_user_stats');
  });

  it('keeps the unused legacy stats materialization inert', () => {
    const materializePath = path.resolve(
      __dirname,
      '../../supabase/migrations/20261019000000_materialize_user_stats.sql',
    );
    const sql = fs.readFileSync(materializePath, 'utf8');
    expect(sql).toContain('Legacy migration placeholder');
    expect(sql).not.toContain('CREATE MATERIALIZED VIEW');
    expect(sql).toContain('20261102000000');
  });

  it('ships a rollback companion for the quarantined legacy migration', () => {
    const rollback = fs.readFileSync(rollbackPath, 'utf8');
    expect(rollback).toContain('DROP TRIGGER IF EXISTS a_bookings_pricing_guard');
    expect(rollback).toContain('DROP FUNCTION IF EXISTS public.guard_booking_pricing()');
  });
});
