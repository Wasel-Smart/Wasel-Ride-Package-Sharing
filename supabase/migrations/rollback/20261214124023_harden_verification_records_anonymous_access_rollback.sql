-- Restore the previous owner-scoped policies. auth.uid() is NULL for anonymous
-- sessions, so the ownership predicates still prevent anonymous access.
BEGIN;
DROP POLICY IF EXISTS verification_records_select_own ON public.verification_records;
CREATE POLICY verification_records_select_own
  ON public.verification_records
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS verification_records_insert_pending_self ON public.verification_records;
CREATE POLICY verification_records_insert_pending_self
  ON public.verification_records
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND document_status = 'pending'
    AND reviewer_admin_id IS NULL
    AND failure_reason IS NULL
  );
NOTIFY pgrst, 'reload schema';
COMMIT;
