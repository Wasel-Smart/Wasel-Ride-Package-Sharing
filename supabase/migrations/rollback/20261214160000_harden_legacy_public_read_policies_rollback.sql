BEGIN;

-- Restore the legacy trip policy only when the legacy columns still exist.
-- This is intentionally conditional because the canonical operating-model
-- migration may have moved the legacy table to legacy_catalog_trips.
DO $$
BEGIN
  IF to_regclass('public.trips') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'status'
     )
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'rider_id'
     )
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'deleted_at'
     )
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'user_id'
     )
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'driver_id'
     )
     AND NOT EXISTS (
       SELECT 1 FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename = 'trips'
         AND policyname = 'Trips visible to public and owners'
     )
  THEN
    CREATE POLICY "Trips visible to public and owners"
      ON public.trips
      FOR SELECT
      TO public
      USING (
        (status = ANY (ARRAY['published'::text, 'active'::text]) AND deleted_at IS NULL)
        OR user_id = (SELECT auth.uid())
        OR rider_id = (SELECT auth.uid())
        OR driver_id = (SELECT auth.uid())
      );
  END IF;

  IF to_regclass('public.event_outbox') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename = 'event_outbox'
         AND policyname = 'event_outbox_authenticated_select'
     )
  THEN
    CREATE POLICY event_outbox_authenticated_select
      ON public.event_outbox
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END
$$;

COMMIT;
