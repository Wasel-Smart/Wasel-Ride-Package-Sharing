BEGIN;

-- Add missing columns to trips table that the edge function handlers expect
-- These columns exist in the baseline schema but were not included in the production operating model

ALTER TABLE public.trips
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS vehicle_make TEXT,
  ADD COLUMN IF NOT EXISTS vehicle_model TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS departure_date DATE;

-- Create partial index for deleted_at to support soft delete queries
CREATE INDEX IF NOT EXISTS idx_trips_deleted_at
  ON public.trips(deleted_at)
  WHERE deleted_at IS NULL;

-- Update RLS policy to include deleted_at check for public select
-- The existing policy in production operating model uses trip_status check
-- We need to ensure it also checks deleted_at IS NULL
DROP POLICY IF EXISTS trips_public_open_select ON public.trips;
CREATE POLICY trips_public_open_select ON public.trips
  FOR SELECT USING (
    trip_status IN ('open', 'booked', 'in_progress')
    AND deleted_at IS NULL
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.drivers d
      WHERE d.driver_id = trips.driver_id
        AND d.user_id = public.current_user_id()
    )
  );

COMMIT;
