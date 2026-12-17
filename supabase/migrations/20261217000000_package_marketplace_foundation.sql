-- =============================================================================
-- Migration: Package Marketplace Foundation
-- Date:      2026-12-17
-- Purpose:
--   Complete the package marketplace with the tables, state machine, indexes,
--   RLS policies and RPCs required for a production-grade city-to-city
--   package-sharing service.
--
-- New tables:
--   package_routes          -- driver-published available intercity routes
--   package_disputes        -- package-level dispute records (separate from payment_disputes)
--   package_refunds         -- refund records per package
--   package_attachments     -- photo proofs and supporting files
--   package_status_history  -- normalized status audit trail
--
-- Schema additions to public.packages:
--   booking_lifecycle_status -- canonical state machine column
--   recipient_id             -- optional registered recipient
--   pickup_window_start/end  -- sender-specified pickup window
--   delivery_window_start/end
--   category                 -- document/electronics/clothing/food/other/fragile
--   dimensions_cm            -- jsonb {l,w,h}
--   prohibited_check         -- boolean: prohibited items declared absent
--   notes_for_driver
--   cancelled_at, completed_at, expired_at, returned_at
--   pagination_cursor        -- cursor for keyset pagination on list queries
--
-- State machine (booking_lifecycle_status):
--   DRAFT -> PUBLISHED -> MATCHED -> ACCEPTED -> PAYMENT_PENDING ->
--   CONFIRMED -> PICKED_UP -> IN_TRANSIT -> DELIVERED -> COMPLETED
--   Alternative: CANCELLED, EXPIRED, REJECTED, DISPUTED,
--                RETURN_PENDING, RETURNED
-- =============================================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- 0. Enum for state machine (additive only)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'pkg_lifecycle_status') THEN
    CREATE TYPE public.pkg_lifecycle_status AS ENUM (
      'DRAFT',
      'PUBLISHED',
      'MATCHED',
      'ACCEPTED',
      'PAYMENT_PENDING',
      'CONFIRMED',
      'PICKED_UP',
      'IN_TRANSIT',
      'DELIVERED',
      'COMPLETED',
      'CANCELLED',
      'EXPIRED',
      'REJECTED',
      'DISPUTED',
      'RETURN_PENDING',
      'RETURNED'
    );
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Extend public.packages with lifecycle and enrichment columns
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.packages
  ADD COLUMN IF NOT EXISTS booking_lifecycle_status public.pkg_lifecycle_status NOT NULL DEFAULT 'PUBLISHED',
  ADD COLUMN IF NOT EXISTS recipient_id              uuid REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pickup_window_start       timestamptz,
  ADD COLUMN IF NOT EXISTS pickup_window_end         timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_window_start     timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_window_end       timestamptz,
  ADD COLUMN IF NOT EXISTS category                  text NOT NULL DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS dimensions_cm             jsonb,
  ADD COLUMN IF NOT EXISTS prohibited_check          boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS notes_for_driver          text,
  ADD COLUMN IF NOT EXISTS cancelled_at              timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at              timestamptz,
  ADD COLUMN IF NOT EXISTS expired_at                timestamptz,
  ADD COLUMN IF NOT EXISTS returned_at               timestamptz,
  ADD COLUMN IF NOT EXISTS idempotency_key           text;

-- Category constraint
ALTER TABLE public.packages
  DROP CONSTRAINT IF EXISTS chk_packages_category;
ALTER TABLE public.packages
  ADD CONSTRAINT chk_packages_category
  CHECK (category IN ('document','electronics','clothing','food','other','fragile','restricted'));

-- Idempotency key unique index (NULL allowed for legacy rows)
CREATE UNIQUE INDEX IF NOT EXISTS idx_packages_idempotency_key
  ON public.packages (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Back-fill lifecycle status from the operative 'status' column so existing
-- rows are not left at the DEFAULT.
UPDATE public.packages SET booking_lifecycle_status =
  CASE status
    WHEN 'posted'      THEN 'PUBLISHED'::public.pkg_lifecycle_status
    WHEN 'assigned'    THEN 'MATCHED'::public.pkg_lifecycle_status
    WHEN 'in_transit'  THEN 'IN_TRANSIT'::public.pkg_lifecycle_status
    WHEN 'delivered'   THEN 'DELIVERED'::public.pkg_lifecycle_status
    WHEN 'cancelled'   THEN 'CANCELLED'::public.pkg_lifecycle_status
    WHEN 'disputed'    THEN 'DISPUTED'::public.pkg_lifecycle_status
    ELSE                    'PUBLISHED'::public.pkg_lifecycle_status
  END
WHERE booking_lifecycle_status = 'PUBLISHED'; -- only rows still at the default

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. package_routes — driver-published available intercity routes
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.package_routes (
  route_id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id           uuid NOT NULL REFERENCES public.drivers(driver_id) ON DELETE CASCADE,
  origin_city         text NOT NULL CHECK (char_length(origin_city)   BETWEEN 2 AND 160),
  destination_city    text NOT NULL CHECK (char_length(destination_city) BETWEEN 2 AND 160),
  departure_time      timestamptz NOT NULL,
  available_weight_kg numeric(8,2) NOT NULL DEFAULT 0 CHECK (available_weight_kg >= 0),
  max_weight_kg       numeric(8,2) NOT NULL DEFAULT 50 CHECK (max_weight_kg > 0),
  available_slots     integer NOT NULL DEFAULT 1 CHECK (available_slots >= 0),
  max_slots           integer NOT NULL DEFAULT 10 CHECK (max_slots > 0),
  accepted_sizes      text[] NOT NULL DEFAULT ARRAY['small','medium','large'],
  conditions          text,
  status              text NOT NULL DEFAULT 'open'
                        CHECK (status IN ('open','closed','full','cancelled','completed')),
  price_per_kg_jod    numeric(8,2),
  trip_id             uuid REFERENCES public.trips(trip_id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at          timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_route_weight CHECK (max_weight_kg >= available_weight_kg),
  CONSTRAINT chk_route_slots  CHECK (max_slots >= available_slots)
);

CREATE INDEX IF NOT EXISTS idx_package_routes_corridor
  ON public.package_routes (origin_city, destination_city)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_package_routes_driver
  ON public.package_routes (driver_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_package_routes_departure
  ON public.package_routes (departure_time)
  WHERE status = 'open';

-- RLS
ALTER TABLE public.package_routes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pkg_routes_read_open ON public.package_routes;
CREATE POLICY pkg_routes_read_open ON public.package_routes
  FOR SELECT TO authenticated
  USING (status = 'open' OR driver_id IN (
    SELECT driver_id FROM public.drivers WHERE user_id = (auth.uid())
  ) OR public.is_admin());

DROP POLICY IF EXISTS pkg_routes_driver_insert ON public.package_routes;
CREATE POLICY pkg_routes_driver_insert ON public.package_routes
  FOR INSERT TO authenticated
  WITH CHECK (driver_id IN (
    SELECT driver_id FROM public.drivers WHERE user_id = (auth.uid())
  ));

DROP POLICY IF EXISTS pkg_routes_driver_update ON public.package_routes;
CREATE POLICY pkg_routes_driver_update ON public.package_routes
  FOR UPDATE TO authenticated
  USING (driver_id IN (
    SELECT driver_id FROM public.drivers WHERE user_id = (auth.uid())
  ) OR public.is_admin());

DROP POLICY IF EXISTS pkg_routes_service_role ON public.package_routes;
CREATE POLICY pkg_routes_service_role ON public.package_routes
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- updated_at trigger
DROP TRIGGER IF EXISTS package_routes_updated_at ON public.package_routes;
CREATE TRIGGER package_routes_updated_at
  BEFORE UPDATE ON public.package_routes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. package_attachments — photo proofs and supporting files
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.package_attachments (
  attachment_id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id      uuid NOT NULL REFERENCES public.packages(package_id) ON DELETE CASCADE,
  uploaded_by     uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  attachment_type text NOT NULL
                    CHECK (attachment_type IN ('item_photo','pickup_proof','delivery_proof','dispute_evidence','other')),
  storage_path    text NOT NULL CHECK (char_length(storage_path) BETWEEN 5 AND 500),
  signed_url      text,
  signed_url_expires_at timestamptz,
  mime_type       text CHECK (mime_type ~ '^(image|application)/.+$'),
  size_bytes      bigint CHECK (size_bytes >= 0),
  created_at      timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_pkg_attachments_package
  ON public.package_attachments (package_id, attachment_type);

ALTER TABLE public.package_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pkg_attachments_owner ON public.package_attachments;
CREATE POLICY pkg_attachments_owner ON public.package_attachments
  FOR ALL TO authenticated
  USING (
    uploaded_by = (auth.uid()) OR
    package_id IN (
      SELECT p.package_id FROM public.packages p
       WHERE p.sender_id = (auth.uid())
          OR p.carrier_id = (auth.uid())
    ) OR public.is_admin()
  );

DROP POLICY IF EXISTS pkg_attachments_service ON public.package_attachments;
CREATE POLICY pkg_attachments_service ON public.package_attachments
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. package_status_history — normalized status audit trail
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.package_status_history (
  history_id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id          uuid NOT NULL REFERENCES public.packages(package_id) ON DELETE CASCADE,
  previous_status     text,
  new_status          text NOT NULL,
  lifecycle_status    public.pkg_lifecycle_status,
  changed_by          uuid REFERENCES public.users(id) ON DELETE SET NULL,
  actor_role          text CHECK (actor_role IN ('sender','carrier','admin','system')),
  source              text,  -- e.g. 'verify-pickup', 'cancel', 'outbox-worker'
  metadata            jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at          timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_pkg_status_history_package
  ON public.package_status_history (package_id, created_at DESC);

ALTER TABLE public.package_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pkg_status_history_read ON public.package_status_history;
CREATE POLICY pkg_status_history_read ON public.package_status_history
  FOR SELECT TO authenticated
  USING (
    package_id IN (
      SELECT p.package_id FROM public.packages p
       WHERE p.sender_id = (auth.uid())
          OR p.carrier_id = (auth.uid())
    ) OR public.is_admin()
  );

DROP POLICY IF EXISTS pkg_status_history_service ON public.package_status_history;
CREATE POLICY pkg_status_history_service ON public.package_status_history
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. package_disputes — package-level disputes (separate from Stripe disputes)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.package_disputes (
  dispute_id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id          uuid NOT NULL REFERENCES public.packages(package_id) ON DELETE RESTRICT,
  raised_by           uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  reason              text NOT NULL CHECK (char_length(reason) BETWEEN 5 AND 500),
  resolution          text,
  status              text NOT NULL DEFAULT 'open'
                        CHECK (status IN ('open','under_review','resolved','closed','escalated')),
  resolved_by         uuid REFERENCES public.users(id) ON DELETE SET NULL,
  resolved_at         timestamptz,
  refund_issued       boolean NOT NULL DEFAULT false,
  refund_amount_jod   numeric(14,2),
  created_at          timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at          timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_pkg_disputes_one_open_per_pkg
  ON public.package_disputes (package_id)
  WHERE status IN ('open','under_review','escalated');

CREATE INDEX IF NOT EXISTS idx_pkg_disputes_status
  ON public.package_disputes (status, created_at DESC)
  WHERE status NOT IN ('resolved','closed');

ALTER TABLE public.package_disputes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pkg_disputes_parties ON public.package_disputes;
CREATE POLICY pkg_disputes_parties ON public.package_disputes
  FOR SELECT TO authenticated
  USING (
    raised_by = (auth.uid()) OR
    package_id IN (
      SELECT p.package_id FROM public.packages p
       WHERE p.sender_id = (auth.uid())
          OR p.carrier_id = (auth.uid())
    ) OR public.is_admin()
  );

DROP POLICY IF EXISTS pkg_disputes_raise ON public.package_disputes;
CREATE POLICY pkg_disputes_raise ON public.package_disputes
  FOR INSERT TO authenticated
  WITH CHECK (
    raised_by = (auth.uid()) AND
    package_id IN (
      SELECT p.package_id FROM public.packages p
       WHERE p.sender_id = (auth.uid())
          OR p.carrier_id = (auth.uid())
    )
  );

DROP POLICY IF EXISTS pkg_disputes_service ON public.package_disputes;
CREATE POLICY pkg_disputes_service ON public.package_disputes
  FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS pkg_disputes_updated_at ON public.package_disputes;
CREATE TRIGGER pkg_disputes_updated_at
  BEFORE UPDATE ON public.package_disputes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. package_refunds — refund records per package
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.package_refunds (
  refund_id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id          uuid NOT NULL REFERENCES public.packages(package_id) ON DELETE RESTRICT,
  wallet_transaction_id uuid,
  amount_jod          numeric(14,3) NOT NULL CHECK (amount_jod > 0),
  reason              text NOT NULL,
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','processed','failed','reversed')),
  processed_at        timestamptz,
  initiated_by        uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at          timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_pkg_refunds_package
  ON public.package_refunds (package_id);

ALTER TABLE public.package_refunds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pkg_refunds_sender_read ON public.package_refunds;
CREATE POLICY pkg_refunds_sender_read ON public.package_refunds
  FOR SELECT TO authenticated
  USING (
    package_id IN (
      SELECT p.package_id FROM public.packages p
       WHERE p.sender_id = (auth.uid())
    ) OR public.is_admin()
  );

DROP POLICY IF EXISTS pkg_refunds_service ON public.package_refunds;
CREATE POLICY pkg_refunds_service ON public.package_refunds
  FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS pkg_refunds_updated_at ON public.package_refunds;
CREATE TRIGGER pkg_refunds_updated_at
  BEFORE UPDATE ON public.package_refunds
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Additional indexes on public.packages for the full state machine
-- ─────────────────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_packages_lifecycle_status
  ON public.packages (booking_lifecycle_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_packages_sender_lifecycle
  ON public.packages (sender_id, booking_lifecycle_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_packages_corridor_open
  ON public.packages (origin_name, destination_name, booking_lifecycle_status)
  WHERE booking_lifecycle_status IN ('PUBLISHED','MATCHED');

CREATE INDEX IF NOT EXISTS idx_packages_delivered_payout
  ON public.packages (carrier_id, escrow_released)
  WHERE booking_lifecycle_status = 'DELIVERED' AND escrow_released = false;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Trigger: auto-append to package_status_history on packages UPDATE
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pkg_record_status_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.status IS DISTINCT FROM OLD.status)
     OR (NEW.booking_lifecycle_status IS DISTINCT FROM OLD.booking_lifecycle_status)
  THEN
    INSERT INTO public.package_status_history (
      package_id,
      previous_status,
      new_status,
      lifecycle_status,
      actor_role,
      source,
      metadata
    ) VALUES (
      NEW.package_id,
      OLD.status,
      NEW.status,
      NEW.booking_lifecycle_status,
      'system',
      TG_NAME,
      jsonb_build_object(
        'old_lifecycle', OLD.booking_lifecycle_status,
        'new_lifecycle', NEW.booking_lifecycle_status
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_packages_status_history ON public.packages;
CREATE TRIGGER trg_packages_status_history
  AFTER UPDATE ON public.packages
  FOR EACH ROW
  EXECUTE FUNCTION public.pkg_record_status_history();

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. RPC: app_open_package_dispute (atomic; prevents duplicate open disputes)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_open_package_dispute(
  p_package_id  uuid,
  p_raised_by   uuid,
  p_reason      text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pkg     record;
  v_disp_id uuid;
BEGIN
  SELECT package_id, sender_id, carrier_id, status INTO v_pkg
    FROM public.packages
   WHERE package_id = p_package_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Package not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_pkg.sender_id <> p_raised_by AND v_pkg.carrier_id <> p_raised_by THEN
    RAISE EXCEPTION 'Only the sender or carrier may open a dispute'
      USING ERRCODE = '42501';
  END IF;

  IF v_pkg.status IN ('cancelled','returned') THEN
    RAISE EXCEPTION 'Cannot dispute a % package', v_pkg.status
      USING ERRCODE = '23514';
  END IF;

  -- Idempotent: if an open dispute already exists, return its id
  SELECT dispute_id INTO v_disp_id
    FROM public.package_disputes
   WHERE package_id = p_package_id
     AND status IN ('open','under_review','escalated')
   LIMIT 1;

  IF FOUND THEN
    RETURN v_disp_id;
  END IF;

  INSERT INTO public.package_disputes (package_id, raised_by, reason, status)
  VALUES (p_package_id, p_raised_by, p_reason, 'open')
  RETURNING dispute_id INTO v_disp_id;

  UPDATE public.packages
     SET status = 'disputed',
         booking_lifecycle_status = 'DISPUTED'
   WHERE package_id = p_package_id;

  INSERT INTO public.package_events (package_id, event_type, event_status, notes, created_by)
  VALUES (p_package_id, 'dispute_opened', 'disputed', p_reason, p_raised_by);

  RETURN v_disp_id;
END;
$$;

REVOKE ALL ON FUNCTION public.app_open_package_dispute(uuid, uuid, text)
  FROM public, anon;
GRANT EXECUTE ON FUNCTION public.app_open_package_dispute(uuid, uuid, text)
  TO authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 10. RPC: app_complete_package (DELIVERED -> COMPLETED + idempotent)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_complete_package(
  p_package_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pkg record;
BEGIN
  SELECT package_id, status, delivery_verified, escrow_released INTO v_pkg
    FROM public.packages
   WHERE package_id = p_package_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Package not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_pkg.status = 'completed' THEN
    RETURN; -- idempotent
  END IF;

  IF v_pkg.status <> 'delivered' OR NOT v_pkg.delivery_verified THEN
    RAISE EXCEPTION 'Package must be in delivered+verified state before completion'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.packages
     SET status = 'completed',
         booking_lifecycle_status = 'COMPLETED',
         completed_at = timezone('utc', now())
   WHERE package_id = p_package_id;

  INSERT INTO public.package_events (package_id, event_type, event_status, notes)
  VALUES (p_package_id, 'completed', 'completed', 'Package lifecycle completed');
END;
$$;

REVOKE ALL ON FUNCTION public.app_complete_package(uuid)
  FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_complete_package(uuid) TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 11. RPC: app_publish_package_route (driver publishes an available route)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_publish_package_route(
  p_driver_id         uuid,
  p_origin_city       text,
  p_destination_city  text,
  p_departure_time    timestamptz,
  p_max_weight_kg     numeric,
  p_max_slots         integer,
  p_accepted_sizes    text[],
  p_conditions        text,
  p_price_per_kg_jod  numeric,
  p_trip_id           uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_route_id uuid;
BEGIN
  IF p_max_weight_kg <= 0 OR p_max_slots <= 0 THEN
    RAISE EXCEPTION 'max_weight_kg and max_slots must be positive'
      USING ERRCODE = '23514';
  END IF;

  IF lower(trim(p_origin_city)) = lower(trim(p_destination_city)) THEN
    RAISE EXCEPTION 'Origin and destination must be different'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.package_routes (
    driver_id, origin_city, destination_city, departure_time,
    available_weight_kg, max_weight_kg,
    available_slots, max_slots,
    accepted_sizes, conditions,
    price_per_kg_jod, trip_id, status
  ) VALUES (
    p_driver_id, trim(p_origin_city), trim(p_destination_city), p_departure_time,
    p_max_weight_kg, p_max_weight_kg,
    p_max_slots, p_max_slots,
    coalesce(p_accepted_sizes, ARRAY['small','medium','large']), p_conditions,
    p_price_per_kg_jod, p_trip_id, 'open'
  )
  RETURNING route_id INTO v_route_id;

  RETURN v_route_id;
END;
$$;

REVOKE ALL ON FUNCTION public.app_publish_package_route(uuid, text, text, timestamptz, numeric, integer, text[], text, numeric, uuid)
  FROM public, anon;
GRANT EXECUTE ON FUNCTION public.app_publish_package_route(uuid, text, text, timestamptz, numeric, integer, text[], text, numeric, uuid)
  TO authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 12. RPC: app_match_package_to_route (atomic capacity claim on package_routes)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.app_match_package_to_route(
  p_package_id  uuid,
  p_route_id    uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pkg   record;
  v_route record;
BEGIN
  SELECT package_id, sender_id, origin_name, destination_name,
         status, booking_lifecycle_status, weight_kg, size, trip_id
    INTO v_pkg
    FROM public.packages
   WHERE package_id = p_package_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Package not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_pkg.status NOT IN ('posted','published') OR v_pkg.trip_id IS NOT NULL THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'package_not_matchable');
  END IF;

  SELECT route_id, driver_id, available_weight_kg, available_slots,
         max_weight_kg, accepted_sizes, status, trip_id
    INTO v_route
    FROM public.package_routes
   WHERE route_id = p_route_id
     AND status = 'open'
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'route_not_found_or_closed');
  END IF;

  -- Capacity check
  IF v_route.available_slots <= 0 THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'route_full');
  END IF;
  IF v_pkg.weight_kg > v_route.available_weight_kg THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'weight_exceeds_capacity');
  END IF;
  IF v_pkg.size IS NOT NULL AND NOT (v_pkg.size = ANY(v_route.accepted_sizes)) THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'size_not_accepted');
  END IF;

  -- Atomically decrement capacity
  UPDATE public.package_routes
     SET available_weight_kg = available_weight_kg - coalesce(v_pkg.weight_kg, 0),
         available_slots     = available_slots - 1,
         status = CASE WHEN available_slots - 1 <= 0 THEN 'full' ELSE 'open' END
   WHERE route_id = p_route_id
     AND available_slots > 0;

  -- Link package to route/trip
  UPDATE public.packages
     SET trip_id                = v_route.trip_id,
         carrier_id             = (SELECT user_id FROM public.drivers WHERE driver_id = v_route.driver_id LIMIT 1),
         status                 = 'assigned',
         booking_lifecycle_status = 'MATCHED'
   WHERE package_id = p_package_id;

  INSERT INTO public.package_events (package_id, event_type, event_status, notes)
  VALUES (p_package_id, 'matched_to_route', 'assigned',
          format('{"route_id":"%s","driver_id":"%s"}', p_route_id, v_route.driver_id));

  RETURN jsonb_build_object('matched', true, 'route_id', p_route_id, 'driver_id', v_route.driver_id);
END;
$$;

REVOKE ALL ON FUNCTION public.app_match_package_to_route(uuid, uuid)
  FROM public, anon;
GRANT EXECUTE ON FUNCTION public.app_match_package_to_route(uuid, uuid)
  TO authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 13. RLS: extend packages SELECT to allow reading booking_lifecycle_status
-- ─────────────────────────────────────────────────────────────────────────────
-- (packages RLS policies already exist; this grants the new column via policy
--  the existing USING clause already covers.)
GRANT SELECT (booking_lifecycle_status, recipient_id, category, dimensions_cm,
              pickup_window_start, pickup_window_end,
              delivery_window_start, delivery_window_end,
              prohibited_check, notes_for_driver,
              cancelled_at, completed_at, expired_at, returned_at)
  ON public.packages TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 14. Pagination helper: keyset pagination on sender packages
-- ─────────────────────────────────────────────────────────────────────────────
-- The edge function uses cursor-based pagination on (created_at DESC, package_id).
-- A composite index covering both directions is needed for efficient seeks.
CREATE INDEX IF NOT EXISTS idx_packages_sender_keyset
  ON public.packages (sender_id, created_at DESC, package_id DESC);

CREATE INDEX IF NOT EXISTS idx_packages_carrier_keyset
  ON public.packages (carrier_id, created_at DESC, package_id DESC);

-- ─────────────────────────────────────────────────────────────────────────────
-- 15. Notify PostgREST to reload schema
-- ─────────────────────────────────────────────────────────────────────────────
NOTIFY pgrst, 'reload schema';

COMMIT;
