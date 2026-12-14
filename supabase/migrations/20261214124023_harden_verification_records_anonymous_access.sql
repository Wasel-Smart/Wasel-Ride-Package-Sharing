BEGIN;

DROP POLICY IF EXISTS verification_records_select_own ON public.verification_records;
CREATE POLICY verification_records_select_own
  ON public.verification_records
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND COALESCE((SELECT (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );

DROP POLICY IF EXISTS verification_records_insert_pending_self ON public.verification_records;
CREATE POLICY verification_records_insert_pending_self
  ON public.verification_records
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND COALESCE((SELECT (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
    AND document_status = 'pending'
    AND reviewer_admin_id IS NULL
    AND failure_reason IS NULL
  );

NOTIFY pgrst, 'reload schema';
COMMIT;