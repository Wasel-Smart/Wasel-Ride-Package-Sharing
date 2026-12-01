-- Authoritative RLS / exposure gate. Run against a database that has all
-- migrations applied:
--
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -v allow="$(jq -r 'keys|join(",")' supabase/rls-allowlist.json)" \
--        -f supabase/tests/rls_coverage.sql
--
-- Exits non-zero (RAISE EXCEPTION) listing every problem it finds.
-- Allowlisted names (supabase/rls-allowlist.json) are skipped; each entry must
-- carry a written reason in that file.

SELECT set_config('app.rls_allow', :'allow', false);

DO $$
DECLARE
  allow   text[] := string_to_array(coalesce(nullif(current_setting('app.rls_allow', true), ''), ''), ',');
  r       record;
  problems text[] := '{}';
BEGIN
  -- 1. Tables without RLS (extension-owned tables such as PostGIS' spatial_ref_sys are ignored)
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT c.relrowsecurity
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
      )
    ORDER BY c.relname
  LOOP
    IF r.relname = ANY (allow) THEN CONTINUE; END IF;
    problems := problems || format('table public.%I has ROW LEVEL SECURITY disabled', r.relname);
  END LOOP;

  -- 2. RLS enabled but zero policies (deny-all: usually a forgotten policy)
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relrowsecurity
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname
      )
    ORDER BY c.relname
  LOOP
    IF r.relname = ANY (allow) THEN CONTINUE; END IF;
    problems := problems || format('table public.%I has RLS enabled but no policies', r.relname);
  END LOOP;

  -- 3. Views that bypass the caller's RLS (must be security_invoker = true)
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'v'
      AND NOT coalesce(c.reloptions @> ARRAY['security_invoker=true'], false)
      AND NOT coalesce(c.reloptions @> ARRAY['security_invoker=on'], false)
    ORDER BY c.relname
  LOOP
    IF r.relname = ANY (allow) THEN CONTINUE; END IF;
    problems := problems || format('view public.%I is not security_invoker (bypasses RLS)', r.relname);
  END LOOP;

  -- 4. SECURITY DEFINER functions without a pinned search_path (privilege-escalation risk)
  FOR r IN
    SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND NOT EXISTS (
        SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) cfg WHERE cfg LIKE 'search_path=%'
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
      )
    ORDER BY p.proname
  LOOP
    IF r.proname = ANY (allow) THEN CONTINUE; END IF;
    problems := problems || format('function public.%I(%s) is SECURITY DEFINER without a fixed search_path', r.proname, r.args);
  END LOOP;

  -- 5. Write policies that let anyone write: USING (true) / WITH CHECK (true)
  --    granted to anon, authenticated or PUBLIC. Policies scoped TO service_role are fine.
  FOR r IN
    SELECT tablename, policyname, cmd
    FROM pg_policies
    WHERE schemaname = 'public'
      AND cmd <> 'SELECT'
      AND roles && ARRAY['anon', 'authenticated', 'public']::name[]
      AND (btrim(coalesce(qual, '')) IN ('true', '(true)') OR btrim(coalesce(with_check, '')) IN ('true', '(true)'))
    ORDER BY tablename, policyname
  LOOP
    IF r.tablename = ANY (allow) THEN CONTINUE; END IF;
    problems := problems || format('policy "%s" on public.%I allows unrestricted %s for non-service roles', r.policyname, r.tablename, r.cmd);
  END LOOP;

  -- 6. The legacy profiles table contains email/phone, wallet, verification,
  -- and payment-provider fields. RLS alone is not column-level security, so
  -- profile access must remain server-only for both anonymous and signed-in
  -- Data API roles.
  IF has_table_privilege('anon', 'public.profiles', 'SELECT')
     OR has_any_column_privilege('anon', 'public.profiles', 'SELECT') THEN
    problems := problems || 'anon has direct SELECT access to public.profiles';
  END IF;
  IF has_table_privilege('authenticated', 'public.profiles', 'SELECT')
     OR has_any_column_privilege('authenticated', 'public.profiles', 'SELECT') THEN
    problems := problems || 'authenticated has direct SELECT access to public.profiles';
  END IF;
  IF has_table_privilege('anon', 'public.profiles', 'INSERT,UPDATE')
     OR has_any_column_privilege('anon', 'public.profiles', 'INSERT')
     OR has_any_column_privilege('anon', 'public.profiles', 'UPDATE') THEN
    problems := problems || 'anon has direct write access to public.profiles';
  END IF;
  IF has_table_privilege('authenticated', 'public.profiles', 'INSERT,UPDATE')
     OR has_any_column_privilege('authenticated', 'public.profiles', 'INSERT')
     OR has_any_column_privilege('authenticated', 'public.profiles', 'UPDATE') THEN
    problems := problems || 'authenticated has direct write access to public.profiles';
  END IF;

  -- 7. Privileged-column guards must exist: RLS self-update policies are not
  -- column-level, so without these triggers a user could set their own role.
  IF to_regclass('public.users') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.users'::regclass
      AND tgname = 'trg_guard_users_privileged_columns' AND NOT tgisinternal
  ) THEN
    problems := problems || 'public.users is missing trg_guard_users_privileged_columns';
  END IF;
  IF to_regclass('public.drivers') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.drivers'::regclass
      AND tgname = 'trg_guard_drivers_privileged_columns' AND NOT tgisinternal
  ) THEN
    problems := problems || 'public.drivers is missing trg_guard_drivers_privileged_columns';
  END IF;
  IF to_regclass('public.wallets') IS NOT NULL AND (
    has_table_privilege('authenticated', 'public.wallets', 'UPDATE')
    OR has_table_privilege('authenticated', 'public.wallets', 'INSERT')
  ) THEN
    problems := problems || 'authenticated can write public.wallets directly';
  END IF;

  IF array_length(problems, 1) IS NOT NULL THEN
    RAISE EXCEPTION E'RLS coverage check failed (% problem(s)):\n  - %',
      array_length(problems, 1), array_to_string(problems, E'\n  - ');
  END IF;

  RAISE NOTICE 'RLS coverage check passed.';
END
$$;


-- Verification status must never be writable by a driver-facing client.
DO $vehicle_verification_privileges$
BEGIN
  IF has_table_privilege('authenticated', 'public.drivers', 'INSERT')
     OR has_column_privilege('authenticated', 'public.drivers', 'driver_status', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.drivers', 'driver_status', 'INSERT')
     OR has_column_privilege('authenticated', 'public.drivers', 'verification_level', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.drivers', 'background_check_status', 'UPDATE') THEN
    RAISE EXCEPTION 'Authenticated clients can mutate protected driver verification state';
  END IF;

  IF has_column_privilege('authenticated', 'public.vehicles', 'registration_status', 'INSERT')
     OR has_column_privilege('authenticated', 'public.vehicles', 'registration_status', 'UPDATE') THEN
    RAISE EXCEPTION 'Authenticated clients can self-approve vehicle registration';
  END IF;

  IF NOT has_column_privilege('authenticated', 'public.vehicles', 'plate_number', 'INSERT')
     OR NOT has_column_privilege('authenticated', 'public.vehicles', 'capacity', 'INSERT') THEN
    RAISE EXCEPTION 'Authenticated drivers cannot submit ordinary vehicle details';
  END IF;
END
$vehicle_verification_privileges$;


-- Approved vehicles must return to pending review after identity/capacity edits.
DO $vehicle_reapproval_guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgrelid = 'public.vehicles'::regclass
      AND tgname = 'trg_reset_vehicle_registration_on_change'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Vehicle reapproval trigger is missing';
  END IF;
END
$vehicle_reapproval_guard$;


-- Direct trip writes must use the same verified-driver/active-vehicle gate.
DO $trip_publication_guard$
BEGIN
  IF NOT has_function_privilege('authenticated', 'public.can_publish_driver(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated trip policy cannot evaluate driver publication eligibility';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'trips'
      AND policyname = 'trips_driver_or_admin_insert'
      AND (COALESCE(with_check, '') NOT ILIKE '%can_publish_driver%' OR COALESCE(with_check, '') NOT ILIKE '%open%')
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'trips'
      AND policyname = 'trips_driver_or_admin_insert'
      AND COALESCE(with_check, '') ILIKE '%can_publish_driver%'
  ) THEN
    RAISE EXCEPTION 'Trip insert policy does not enforce verified driver and active vehicle eligibility';
  END IF;
END
$trip_publication_guard$;


-- Ratings must be tied to a completed booking and protected from identity spoofing.
DO $ratings_privilege_guard$
BEGIN
  IF has_column_privilege('authenticated', 'public.ratings', 'driver_id', 'INSERT')
     OR has_column_privilege('authenticated', 'public.ratings', 'rider_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.ratings', 'booking_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.ratings', 'created_at', 'UPDATE') THEN
    RAISE EXCEPTION 'Authenticated clients can alter protected rating ownership fields';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.can_rate_completed_booking(uuid,uuid,uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated clients cannot evaluate completed-booking rating eligibility';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'ratings'
      AND policyname = 'ratings_insert_own_completed_booking'
      AND COALESCE(with_check, '') ILIKE '%can_rate_completed_booking%'
  ) THEN
    RAISE EXCEPTION 'Rating insert policy does not enforce completed-booking eligibility';
  END IF;
END
$ratings_privilege_guard$;


-- Booking records are participant-readable but server-write-only.
DO $booking_write_privilege_guard$
BEGIN
  IF has_table_privilege('authenticated', 'public.bookings', 'INSERT')
     OR has_table_privilege('authenticated', 'public.bookings', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.bookings', 'DELETE') THEN
    RAISE EXCEPTION 'Authenticated clients can write booking rows directly';
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.bookings', 'SELECT') THEN
    RAISE EXCEPTION 'Authenticated users cannot read participant-scoped bookings';
  END IF;

  IF to_regclass('public.kv_store_0b1f4071') IS NOT NULL
     AND (
       has_table_privilege('authenticated', 'public.kv_store_0b1f4071', 'SELECT')
       OR has_table_privilege('authenticated', 'public.kv_store_0b1f4071', 'INSERT')
       OR has_table_privilege('authenticated', 'public.kv_store_0b1f4071', 'UPDATE')
       OR has_table_privilege('authenticated', 'public.kv_store_0b1f4071', 'DELETE')
     ) THEN
    RAISE EXCEPTION 'Authenticated clients can access the legacy shared KV store';
  END IF;
END
$booking_write_privilege_guard$;


-- Driver lookup exposes only a minimal approved-driver summary; private
-- license/background-check columns and administrative approval RPC stay server-only.
DO $public_driver_summary_guard$
BEGIN
  IF NOT has_column_privilege('authenticated', 'public.drivers', 'driver_id', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.drivers', 'user_id', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.drivers', 'driver_status', 'SELECT') THEN
    RAISE EXCEPTION 'Authenticated clients cannot read the minimal public driver summary fields';
  END IF;

  IF has_column_privilege('authenticated', 'public.drivers', 'license_number', 'SELECT')
     OR has_column_privilege('authenticated', 'public.drivers', 'background_check_status', 'SELECT')
     OR has_column_privilege('authenticated', 'public.drivers', 'verification_level', 'SELECT') THEN
    RAISE EXCEPTION 'Authenticated clients can read private driver verification fields';
  END IF;

  IF NOT has_table_privilege('authenticated', 'public.v_drivers_public', 'SELECT') THEN
    RAISE EXCEPTION 'Authenticated clients cannot read the approved-driver summary view';
  END IF;

  IF has_function_privilege('authenticated', 'public.app_approve_driver(uuid,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.app_approve_driver(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Driver approval RPC is not service-role-only';
  END IF;
END
$public_driver_summary_guard$;


-- The transactional event outbox is a worker queue, not a client-facing feed.
DO $event_outbox_privilege_guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'event_outbox' AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'event_outbox must have row-level security enabled';
  END IF;

  IF has_table_privilege('anon', 'public.event_outbox', 'SELECT')
     OR has_table_privilege('authenticated', 'public.event_outbox', 'SELECT')
     OR has_table_privilege('authenticated', 'public.event_outbox', 'INSERT')
     OR has_table_privilege('authenticated', 'public.event_outbox', 'UPDATE') THEN
    RAISE EXCEPTION 'Client roles have direct access to the private event outbox';
  END IF;

  IF NOT has_table_privilege('service_role', 'public.event_outbox', 'SELECT')
     OR NOT has_table_privilege('service_role', 'public.event_outbox', 'UPDATE') THEN
    RAISE EXCEPTION 'Service role cannot process the event outbox';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'event_outbox'
      AND policyname = 'event_outbox_service_role_only'
  ) THEN
    RAISE EXCEPTION 'event_outbox service-role-only policy is missing';
  END IF;
END
$event_outbox_privilege_guard$;


-- Final public-table exposure contract: sensitive operational/verification
-- records are service-only; reference directories remain read-only.
DO $public_table_access_guard$
BEGIN
  IF has_table_privilege('anon', 'public.analytics_events', 'SELECT')
     OR has_table_privilege('authenticated', 'public.analytics_events', 'SELECT')
     OR has_table_privilege('authenticated', 'public.disputes', 'SELECT')
     OR has_table_privilege('authenticated', 'public.student_verifications', 'SELECT')
     OR has_table_privilege('authenticated', 'public.student_verifications', 'INSERT') THEN
    RAISE EXCEPTION 'Sensitive analytics, disputes, or student verification tables are directly accessible to clients';
  END IF;

  IF NOT has_table_privilege('anon', 'public.universities', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.universities', 'SELECT')
     OR has_table_privilege('authenticated', 'public.universities', 'INSERT') THEN
    RAISE EXCEPTION 'University directory is not read-only public data';
  END IF;

  IF NOT has_table_privilege('anon', 'public.spatial_ref_sys', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.spatial_ref_sys', 'SELECT')
     OR has_table_privilege('authenticated', 'public.spatial_ref_sys', 'UPDATE') THEN
    RAISE EXCEPTION 'PostGIS spatial reference metadata is not read-only';
  END IF;
END
$public_table_access_guard$;
