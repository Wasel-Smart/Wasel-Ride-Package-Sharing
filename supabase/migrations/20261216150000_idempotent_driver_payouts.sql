-- Make booking and package driver payouts idempotent under concurrent retries.
-- A unique transaction reference is the final financial backstop; row locks serialize
-- status transitions, and every wallet/fee-ledger write remains in one DB transaction.
BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.transactions
    WHERE transaction_type = 'driver_earning'::public.transaction_type_v2
      AND direction = 'credit'
      AND reference_type IN ('booking', 'package')
      AND reference_id IS NOT NULL
    GROUP BY reference_type, reference_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate driver-earning transactions exist; reconcile before enabling payout idempotency';
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS transactions_driver_earning_reference_uidx
  ON public.transactions (reference_type, reference_id)
  WHERE transaction_type = 'driver_earning'::public.transaction_type_v2
    AND direction = 'credit'
    AND reference_type IN ('booking', 'package')
    AND reference_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.app_credit_driver_earnings(p_booking_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_booking record;
  v_driver_user_id uuid;
  v_wallet_id uuid;
  v_transaction_id uuid;
  v_driver_earning numeric;
  v_platform_fee numeric;
  v_gross_amount numeric;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service_role is required' USING ERRCODE = '42501';
  END IF;
  IF p_booking_id IS NULL THEN
    RAISE EXCEPTION 'booking_id is required' USING ERRCODE = '22023';
  END IF;

  SELECT b.*, t.driver_id AS trip_driver_id
    INTO v_booking
    FROM public.bookings b
    JOIN public.trips t ON t.trip_id = b.trip_id
   WHERE b.booking_id = p_booking_id
   FOR UPDATE OF b;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT transaction_id
    INTO v_transaction_id
    FROM public.transactions
   WHERE reference_type = 'booking'
     AND reference_id = p_booking_id
     AND transaction_type = 'driver_earning'::public.transaction_type_v2
     AND direction = 'credit'
   LIMIT 1;

  IF FOUND THEN
    UPDATE public.bookings
       SET booking_status = 'completed',
           completed_at = coalesce(completed_at, now())
     WHERE booking_id = p_booking_id;
    RETURN v_transaction_id;
  END IF;

  IF lower(coalesce(v_booking.booking_status, '')) IN ('cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Cannot pay a cancelled or refunded booking' USING ERRCODE = '23514';
  END IF;
  IF lower(coalesce(v_booking.payment_status, '')) NOT IN ('paid', 'settled', 'captured') THEN
    RAISE EXCEPTION 'Booking payment is not settled' USING ERRCODE = '23514';
  END IF;
  IF lower(coalesce(v_booking.payment_method, '')) IN ('cash', 'cash_on_arrival', 'cash_on_delivery') THEN
    RAISE EXCEPTION 'Cash bookings must use the cash settlement flow' USING ERRCODE = '23514';
  END IF;

  v_platform_fee := coalesce(v_booking.platform_fee, 0);
  v_driver_earning := coalesce(v_booking.driver_earning, coalesce(v_booking.amount, 0) - v_platform_fee);
  v_gross_amount := coalesce(v_booking.amount, v_driver_earning + v_platform_fee);

  IF v_driver_earning < 0 OR v_platform_fee < 0
     OR v_driver_earning IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
     OR v_platform_fee IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
     OR v_gross_amount <= 0
     OR v_gross_amount IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
     OR (v_driver_earning = 0 AND v_platform_fee = 0) THEN
    RAISE EXCEPTION 'Invalid booking commission split' USING ERRCODE = '22023';
  END IF;

  SELECT user_id
    INTO v_driver_user_id
    FROM public.drivers
   WHERE driver_id = v_booking.trip_driver_id;
  IF v_driver_user_id IS NULL THEN
    RAISE EXCEPTION 'Assigned driver record not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_driver_earning > 0 THEN
    SELECT wallet_id
      INTO v_wallet_id
      FROM public.wallets
     WHERE user_id = v_driver_user_id;
    IF v_wallet_id IS NULL THEN
      RAISE EXCEPTION 'Driver wallet not found' USING ERRCODE = 'P0002';
    END IF;

    v_transaction_id := public.wallet_post_transaction(
      v_wallet_id,
      v_driver_earning,
      'driver_earning'::public.transaction_type_v2,
      'wallet_balance'::public.payment_method_v2,
      'credit',
      'booking',
      p_booking_id,
      jsonb_build_object(
        'booking_id', p_booking_id,
        'gross_amount', v_gross_amount,
        'driver_earning', v_driver_earning,
        'platform_fee', v_platform_fee
      )
    );
  END IF;

  IF v_platform_fee > 0 THEN
    INSERT INTO public.platform_fee_ledger (
      booking_id, amount, commission_pct, reference_type, metadata
    ) VALUES (
      p_booking_id,
      v_platform_fee,
      CASE WHEN v_gross_amount > 0 THEN round((v_platform_fee / v_gross_amount) * 100, 2) ELSE NULL END,
      'booking',
      jsonb_build_object('booking_id', p_booking_id, 'gross_amount', v_gross_amount, 'driver_earning', v_driver_earning)
    )
    ON CONFLICT (booking_id) WHERE booking_id IS NOT NULL DO NOTHING;
  END IF;

  UPDATE public.bookings
     SET booking_status = 'completed',
         completed_at = coalesce(completed_at, now())
   WHERE booking_id = p_booking_id;

  RETURN v_transaction_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.app_confirm_package_delivery(
  p_package_id uuid,
  p_driver_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_package public.packages%ROWTYPE;
  v_driver_user_id uuid;
  v_wallet_id uuid;
  v_transaction_id uuid;
  v_driver_earning numeric;
  v_platform_fee numeric;
  v_gross_amount numeric;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service_role is required' USING ERRCODE = '42501';
  END IF;
  IF p_package_id IS NULL OR p_driver_id IS NULL THEN
    RAISE EXCEPTION 'package_id and driver_id are required' USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO v_package
    FROM public.packages
   WHERE package_id = p_package_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Package not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT user_id
    INTO v_driver_user_id
    FROM public.drivers
   WHERE driver_id = p_driver_id;

  IF v_driver_user_id IS NULL OR v_driver_user_id IS DISTINCT FROM v_package.carrier_id THEN
    RAISE EXCEPTION 'Assigned driver does not own this package delivery' USING ERRCODE = '42501';
  END IF;

  SELECT transaction_id
    INTO v_transaction_id
    FROM public.transactions
   WHERE reference_type = 'package'
     AND reference_id = p_package_id
     AND transaction_type = 'driver_earning'::public.transaction_type_v2
     AND direction = 'credit'
   LIMIT 1;

  IF FOUND OR EXISTS (
    SELECT 1
      FROM public.platform_fee_ledger
     WHERE package_id = p_package_id
       AND reference_type = 'package'
  ) THEN
    UPDATE public.packages
       SET package_status = 'delivered',
           status = 'delivered',
           escrow_status = CASE WHEN escrow_status = 'escrowed' THEN 'released' ELSE escrow_status END,
           delivery_verified = true,
           delivered_at = coalesce(delivered_at, now()),
           delivery_verified_at = coalesce(delivery_verified_at, now()),
           updated_at = now()
     WHERE package_id = p_package_id;

    IF NOT coalesce(v_package.delivery_verified, false) THEN
      INSERT INTO public.package_events (
        package_id, event_type, event_status, notes, created_by
      ) VALUES (
        p_package_id, 'delivery_verified', 'delivered',
        'Delivery verified; existing settlement retained.', v_driver_user_id
      );
    END IF;

    RETURN v_transaction_id;
  END IF;

  IF coalesce(v_package.delivery_verified, false)
     AND lower(coalesce(v_package.status, '')) = 'delivered'
     AND v_package.escrow_status IS DISTINCT FROM 'escrowed' THEN
    RETURN NULL;
  END IF;

  IF lower(coalesce(v_package.status, '')) IN ('cancelled', 'disputed')
     OR lower(coalesce(v_package.package_status, '')) IN ('cancelled', 'disputed')
     OR lower(coalesce(v_package.escrow_status, '')) IN ('cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Cannot complete a cancelled, disputed, or refunded package' USING ERRCODE = '23514';
  END IF;
  IF v_package.pickup_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Pickup must be verified before delivery completion' USING ERRCODE = '23514';
  END IF;

  -- Packages without escrow are delivered without a wallet payout. Escrowed
  -- packages release driver earnings and platform fees in this same transaction.
  IF v_package.escrow_status = 'escrowed' THEN
    v_platform_fee := coalesce(v_package.platform_fee, 0);
    v_driver_earning := coalesce(v_package.driver_earning, coalesce(v_package.fee_amount, 0) - v_platform_fee);
    v_gross_amount := coalesce(v_package.fee_amount, v_driver_earning + v_platform_fee);

    IF v_driver_earning < 0 OR v_platform_fee < 0
       OR v_driver_earning IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
       OR v_platform_fee IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
       OR (v_driver_earning = 0 AND v_platform_fee = 0) OR v_gross_amount <= 0
       OR v_gross_amount IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
       THEN
      RAISE EXCEPTION 'Invalid package commission split' USING ERRCODE = '22023';
    END IF;

    IF v_driver_earning > 0 THEN
      SELECT wallet_id
        INTO v_wallet_id
        FROM public.wallets
       WHERE user_id = v_driver_user_id;
      IF v_wallet_id IS NULL THEN
        RAISE EXCEPTION 'Driver wallet not found' USING ERRCODE = 'P0002';
      END IF;

      v_transaction_id := public.wallet_post_transaction(
        v_wallet_id,
        v_driver_earning,
        'driver_earning'::public.transaction_type_v2,
        'wallet_balance'::public.payment_method_v2,
        'credit',
        'package',
        p_package_id,
        jsonb_build_object(
          'package_id', p_package_id,
          'gross_amount', v_gross_amount,
          'driver_earning', v_driver_earning,
          'platform_fee', v_platform_fee
        )
      );
    END IF;

    IF v_platform_fee > 0 THEN
      INSERT INTO public.platform_fee_ledger (
        package_id, amount, commission_pct, reference_type, metadata
      ) VALUES (
        p_package_id,
        v_platform_fee,
        CASE WHEN v_gross_amount > 0 THEN round((v_platform_fee / v_gross_amount) * 100, 2) ELSE NULL END,
        'package',
        jsonb_build_object('package_id', p_package_id, 'gross_amount', v_gross_amount, 'driver_earning', v_driver_earning)
      )
      ON CONFLICT (package_id, reference_type) DO NOTHING;
    END IF;
  END IF;

  UPDATE public.packages
     SET package_status = 'delivered',
         status = 'delivered',
         escrow_status = CASE WHEN escrow_status = 'escrowed' THEN 'released' ELSE escrow_status END,
         delivery_verified = true,
         delivered_at = coalesce(delivered_at, now()),
         delivery_verified_at = coalesce(delivery_verified_at, now()),
         updated_at = now()
   WHERE package_id = p_package_id;

  INSERT INTO public.package_events (
    package_id, event_type, event_status, notes, created_by
  ) VALUES (
    p_package_id, 'delivery_verified', 'delivered',
    CASE WHEN v_transaction_id IS NULL THEN 'Delivery verified without escrow payout.'
         ELSE 'Delivery verified and escrow settlement committed.' END,
    v_driver_user_id
  );

  RETURN v_transaction_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.app_credit_driver_earnings(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_credit_driver_earnings(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.app_confirm_package_delivery(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_confirm_package_delivery(uuid, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
