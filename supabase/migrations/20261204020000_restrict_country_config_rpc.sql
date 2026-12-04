-- The country configuration RPC is SECURITY DEFINER and returns every
-- key/value pair, including rows marked is_sensitive. No application source
-- references this RPC; country configuration is consumed through trusted
-- server-side paths. Keep it service-role-only so future sensitive rows cannot
-- become readable through the public Data API.

REVOKE EXECUTE ON FUNCTION public.get_country_config(character)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_country_config(character)
  TO service_role;

DO $verification$
BEGIN
  IF has_function_privilege('anon', 'public.get_country_config(character)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.get_country_config(character)', 'EXECUTE') THEN
    RAISE EXCEPTION 'get_country_config remains executable by anon or authenticated';
  END IF;

  IF NOT has_function_privilege('service_role', 'public.get_country_config(character)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role lost execute access to get_country_config';
  END IF;
END;
$verification$;
