-- Behavioural test for automated and manual verification decisions.
-- Run after migrations against a disposable/local project:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/verification_atomic_decision.sql
-- The transaction (including its test trigger) is rolled back at the end.

BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.fail_test_verification_record_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.user_id = TG_ARGV[0]::uuid THEN
    RAISE EXCEPTION 'injected verification record failure' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  v_review_user uuid := 'd1000000-0000-4000-8000-000000000001';
  v_reviewer uuid := 'd1000000-0000-4000-8000-000000000002';
  v_failed_user uuid := 'd1000000-0000-4000-8000-000000000003';
  v_review_run uuid := 'd2000000-0000-4000-8000-000000000001';
  v_new_pending_run uuid := 'd2000000-0000-4000-8000-000000000007';
  v_failed_run uuid := 'd2000000-0000-4000-8000-000000000003';
  v_auto_user uuid := 'd1000000-0000-4000-8000-000000000004';
  v_auto_run uuid := 'd2000000-0000-4000-8000-000000000004';
  v_blocked_user uuid := 'd1000000-0000-4000-8000-000000000005';
  v_blocked_run uuid := 'd2000000-0000-4000-8000-000000000005';
  v_unnoted_user uuid := 'd1000000-0000-4000-8000-000000000006';
  v_unnoted_run uuid := 'd2000000-0000-4000-8000-000000000006';
  v_status text;
  v_level text;
  v_user_level text;
  v_record_status text;
  v_check_status text;
  v_audit_count integer;
  v_failed boolean := false;
  v_conflict boolean := false;
  v_blocked boolean := false;
  v_unnoted boolean := false;
  v_gate_ok boolean;
  v_gate_reason text;
BEGIN
  INSERT INTO public.users (id, full_name, phone_number, email)
  VALUES
    (v_review_user, 'Verification Review Test', '+962790000081', 'verification-review-test@example.invalid'),
    (v_reviewer, 'Verification Reviewer Test', '+962790000082', 'verification-reviewer-test@example.invalid'),
    (v_failed_user, 'Verification Rollback Test', '+962790000083', 'verification-rollback-test@example.invalid'),
    (v_auto_user, 'Verification Automation Test', '+962790000084', 'verification-automation-test@example.invalid'),
    (v_blocked_user, 'Verification Failed Check Test', '+962790000085', 'verification-failed-check@example.invalid'),
    (v_unnoted_user, 'Verification Missing Note Test', '+962790000086', 'verification-missing-note@example.invalid');

  INSERT INTO public.drivers (user_id, license_number)
  VALUES
    (v_review_user, 'REVIEW-TEST-0001'),
    (v_failed_user, 'REVIEW-TEST-0002'),
    (v_blocked_user, 'REVIEW-TEST-0003'),
    (v_unnoted_user, 'REVIEW-TEST-0004');

  INSERT INTO public.verification_runs (run_id, user_id, status)
  VALUES
    (v_review_run, v_review_user, 'needs_review'),
    (v_failed_run, v_failed_user, 'needs_review'),
    (v_auto_run, v_auto_user, 'processing'),
    (v_blocked_run, v_blocked_user, 'needs_review'),
    (v_unnoted_run, v_unnoted_user, 'needs_review');

  INSERT INTO public.verification_checks (run_id, check_type, status)
  SELECT run_data.run_id, check_data.check_type,
         CASE
           WHEN check_data.check_type = 'watchlist' THEN run_data.watchlist_status
           ELSE 'passed'
         END
  FROM (VALUES
    (v_review_run, 'escalated'),
    (v_failed_run, 'escalated'),
    (v_auto_run, 'escalated'),
    (v_blocked_run, 'failed'),
    (v_unnoted_run, 'escalated')
  ) AS run_data(run_id, watchlist_status)
  CROSS JOIN (VALUES
    ('identity_authenticity'), ('liveness'), ('facial_match'),
    ('driving_licence'), ('vehicle_registration'), ('insurance'),
    ('inspection'), ('watchlist')
  ) AS check_data(check_type);

  INSERT INTO public.verification_records (user_id, document_status, verification_level)
  VALUES
    (v_review_user, 'pending', 'level_0'),
    (v_failed_user, 'pending', 'level_0'),
    (v_blocked_user, 'pending', 'level_0'),
    (v_unnoted_user, 'pending', 'level_0');

  INSERT INTO public.verification_documents (run_id, user_id, document_type, storage_path)
  SELECT run_data.run_id, run_data.user_id,
         doc.document_type,
         'test/' || run_data.run_id::text || '/' || doc.document_type
  FROM (VALUES
    (v_review_run, v_review_user),
    (v_failed_run, v_failed_user),
    (v_auto_run, v_auto_user),
    (v_blocked_run, v_blocked_user),
    (v_unnoted_run, v_unnoted_user)
  ) AS run_data(run_id, user_id)
  CROSS JOIN (VALUES
    ('identity'), ('selfie'), ('driving_licence'),
    ('vehicle_registration'), ('insurance'), ('inspection')
  ) AS doc(document_type);

  PERFORM public.app_apply_driver_verification_decision(
    v_review_run, 'needs_review', 'approved', 'admin', v_reviewer,
    'Documents reviewed', NULL, NULL, '[]'::jsonb, '[]'::jsonb
  );

  SELECT status INTO v_status FROM public.verification_runs WHERE run_id = v_review_run;
  SELECT verification_level::text INTO v_level FROM public.drivers WHERE user_id = v_review_user;
  SELECT verification_level::text INTO v_user_level FROM public.users WHERE id = v_review_user;
  SELECT document_status::text INTO v_record_status FROM public.verification_records WHERE user_id = v_review_user;
  SELECT status INTO v_check_status FROM public.verification_checks WHERE run_id = v_review_run;
  SELECT count(*) INTO v_audit_count FROM public.verification_audit_log WHERE run_id = v_review_run;
  IF v_status <> 'approved' OR v_level <> 'level_3' OR v_user_level <> 'level_3'
     OR v_record_status <> 'verified' OR v_check_status <> 'passed' OR v_audit_count <> 2 THEN
    RAISE EXCEPTION 'manual approval did not commit the whole review decision';
  END IF;

  SELECT may_publish, reason
    INTO v_gate_ok, v_gate_reason
    FROM public.driver_verification_gate(v_review_user);
  IF v_gate_ok IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'fully approved verification run failed publishing gate: %', v_gate_reason;
  END IF;

  -- A later pending re-verification must supersede the earlier approval.
  INSERT INTO public.verification_runs (run_id, user_id, status)
  VALUES (v_new_pending_run, v_review_user, 'pending');
  SELECT may_publish, reason
    INTO v_gate_ok, v_gate_reason
    FROM public.driver_verification_gate(v_review_user);
  IF v_gate_ok IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'older approved verification bypassed a newer pending run';
  END IF;

  BEGIN
    PERFORM public.app_apply_driver_verification_decision(
      v_review_run, 'needs_review', 'approved', 'admin', v_reviewer,
      'Repeat review', NULL, NULL, '[]'::jsonb, '[]'::jsonb
    );
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_conflict := true;
  END;
  IF NOT v_conflict THEN
    RAISE EXCEPTION 'terminal review was not rejected as a conflict';
  END IF;

  BEGIN
    PERFORM public.app_apply_driver_verification_decision(
      v_blocked_run, 'needs_review', 'approved', 'admin', v_reviewer,
      'Manual review completed', NULL, NULL, '[]'::jsonb, '[]'::jsonb
    );
  EXCEPTION WHEN SQLSTATE 'P0004' THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'failed mandatory check was incorrectly approved';
  END IF;
  SELECT status INTO v_status FROM public.verification_runs WHERE run_id = v_blocked_run;
  SELECT verification_level::text INTO v_level FROM public.drivers WHERE user_id = v_blocked_user;
  SELECT status INTO v_check_status FROM public.verification_checks WHERE run_id = v_blocked_run;
  IF v_status <> 'needs_review' OR v_level <> 'level_0' OR v_check_status <> 'failed' THEN
    RAISE EXCEPTION 'failed mandatory check changed state despite blocked approval';
  END IF;

  BEGIN
    PERFORM public.app_apply_driver_verification_decision(
      v_unnoted_run, 'needs_review', 'approved', 'admin', v_reviewer,
      '', NULL, NULL, '[]'::jsonb, '[]'::jsonb
    );
  EXCEPTION WHEN SQLSTATE 'P0005' THEN
    v_unnoted := true;
  END;
  IF NOT v_unnoted THEN
    RAISE EXCEPTION 'unresolved checks were approved without a reviewer note';
  END IF;
  SELECT status INTO v_status FROM public.verification_runs WHERE run_id = v_unnoted_run;
  SELECT verification_level::text INTO v_level FROM public.drivers WHERE user_id = v_unnoted_user;
  SELECT status INTO v_check_status FROM public.verification_checks WHERE run_id = v_unnoted_run;
  IF v_status <> 'needs_review' OR v_level <> 'level_0' OR v_check_status <> 'escalated' THEN
    RAISE EXCEPTION 'missing reviewer note changed verification state';
  END IF;

  EXECUTE format(
    'CREATE TRIGGER verification_atomic_test_failure BEFORE UPDATE ON public.verification_records '
    'FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_test_verification_record_update(%L)',
    v_failed_user::text
  );

  BEGIN
    PERFORM public.app_apply_driver_verification_decision(
      v_failed_run, 'needs_review', 'approved', 'admin', v_reviewer,
      'Documents reviewed', NULL, NULL, '[]'::jsonb, '[]'::jsonb
    );
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;

  IF NOT v_failed THEN
    RAISE EXCEPTION 'injected write failure unexpectedly committed';
  END IF;

  SELECT status INTO v_status FROM public.verification_runs WHERE run_id = v_failed_run;
  SELECT verification_level::text INTO v_level FROM public.drivers WHERE user_id = v_failed_user;
  SELECT verification_level::text INTO v_user_level FROM public.users WHERE id = v_failed_user;
  SELECT document_status::text INTO v_record_status FROM public.verification_records WHERE user_id = v_failed_user;
  SELECT status INTO v_check_status FROM public.verification_checks WHERE run_id = v_failed_run;
  SELECT count(*) INTO v_audit_count FROM public.verification_audit_log WHERE run_id = v_failed_run;
  IF v_status <> 'needs_review' OR v_level <> 'level_0' OR v_user_level <> 'level_0'
     OR v_record_status <> 'pending' OR v_check_status <> 'escalated' OR v_audit_count <> 0 THEN
    RAISE EXCEPTION 'failed review partially changed run, driver, or check state';
  END IF;

  PERFORM public.app_apply_driver_verification_decision(
    v_auto_run, 'processing', 'escalated', 'system', NULL, NULL, 12, 'low',
    '[]'::jsonb, '[{"code":"review_signal","label":"Needs review","category":"fraud","weight":12}]'::jsonb
  );
  SELECT status INTO v_status FROM public.verification_runs WHERE run_id = v_auto_run;
  SELECT count(*) INTO v_audit_count FROM public.verification_risk_assessments WHERE run_id = v_auto_run;
  IF v_status <> 'needs_review' OR v_audit_count <> 1
     OR NOT EXISTS (SELECT 1 FROM public.verification_fraud_signals WHERE run_id = v_auto_run AND code = 'review_signal') THEN
    RAISE EXCEPTION 'automated escalation did not persist risk decision and signals atomically';
  END IF;

  IF has_function_privilege('anon', 'public.app_apply_driver_verification_decision(uuid,text,text,text,uuid,text,integer,text,jsonb,jsonb)', 'execute')
     OR has_function_privilege('authenticated', 'public.app_apply_driver_verification_decision(uuid,text,text,text,uuid,text,integer,text,jsonb,jsonb)', 'execute')
     OR NOT has_function_privilege('service_role', 'public.app_apply_driver_verification_decision(uuid,text,text,text,uuid,text,integer,text,jsonb,jsonb)', 'execute') THEN
    RAISE EXCEPTION 'verification mutation RPC grants are not service-role-only';
  END IF;

  IF has_function_privilege('anon', 'public.driver_verification_gate(uuid)', 'execute')
     OR has_function_privilege('authenticated', 'public.driver_verification_gate(uuid)', 'execute')
     OR NOT has_function_privilege('service_role', 'public.driver_verification_gate(uuid)', 'execute')
     OR has_function_privilege('anon', 'public.purge_expired_verification_documents()', 'execute')
     OR has_function_privilege('authenticated', 'public.purge_expired_verification_documents()', 'execute')
     OR NOT has_function_privilege('service_role', 'public.purge_expired_verification_documents()', 'execute') THEN
    RAISE EXCEPTION 'verification SECURITY DEFINER helpers are not service-role-only';
  END IF;

  RAISE NOTICE 'Atomic verification decision test passed.';
END;
$$;

ROLLBACK;
