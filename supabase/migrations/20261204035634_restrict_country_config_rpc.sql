-- This SECURITY DEFINER helper returns all country configuration key/value
-- pairs. It is not used by the application client; keep it service-role only
-- so future private configuration cannot be exposed through the Data API.

REVOKE EXECUTE ON FUNCTION public.get_country_config(character)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_country_config(character)
  TO service_role;
