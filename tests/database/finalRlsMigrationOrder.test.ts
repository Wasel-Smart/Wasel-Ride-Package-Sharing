/** @vitest-environment node */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const migrationsDir = path.resolve(__dirname, '../../supabase/migrations');
const historicalGuard = fs.readFileSync(
  path.join(migrationsDir, '20261110002438_close_remaining_public_table_rls_gaps.sql'),
  'utf8',
);
const finalGuard = fs.readFileSync(
  path.join(migrationsDir, '20261201170000_enforce_public_table_rls.sql'),
  'utf8',
);

describe('final public-table RLS migration ordering', () => {
  it('does not fail before later migrations have created the remaining tables', () => {
    expect(historicalGuard).toContain('Final coverage is now asserted by 20261201170000');
    expect(historicalGuard).not.toContain('RAISE EXCEPTION');
  });

  it('enables RLS on service-only tables and revokes direct client access', () => {
    expect(finalGuard).toContain('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY');
    expect(finalGuard).toContain('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated');
    expect(finalGuard).toContain('CREATE POLICY');
    expect(finalGuard).toContain('analytics_events');
    expect(finalGuard).toContain('student_verifications');
    expect(finalGuard).toContain('disputes');
  });

  it('keeps university and PostGIS reference data read-only for clients', () => {
    expect(finalGuard).toContain('universities_select_public');
    expect(finalGuard).toContain('spatial_ref_sys_select_public');
    expect(finalGuard).toContain('GRANT SELECT ON TABLE public.universities TO anon, authenticated');
    expect(finalGuard).toContain('GRANT SELECT ON TABLE public.spatial_ref_sys TO anon, authenticated');
  });

  it('asserts complete RLS coverage only after all table migrations', () => {
    expect(finalGuard).toContain('Public base tables without RLS after final hardening');
    expect(finalGuard).toContain('relrowsecurity = false');
  });
});
