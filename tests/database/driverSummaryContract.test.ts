/** @vitest-environment node */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const migration = fs.readFileSync(
  path.resolve(__dirname, '../../supabase/migrations/20261201160000_public_driver_summary_view.sql'),
  'utf8',
);
const privilegeMigration = fs.readFileSync(
  path.resolve(__dirname, '../../supabase/migrations/20261201100000_lock_driver_verification_columns.sql'),
  'utf8',
);
const viewDefinition = migration.slice(
  migration.indexOf('CREATE VIEW public.v_drivers_public'),
  migration.indexOf('ALTER VIEW public.v_drivers_public'),
);

describe('public driver summary and privileged approval controls', () => {
  it('exposes only minimal approved-driver fields through the public view', () => {
    expect(migration).toContain('WITH (security_invoker = true)');
    expect(migration).toContain('SELECT driver_id, user_id, driver_status, created_at');
    expect(migration).toContain("WHERE driver_status IN ('approved', 'online', 'offline', 'busy')");
    expect(migration).toContain('GRANT SELECT ON public.v_drivers_public TO authenticated');
    expect(viewDefinition).not.toMatch(/license_number/i);
    expect(viewDefinition).not.toMatch(/background_check_status/i);
  });

  it('does not permit client-side driver or verification record creation', () => {
    expect(migration).toContain('DROP POLICY IF EXISTS drivers_insert_pending_self');
    expect(migration).toContain('DROP POLICY IF EXISTS verification_records_insert_pending_self');
    expect(privilegeMigration).toContain('REVOKE ALL ON TABLE public.drivers FROM anon, authenticated');
  });

  it('keeps driver approval behind the service-role RPC', () => {
    expect(migration).toContain('REVOKE ALL ON FUNCTION public.app_approve_driver(UUID, UUID) FROM PUBLIC, anon, authenticated');
    expect(migration).toContain('GRANT EXECUTE ON FUNCTION public.app_approve_driver(UUID, UUID) TO service_role');
    expect(migration).toContain("background_check_status = 'verified'");
  });
});
