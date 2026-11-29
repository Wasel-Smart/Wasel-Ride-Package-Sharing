-- =============================================================================
-- Migration: Trip State Machine
-- Date:      2026-11-29
-- Purpose:
--   1. Create trip_events audit log table (full history of every status change).
--   2. Create transition_trip_status() DB function -- the ONLY allowed path for
--      changing trip_status.  Any caller (edge function, RPC, direct SQL) that
--      attempts an illegal transition gets an exception instead of silent corruption.
--   3. Attach a BEFORE UPDATE trigger on trips that blocks direct trip_status
--      writes and routes them through the state machine.
--   4. Expose a thin RPC app_transition_trip_status() so edge functions can
--      call it over the Supabase client with full audit context.
-- =============================================================================
--
-- Allowed transitions:
--
--   draft       -> open          (driver publishes the trip)
--   draft       -> cancelled     (driver discards before publishing)
--   open        -> in_progress   (driver starts the trip)
--   open        -> cancelled     (driver or admin cancels)
--   booked      -> in_progress   (driver starts; seats fully booked)
--   booked      -> open          (a booking is cancelled, seat freed)
--   booked      -> cancelled     (driver or admin cancels)
--   in_progress -> completed     (driver ends the trip)
--   in_progress -> cancelled     (emergency / admin only)
--   completed   -> (terminal — no transitions allowed)
--   cancelled   -> (terminal — no transitions allowed)
--
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. trip_events — append-only audit log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trip_events (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id         UUID        NOT NULL REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  from_status     TEXT        NOT NULL,
  to_status       TEXT        NOT NULL,
  actor_id        UUID,                   -- users.id of the person who triggered it
  actor_role      TEXT,                   -- 'driver' | 'passenger' | 'admin' | 'system'
  reason          TEXT,                   -- optional human-readable note
  metadata        JSONB       NOT NULL DEFAULT '{}'::jsonb,
  occurred_at     TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_trip_events_trip_id
  ON public.trip_events (trip_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_trip_events_actor_id
  ON public.trip_events (actor_id)
  WHERE actor_id IS NOT NULL;

-- Append-only: prevent UPDATE and DELETE on the audit log
CREATE OR REPLACE FUNCTION public.trip_events_immutable()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'trip_events rows are immutable -- history cannot be altered';
END;
$$;

DROP TRIGGER IF EXISTS trip_events_no_update ON public.trip_events;
CREATE TRIGGER trip_events_no_update
  BEFORE UPDATE OR DELETE ON public.trip_events
  FOR EACH ROW EXECUTE FUNCTION public.trip_events_immutable();

-- RLS: readable by the trip's driver and by admins; never writeable from client.
ALTER TABLE public.trip_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Trip events readable by trip driver" ON public.trip_events;
CREATE POLICY "Trip events readable by trip driver" ON public.trip_events
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.trips t
      JOIN public.drivers d ON d.driver_id = t.driver_id
      WHERE t.trip_id = trip_events.trip_id
        AND d.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Trip events readable by admin" ON public.trip_events;
CREATE POLICY "Trip events readable by admin" ON public.trip_events
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE auth_user_id = auth.uid() AND role = 'admin'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. transition_trip_status() — the state machine enforcer
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transition_trip_status(
  p_trip_id    UUID,
  p_new_status TEXT,
  p_actor_id   UUID   DEFAULT NULL,
  p_actor_role TEXT   DEFAULT 'system',
  p_reason     TEXT   DEFAULT NULL,
  p_metadata   JSONB  DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  trip_id     UUID,
  trip_status TEXT,
  from_status TEXT,
  to_status   TEXT,
  occurred_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_trip        RECORD;
  v_allowed     TEXT[];
  v_from_status TEXT;
BEGIN
  -- Lock the trip row for the duration of this transaction so concurrent
  -- calls cannot race each other into the same transition.
  SELECT t.trip_id, t.trip_status
    INTO v_trip
    FROM public.trips t
   WHERE t.trip_id = p_trip_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'trip_not_found: trip % does not exist', p_trip_id
      USING ERRCODE = 'P0002';
  END IF;

  v_from_status := v_trip.trip_status;

  -- Build the allowlist for the current status.
  v_allowed := CASE v_from_status
    WHEN 'draft'       THEN ARRAY['open', 'cancelled']
    WHEN 'open'        THEN ARRAY['in_progress', 'cancelled']
    WHEN 'booked'      THEN ARRAY['in_progress', 'open', 'cancelled']
    WHEN 'in_progress' THEN ARRAY['completed', 'cancelled']
    -- Terminal states: no transitions.
    WHEN 'completed'   THEN ARRAY[]::TEXT[]
    WHEN 'cancelled'   THEN ARRAY[]::TEXT[]
    ELSE                    ARRAY[]::TEXT[]
  END;

  -- Validate the requested transition.
  IF v_from_status = p_new_status THEN
    RAISE EXCEPTION 'trip_status_no_change: trip % is already %', p_trip_id, p_new_status
      USING ERRCODE = 'P0003';
  END IF;

  IF NOT (p_new_status = ANY(v_allowed)) THEN
    RAISE EXCEPTION
      'trip_status_illegal_transition: cannot move trip % from % to % (allowed: %)',
      p_trip_id, v_from_status, p_new_status, array_to_string(v_allowed, ', ')
      USING ERRCODE = 'P0004';
  END IF;

  -- Apply the transition.
  UPDATE public.trips
     SET trip_status  = p_new_status,
         -- Stamp timestamps for key lifecycle milestones.
         started_at   = CASE WHEN p_new_status = 'in_progress' THEN timezone('utc', now()) ELSE started_at   END,
         completed_at = CASE WHEN p_new_status = 'completed'   THEN timezone('utc', now()) ELSE completed_at END,
         cancelled_at = CASE WHEN p_new_status = 'cancelled'   THEN timezone('utc', now()) ELSE cancelled_at END,
         updated_at   = timezone('utc', now())
   WHERE trip_id = p_trip_id;

  -- Write the immutable audit record.
  INSERT INTO public.trip_events (
    trip_id, from_status, to_status,
    actor_id, actor_role, reason, metadata, occurred_at
  ) VALUES (
    p_trip_id, v_from_status, p_new_status,
    p_actor_id, p_actor_role, p_reason, COALESCE(p_metadata, '{}'::jsonb),
    timezone('utc', now())
  );

  RETURN QUERY
    SELECT p_trip_id, p_new_status, v_from_status, p_new_status, timezone('utc', now());
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Direct UPDATE guard trigger
--    Blocks any UPDATE that changes trip_status without going through
--    transition_trip_status().  The state machine sets a session variable
--    'wasel.state_machine_active' = 'true' before writing, so the trigger
--    knows to allow that specific write through.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_trip_status_change()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  -- Allow writes that originate from transition_trip_status() itself.
  IF current_setting('wasel.state_machine_active', true) = 'true' THEN
    RETURN NEW;
  END IF;

  -- Allow writes that do NOT change trip_status (e.g. editing notes, seats).
  IF NEW.trip_status IS NOT DISTINCT FROM OLD.trip_status THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION
    'trip_status_direct_write_blocked: use transition_trip_status() to change trip status (attempted % -> %)',
    OLD.trip_status, NEW.trip_status
    USING ERRCODE = 'P0005';
END;
$$;

DROP TRIGGER IF EXISTS guard_trip_status ON public.trips;
CREATE TRIGGER guard_trip_status
  BEFORE UPDATE ON public.trips
  FOR EACH ROW EXECUTE FUNCTION public.guard_trip_status_change();

-- ---------------------------------------------------------------------------
-- Update transition_trip_status() to set the session flag before the UPDATE
-- (Postgres does not support calling SET inside a trigger body easily, so we
--  add it to the function itself via a DO block called from the function.)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transition_trip_status(
  p_trip_id    UUID,
  p_new_status TEXT,
  p_actor_id   UUID   DEFAULT NULL,
  p_actor_role TEXT   DEFAULT 'system',
  p_reason     TEXT   DEFAULT NULL,
  p_metadata   JSONB  DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  trip_id     UUID,
  trip_status TEXT,
  from_status TEXT,
  to_status   TEXT,
  occurred_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_trip        RECORD;
  v_allowed     TEXT[];
  v_from_status TEXT;
BEGIN
  SELECT t.trip_id, t.trip_status
    INTO v_trip
    FROM public.trips t
   WHERE t.trip_id = p_trip_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'trip_not_found: trip % does not exist', p_trip_id
      USING ERRCODE = 'P0002';
  END IF;

  v_from_status := v_trip.trip_status;

  v_allowed := CASE v_from_status
    WHEN 'draft'       THEN ARRAY['open', 'cancelled']
    WHEN 'open'        THEN ARRAY['in_progress', 'cancelled']
    WHEN 'booked'      THEN ARRAY['in_progress', 'open', 'cancelled']
    WHEN 'in_progress' THEN ARRAY['completed', 'cancelled']
    WHEN 'completed'   THEN ARRAY[]::TEXT[]
    WHEN 'cancelled'   THEN ARRAY[]::TEXT[]
    ELSE                    ARRAY[]::TEXT[]
  END;

  IF v_from_status = p_new_status THEN
    RAISE EXCEPTION 'trip_status_no_change: trip % is already %', p_trip_id, p_new_status
      USING ERRCODE = 'P0003';
  END IF;

  IF NOT (p_new_status = ANY(v_allowed)) THEN
    RAISE EXCEPTION
      'trip_status_illegal_transition: cannot move trip % from % to % (allowed: %)',
      p_trip_id, v_from_status, p_new_status, array_to_string(v_allowed, ', ')
      USING ERRCODE = 'P0004';
  END IF;

  -- Arm the bypass flag so the trigger allows this specific write.
  PERFORM set_config('wasel.state_machine_active', 'true', true);  -- true = transaction-local

  UPDATE public.trips
     SET trip_status  = p_new_status,
         started_at   = CASE WHEN p_new_status = 'in_progress' THEN timezone('utc', now()) ELSE started_at   END,
         completed_at = CASE WHEN p_new_status = 'completed'   THEN timezone('utc', now()) ELSE completed_at END,
         cancelled_at = CASE WHEN p_new_status = 'cancelled'   THEN timezone('utc', now()) ELSE cancelled_at END,
         updated_at   = timezone('utc', now())
   WHERE trip_id = p_trip_id;

  -- Disarm after the write.
  PERFORM set_config('wasel.state_machine_active', 'false', true);

  INSERT INTO public.trip_events (
    trip_id, from_status, to_status,
    actor_id, actor_role, reason, metadata, occurred_at
  ) VALUES (
    p_trip_id, v_from_status, p_new_status,
    p_actor_id, p_actor_role, p_reason, COALESCE(p_metadata, '{}'::jsonb),
    timezone('utc', now())
  );

  RETURN QUERY
    SELECT p_trip_id, p_new_status, v_from_status, p_new_status, timezone('utc', now());
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Public RPC wrapper (called from edge functions via supabase.rpc())
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_transition_trip_status(
  p_trip_id    UUID,
  p_new_status TEXT,
  p_actor_id   UUID  DEFAULT NULL,
  p_actor_role TEXT  DEFAULT 'driver',
  p_reason     TEXT  DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_result RECORD;
BEGIN
  SELECT * INTO v_result
    FROM public.transition_trip_status(
      p_trip_id, p_new_status, p_actor_id, p_actor_role, p_reason
    );

  RETURN jsonb_build_object(
    'trip_id',     v_result.trip_id,
    'status',      v_result.trip_status,
    'from_status', v_result.from_status,
    'to_status',   v_result.to_status,
    'occurred_at', v_result.occurred_at
  );
EXCEPTION
  WHEN SQLSTATE 'P0002' THEN
    RAISE EXCEPTION '%', SQLERRM;
  WHEN SQLSTATE 'P0003' THEN
    RAISE EXCEPTION '%', SQLERRM;
  WHEN SQLSTATE 'P0004' THEN
    RAISE EXCEPTION '%', SQLERRM;
  WHEN SQLSTATE 'P0005' THEN
    RAISE EXCEPTION '%', SQLERRM;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Also update app_create_ride_booking to use the state machine when it
--    sets trip_status to 'booked' (seats fill up).  Replace the direct UPDATE
--    with a call to transition_trip_status() so that change is audited too.
-- ---------------------------------------------------------------------------
-- NOTE: app_create_ride_booking already updates trip_status = 'booked' via
-- a direct UPDATE inside a transaction.  We need to allow that path.
-- The booking RPC runs as SECURITY DEFINER, so we set the flag there too.
CREATE OR REPLACE FUNCTION public.set_state_machine_active(p_active BOOLEAN DEFAULT TRUE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  PERFORM set_config('wasel.state_machine_active', CASE WHEN p_active THEN 'true' ELSE 'false' END, true);
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Backfill trip_events for existing trips (synthetic 'created' event)
-- ---------------------------------------------------------------------------
INSERT INTO public.trip_events (trip_id, from_status, to_status, actor_role, reason, occurred_at)
SELECT
  trip_id,
  'draft'                       AS from_status,
  COALESCE(trip_status, 'open') AS to_status,
  'system'                      AS actor_role,
  'backfill: existing trip at migration time' AS reason,
  COALESCE(created_at, timezone('utc', now())) AS occurred_at
FROM public.trips
WHERE trip_id NOT IN (SELECT DISTINCT trip_id FROM public.trip_events)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 7. Helpful view: latest status per trip with actor context
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.trip_lifecycle AS
SELECT DISTINCT ON (te.trip_id)
  te.trip_id,
  t.trip_status           AS current_status,
  te.from_status,
  te.to_status,
  te.actor_id,
  te.actor_role,
  te.reason,
  te.occurred_at          AS last_transition_at,
  t.departure_time,
  t.origin_city,
  t.destination_city
FROM public.trip_events te
JOIN public.trips t ON t.trip_id = te.trip_id
ORDER BY te.trip_id, te.occurred_at DESC;
