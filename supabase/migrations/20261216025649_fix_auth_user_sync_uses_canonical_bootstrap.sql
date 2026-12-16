BEGIN;

-- Keep the auth.users synchronization trigger on the canonical bootstrap path.
-- The bootstrap helper owns UUID assignment, legacy-row linking, and verified
-- contact synchronization. Do not insert into public.users directly here.
CREATE OR REPLACE FUNCTION public.sync_auth_user_to_canonical_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_full_name text;
BEGIN
  v_full_name := COALESCE(
    NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'name'), ''),
    NULLIF(BTRIM(CONCAT_WS(
      ' ',
      NEW.raw_user_meta_data ->> 'first_name',
      NEW.raw_user_meta_data ->> 'last_name'
    )), ''),
    NULLIF(BTRIM(NEW.email), ''),
    'Wasel User'
  );

  PERFORM app_private.ensure_canonical_user(NEW.id, v_full_name);

  RETURN NEW;
END;
$function$;

-- The existing trigger remains attached to this function; recreate it
-- idempotently so this migration also documents the intended trigger contract.
DROP TRIGGER IF EXISTS on_auth_user_synced_to_canonical ON auth.users;
CREATE TRIGGER on_auth_user_synced_to_canonical
  AFTER INSERT OR UPDATE ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_auth_user_to_canonical_user();

NOTIFY pgrst, 'reload schema';

COMMIT;
