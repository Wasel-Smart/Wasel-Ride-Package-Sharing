DO $$
DECLARE
  v_trigger_exists boolean;
  v_missing text;
  v_index_definition text;
  v_legacy_columns text;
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
    ('from_location'), ('to_location'),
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

  SELECT string_agg(column_name, ', ' ORDER BY column_name)
  INTO v_legacy_columns
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'trips'
    AND column_name IN (
      'origin', 'destination', 'origin_lat', 'origin_lng',
      'destination_lat', 'destination_lng'
    );

  IF v_legacy_columns IS NOT NULL THEN
    RAISE EXCEPTION 'legacy trip alias columns were not removed: %', v_legacy_columns;
  END IF;

  SELECT indexdef
  INTO v_index_definition
  FROM pg_indexes
  WHERE schemaname = 'public'
    AND tablename = 'trips'
    AND indexname = 'idx_trips_search_text';

  IF v_index_definition IS NULL
     OR position('from_location' IN v_index_definition) = 0
     OR position('to_location' IN v_index_definition) = 0 THEN
    RAISE EXCEPTION 'canonical trip route search index is missing or incorrect: %', v_index_definition;
  END IF;
END
$$;
