-- Run only after rolling back application code that uses the canonical ratings
-- contract. Preserve user feedback and refuse to drop a populated ratings table.
BEGIN;
DO $$
BEGIN
  IF to_regclass('public.ratings') IS NULL THEN
    DROP FUNCTION IF EXISTS public.update_driver_rating_summary();
    DROP FUNCTION IF EXISTS public.set_ratings_updated_at();
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'driver_id'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'rider_id'
  ) THEN
    IF EXISTS (SELECT 1 FROM public.ratings LIMIT 1) THEN
      RAISE EXCEPTION 'ratings contains records; export and review before canonical ratings rollback';
    END IF;

    DROP TRIGGER IF EXISTS update_driver_rating_summary ON public.ratings;
    DROP TRIGGER IF EXISTS set_ratings_updated_at ON public.ratings;
    DROP POLICY IF EXISTS ratings_select_authenticated ON public.ratings;
    DROP POLICY IF EXISTS ratings_insert_own_completed_booking ON public.ratings;
    DROP POLICY IF EXISTS ratings_update_own_recent ON public.ratings;
    DROP INDEX IF EXISTS public.idx_ratings_driver_created;
    DROP INDEX IF EXISTS public.idx_ratings_trip;
    DROP INDEX IF EXISTS public.idx_ratings_rider;
    DROP TABLE public.ratings;
  END IF;

  DROP FUNCTION IF EXISTS public.update_driver_rating_summary();
  DROP FUNCTION IF EXISTS public.set_ratings_updated_at();
END
$$;
COMMIT;
