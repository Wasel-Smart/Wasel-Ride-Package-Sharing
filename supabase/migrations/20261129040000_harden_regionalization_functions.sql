-- Harden the regionalization SECURITY DEFINER RPCs for databases where the
-- 20260302 migration has already been applied. Explicit search_path prevents
-- object shadowing; country config RPC must never return sensitive rows.

CREATE OR REPLACE FUNCTION public.get_active_countries()
RETURNS TABLE (
  iso_alpha2 CHAR(2),
  name VARCHAR(100),
  name_ar VARCHAR(100),
  currency_code CHAR(3),
  flag_emoji VARCHAR(10)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  SELECT c.iso_alpha2, c.name, c.name_ar, c.default_currency_code, c.flag_emoji
  FROM public.countries c
  WHERE c.status = 'active'
  ORDER BY c.priority;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_country_config(country_iso CHAR(2))
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  config_json JSONB;
BEGIN
  SELECT jsonb_object_agg(cc.key, cc.value)
  INTO config_json
  FROM public.country_configs cc
  JOIN public.countries c ON c.id = cc.country_id
  WHERE c.iso_alpha2 = country_iso
    AND cc.is_sensitive = false;

  RETURN COALESCE(config_json, '{}'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.convert_currency(
  amount DECIMAL,
  from_code CHAR(3),
  to_code CHAR(3)
)
RETURNS DECIMAL
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  exchange_rate DECIMAL;
BEGIN
  IF from_code = to_code THEN
    RETURN amount;
  END IF;

  SELECT er.rate INTO exchange_rate
  FROM public.exchange_rates er
  WHERE er.from_currency_code = from_code
    AND er.to_currency_code = to_code
    AND er.is_active = true
    AND (er.valid_until IS NULL OR er.valid_until > NOW())
  ORDER BY er.fetched_at DESC
  LIMIT 1;

  IF exchange_rate IS NULL THEN
    RAISE EXCEPTION 'No exchange rate found for % to %', from_code, to_code;
  END IF;

  RETURN amount * exchange_rate;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_active_countries() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_country_config(character) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.convert_currency(numeric, character, character) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_countries() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_country_config(character) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.convert_currency(numeric, character, character) TO anon, authenticated, service_role;
