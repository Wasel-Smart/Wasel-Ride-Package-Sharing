/** @vitest-environment node */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const activeMigrationPath = path.resolve(
  __dirname,
  '../../supabase/migrations/20261017000000_rls_price_and_view_hardening.sql',
);
const migrationPath = path.resolve(
  __dirname,
  '../../supabase/migrations_quarantine/20261017000000_rls_price_and_view_hardening.sql',
);
const rollbackPath = path.resolve(
  __dirname,
  '../../supabase/migrations/rollback/20261017_rls_price_and_view_hardening_rollback.sql',
);
const quarantineReadmePath = path.resolve(
  __dirname,
  '../../supabase/migrations_quarantine/README.md',
);
const duplicateLegacySchemaActivePath = path.resolve(
  __dirname,
  '../../supabase/migrations/20260320000000_w_mobility_platform_complete.sql',
);
const duplicateLegacySchemaQuarantinePath = path.resolve(
  __dirname,
  '../../supabase/migrations_quarantine/20260320000000_w_mobility_platform_complete.sql',
);

describe('Quarantined legacy RLS / pricing / view hardening migration', () => {
  it('stays out of the active migration chain', () => {
    expect(fs.existsSync(activeMigrationPath)).toBe(false);
    expect(fs.existsSync(migrationPath)).toBe(true);
  });

  it('documents why the legacy SQL must not be pushed to production', () => {
    const sql = fs.readFileSync(migrationPath, 'utf8');
    const readme = fs.readFileSync(quarantineReadmePath, 'utf8');

    expect(sql).toContain('DO NOT PUSH THIS FILE TO THE PRODUCTION PROJECT AS-IS');
    expect(sql).toContain('LEGACY local schema');
    expect(sql).toContain('column t.id does not exist');
    expect(readme).toContain('Files here are NOT applied by');
    expect(readme).toContain('Do not restore it as-is');
  });

  it('keeps the duplicate legacy mobility schema out of the active migration chain', () => {
    expect(fs.existsSync(duplicateLegacySchemaActivePath)).toBe(false);
    expect(fs.existsSync(duplicateLegacySchemaQuarantinePath)).toBe(true);
    const sql = fs.readFileSync(duplicateLegacySchemaQuarantinePath, 'utf8');
    const readme = fs.readFileSync(quarantineReadmePath, 'utf8');
    expect(sql).toContain('QUARANTINED: legacy standalone schema');
    expect(readme).toContain('type "trip_status" already exists');
  });

  it('retains the rollback companion for controlled future review', () => {
    expect(fs.existsSync(rollbackPath)).toBe(true);
  });
});
