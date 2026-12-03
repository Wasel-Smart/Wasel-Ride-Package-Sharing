/** @vitest-environment node */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const migrationPath = path.resolve(__dirname, '../../supabase/migrations/20261108030000_canonical_event_outbox.sql');
const migration = fs.readFileSync(migrationPath, 'utf8');
const runtimePath = path.resolve(__dirname, '../../supabase/functions/make-server-0b1f4071/_shared/mobility-os-runtime.ts');
const runtime = fs.readFileSync(runtimePath, 'utf8');

describe('private event outbox contract', () => {
  it('creates the full outbox schema before retry and claim migrations', () => {
    expect(fs.existsSync(path.resolve(__dirname, '../../supabase/migrations/20261109000000_outbox_backoff_and_lock.sql'))).toBe(true);
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS public.event_outbox');
    for (const column of ['created_at', 'status', 'attempts', 'next_attempt_at', 'last_error', 'claim_token', 'locked_until']) {
      expect(migration).toContain(column);
    }
  });

  it('denies direct client access and grants the worker role only', () => {
    expect(migration).toContain('ALTER TABLE public.event_outbox ENABLE ROW LEVEL SECURITY');
    expect(migration).toContain('CREATE POLICY event_outbox_service_role_only');
    expect(migration).toContain('REVOKE ALL ON TABLE public.event_outbox FROM PUBLIC, anon, authenticated');
    expect(migration).toContain('GRANT ALL ON TABLE public.event_outbox TO service_role');
    expect(migration).not.toContain('CREATE POLICY event_outbox_authenticated_select');
  });

  it('keeps runtime bootstrap consistent and excludes the queue from Realtime', () => {
    expect(runtime).toContain('status text not null default \'pending\'');
    expect(runtime).toContain('create policy event_outbox_service_role_only');
    expect(runtime).toContain('revoke all on table public.event_outbox from public, anon, authenticated');
    expect(runtime).not.toContain('create policy event_outbox_authenticated_select');
    expect(runtime).not.toContain('tablename = \'event_outbox\'\n  ) then\n    alter publication');
  });
});
