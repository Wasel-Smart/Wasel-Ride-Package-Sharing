-- Saved searches are part of the documented runtime schema but were missing
-- from the ordered migration history. Create the table before the privilege
-- normalization migration grants access to it.
BEGIN;

CREATE TABLE IF NOT EXISTS public.saved_searches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name text NOT NULL,
  from_location text NOT NULL,
  to_location text NOT NULL,
  preferences jsonb,
  notification_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT saved_searches_name_not_blank CHECK (length(btrim(name)) > 0),
  CONSTRAINT saved_searches_from_not_blank CHECK (length(btrim(from_location)) > 0),
  CONSTRAINT saved_searches_to_not_blank CHECK (length(btrim(to_location)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_saved_searches_user_updated
  ON public.saved_searches (user_id, updated_at DESC);

ALTER TABLE public.saved_searches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS saved_searches_select_own ON public.saved_searches;
CREATE POLICY saved_searches_select_own
  ON public.saved_searches FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS saved_searches_insert_own ON public.saved_searches;
CREATE POLICY saved_searches_insert_own
  ON public.saved_searches FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS saved_searches_update_own ON public.saved_searches;
CREATE POLICY saved_searches_update_own
  ON public.saved_searches FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS saved_searches_delete_own ON public.saved_searches;
CREATE POLICY saved_searches_delete_own
  ON public.saved_searches FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_searches TO authenticated;
GRANT ALL ON public.saved_searches TO service_role;

COMMIT;
