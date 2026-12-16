DO $$
DECLARE
  v_trigger_exists boolean;
  v_missing text;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.trips'::regclass
      AND tgname = 'trg_sync_trip_geography'
      AND NOT tgisinternal
  ) INTO v_trigger_exists;

  IF NOT v_trigger_exists THEN
    RAISE EXCEPTION 'trip geography synchronization trigger is missing';
  END IF;

  SELECT string_agg(required.column_name, ', ')
  INTO v_missing
  FROM (VALUES
    ('from_lat'), ('from_lng'), ('to_lat'), ('to_lng'),
    ('from_location_geom'), ('to_location_geom')
  ) AS required(column_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'trips'
      AND c.column_name = required.column_name
  );

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'trip coordinate migration is incomplete; missing: %', v_missing;
  END IF;
END
$$;
