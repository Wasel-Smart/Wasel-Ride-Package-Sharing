-- Keep automated and human verification decisions in one database transaction.
-- The Edge Function authenticates the staff session and checks identity:review;
-- only its service-role client may execute this internal mutation RPC.
BEGIN;

CREATE OR REPLACE FUNCTION public.app_apply_driver_verification_decision(
  p_run_id uuid,
  p_expected_status text,
  p_decision text,
  p_actor_type text,
  p_actor_id uuid,
  p_note text,
  p_risk_score integer,
  p_risk_band text,
  p_failure_reasons jsonb,
  p_risk_signals jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_run public.verification_runs%ROWTYPE;
  v_now timestamptz := timezone('utc', now());
  v_reason text;
  v_rows integer;
  v_target_status text;
  v_document_count integer;
  v_failed_checks integer;
  v_mandatory_check_count integer;
  v_unresolved_checks integer;
  v_unresolved_documents integer;
BEGIN
  IF p_run_id IS NULL
     OR p_expected_status IS NULL
     OR p_decision IS NULL
     OR p_actor_type IS NULL
     OR p_failure_reasons IS NULL
     OR p_risk_signals IS NULL
     OR p_expected_status NOT IN ('processing', 'needs_review')
     OR p_decision NOT IN ('approved', 'rejected', 'escalated')
     OR p_actor_type NOT IN ('system', 'admin')
     OR (p_actor_type = 'admin' AND p_actor_id IS NULL)
     OR jsonb_typeof(p_failure_reasons) <> 'array'
     OR jsonb_typeof(p_risk_signals) <> 'array'
     OR (p_risk_score IS NOT NULL AND p_risk_score NOT BETWEEN 0 AND 100)
     OR (p_risk_band IS NOT NULL AND p_risk_band NOT IN ('low', 'medium', 'high'))
     OR (p_actor_type = 'system' AND (p_risk_score IS NULL OR p_risk_band IS NULL))
     OR (p_actor_type = 'admin' AND (p_risk_score IS NOT NULL OR p_risk_band IS NOT NULL OR p_risk_signals <> '[]'::jsonb))
  THEN
    RAISE EXCEPTION 'Invalid verification decision.' USING ERRCODE = '22023';
  END IF;

  -- A human reviewer may only resolve an escalated run. Automated work may
  -- only resolve a run still owned by the processing pipeline.
  IF (p_actor_type = 'admin' AND (p_expected_status <> 'needs_review' OR p_decision = 'escalated'))
     OR (p_actor_type = 'system' AND p_expected_status <> 'processing')
  THEN
    RAISE EXCEPTION 'Invalid verification decision state.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_run
  FROM public.verification_runs
  WHERE run_id = p_run_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification run not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_run.status <> p_expected_status THEN
    RAISE EXCEPTION 'Verification run is no longer reviewable.' USING ERRCODE = 'P0001';
  END IF;

  IF p_decision = 'approved' THEN
    -- Every required document must exist. Failed/expired mandatory checks are
    -- hard stops and cannot be overridden by a reviewer.
    SELECT count(DISTINCT document_type)
      INTO v_document_count
      FROM public.verification_documents
     WHERE run_id = p_run_id
       AND document_type IN (
         'identity', 'selfie', 'driving_licence',
         'vehicle_registration', 'insurance', 'inspection'
       )
       AND status NOT IN ('rejected', 'unavailable');

    IF v_document_count <> 6 THEN
      RAISE EXCEPTION 'All six required verification documents must be present and reviewable.'
        USING ERRCODE = 'P0004';
    END IF;

    SELECT count(DISTINCT check_type)
      INTO v_mandatory_check_count
      FROM public.verification_checks
     WHERE run_id = p_run_id
       AND mandatory = true
       AND check_type IN (
         'identity_authenticity', 'liveness', 'facial_match', 'driving_licence',
         'vehicle_registration', 'insurance', 'inspection', 'watchlist'
       )
       AND status NOT IN ('failed', 'expired');

    IF v_mandatory_check_count <> 8 THEN
      RAISE EXCEPTION 'All eight mandatory verification checks must exist and none may be failed or expired.'
        USING ERRCODE = 'P0004';
    END IF;

    SELECT count(*)
      INTO v_failed_checks
      FROM public.verification_checks
     WHERE run_id = p_run_id
       AND mandatory = true
       AND status IN ('failed', 'expired');

    IF v_failed_checks > 0 THEN
      RAISE EXCEPTION 'A failed or expired mandatory verification check cannot be approved.'
        USING ERRCODE = 'P0004';
    END IF;

    SELECT count(*)
      INTO v_unresolved_checks
      FROM public.verification_checks
     WHERE run_id = p_run_id
       AND mandatory = true
       AND status IN ('pending', 'processing', 'escalated', 'unavailable');

    SELECT count(*)
      INTO v_unresolved_documents
      FROM public.verification_documents
     WHERE run_id = p_run_id
       AND status IN ('pending', 'processing');

    IF v_unresolved_checks + v_unresolved_documents > 0
       AND (p_actor_type <> 'admin' OR length(btrim(coalesce(p_note, ''))) < 10)
    THEN
      RAISE EXCEPTION 'A reviewer note of at least 10 characters is required to resolve outstanding verification items.'
        USING ERRCODE = 'P0005';
    END IF;

    -- A human reviewer may resolve non-failed items only after reviewing the
    -- evidence and recording a meaningful audit note.
    UPDATE public.verification_checks
       SET status = 'passed', updated_at = v_now
     WHERE run_id = p_run_id
       AND mandatory = true
       AND status IN ('pending', 'processing', 'escalated', 'unavailable');

    UPDATE public.verification_documents
       SET status = 'verified', updated_at = v_now
     WHERE run_id = p_run_id
       AND status IN ('pending', 'processing');
  END IF;

  IF p_actor_type = 'system' THEN
    INSERT INTO public.verification_risk_assessments (run_id, score, band, signals)
    VALUES (p_run_id, p_risk_score, p_risk_band, p_risk_signals);

    IF jsonb_array_length(p_risk_signals) > 0 THEN
      INSERT INTO public.verification_fraud_signals (run_id, code, label, category, weight)
      SELECT p_run_id, signal.code, signal.label, signal.category, signal.weight
      FROM jsonb_to_recordset(p_risk_signals) AS signal(code text, label text, category text, weight integer);
    END IF;
  END IF;

  IF p_decision IN ('approved', 'rejected') THEN
    UPDATE public.drivers
    SET driver_status = CASE WHEN p_decision = 'approved' THEN 'approved'::public.driver_status_v2
                             ELSE 'rejected'::public.driver_status_v2 END,
        background_check_status = CASE WHEN p_decision = 'approved' THEN 'verified'::public.verification_status_v2
                                       ELSE 'rejected'::public.verification_status_v2 END,
        verification_level = CASE WHEN p_decision = 'approved' THEN 'level_3'::public.verification_level_v2
                                  ELSE verification_level END,
        updated_at = v_now
    WHERE user_id = v_run.user_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION 'Expected one driver row for verification run.' USING ERRCODE = 'P0003';
    END IF;

    IF p_decision = 'approved' THEN
      UPDATE public.users
      SET verification_level = 'level_3'::public.verification_level_v2,
          updated_at = v_now
      WHERE id = v_run.user_id;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN
        RAISE EXCEPTION 'Verification owner row is missing.' USING ERRCODE = 'P0003';
      END IF;

      UPDATE public.verification_records
      SET document_status = 'verified'::public.verification_status_v2,
          verification_level = 'level_3'::public.verification_level_v2,
          reviewer_admin_id = CASE WHEN p_actor_type = 'admin' THEN p_actor_id ELSE reviewer_admin_id END,
          failure_reason = NULL,
          updated_at = v_now
      WHERE user_id = v_run.user_id AND document_status = 'pending';
    ELSE
      v_reason := COALESCE(
        NULLIF(BTRIM(p_note), ''),
        NULLIF(BTRIM((SELECT string_agg(value, ' ') FROM jsonb_array_elements_text(p_failure_reasons))), ''),
        'Verification rejected.'
      );
      UPDATE public.verification_records
      SET document_status = 'rejected'::public.verification_status_v2,
          reviewer_admin_id = CASE WHEN p_actor_type = 'admin' THEN p_actor_id ELSE reviewer_admin_id END,
          failure_reason = v_reason,
          updated_at = v_now
      WHERE user_id = v_run.user_id AND document_status = 'pending';
    END IF;
  END IF;

  v_target_status := CASE WHEN p_decision = 'escalated' THEN 'needs_review' ELSE p_decision END;
  UPDATE public.verification_runs
  SET status = v_target_status,
      decision = p_decision,
      risk_score = COALESCE(p_risk_score, risk_score),
      risk_band = COALESCE(p_risk_band, risk_band),
      failure_reasons = p_failure_reasons,
      decided_at = CASE WHEN p_decision = 'escalated' THEN NULL ELSE v_now END,
      updated_at = v_now
  WHERE run_id = p_run_id;

  IF p_decision IN ('approved', 'rejected') THEN
    INSERT INTO public.verification_audit_log (run_id, actor_type, actor_id, action, metadata)
    VALUES (
      p_run_id, 'system', NULL,
      CASE WHEN p_decision = 'approved' THEN 'driver_activated' ELSE 'driver_rejected' END,
      jsonb_build_object('userId', v_run.user_id, 'reasons', p_failure_reasons)
    );
  ELSIF p_actor_type = 'system' THEN
    INSERT INTO public.verification_audit_log (run_id, actor_type, actor_id, action, metadata)
    VALUES (p_run_id, 'system', NULL, 'verification_escalated', jsonb_build_object('reasons', p_failure_reasons));
  END IF;

  IF p_actor_type = 'admin' THEN
    INSERT INTO public.verification_audit_log (run_id, actor_type, actor_id, action, metadata)
    VALUES (
      p_run_id, 'admin', p_actor_id, 'verification_' || p_decision,
      jsonb_build_object('note', COALESCE(p_note, ''))
    );
  END IF;

  RETURN jsonb_build_object('runId', p_run_id, 'status', v_target_status);
END;
$$;

REVOKE ALL ON FUNCTION public.app_apply_driver_verification_decision(
  uuid, text, text, text, uuid, text, integer, text, jsonb, jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_apply_driver_verification_decision(
  uuid, text, text, text, uuid, text, integer, text, jsonb, jsonb
) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
