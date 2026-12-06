-- Fix handle_new_user() for phone-only OTP signups where email is NULL.
--
-- Production uses public.users and may have no public.profiles table. This
-- trigger function inserts into public.profiles, so it is only (re)defined when
-- that table exists. Redefining it on a database without public.profiles would
-- make every signup fail at the auth.users trigger.

DO $migration$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE NOTICE 'Skipping handle_new_user() fix: public.profiles does not exist.';
    RETURN;
  END IF;

  ALTER TABLE public.profiles ALTER COLUMN email DROP NOT NULL;

  EXECUTE $fn$
    CREATE OR REPLACE FUNCTION public.handle_new_user()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, auth
    AS $body$
    BEGIN
      INSERT INTO public.profiles (id, email, full_name, phone)
      VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email, NEW.phone, 'Wasel User'),
        NEW.phone
      )
      ON CONFLICT (id) DO NOTHING;
      RETURN NEW;
    END;
    $body$
  $fn$;
END
$migration$;
