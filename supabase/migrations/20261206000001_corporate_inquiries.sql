-- =============================================================================
-- Migration: Corporate Inquiries table for public inquiry form
-- Date:      2026-12-06
-- Purpose:
--   Store public corporate fleet/inquiry submissions from the CorporatePage
--   so leads are persisted in the database instead of localStorage fallback.
-- =============================================================================

BEGIN;

-- ── 1. Corporate Inquiries table ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.corporate_inquiries (
  inquiry_id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name     text NOT NULL,
  work_email       text NOT NULL,
  passenger_count  text,
  schedule_mode    text,
  locale           text NOT NULL DEFAULT 'en',
  submitted_at     timestamptz NOT NULL DEFAULT timezone('utc', now()),
  status           text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'qualified', 'converted', 'closed')),
  notes            text,
  assigned_to      uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at       timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_corporate_inquiries_status_created
  ON public.corporate_inquiries (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_corporate_inquiries_email
  ON public.corporate_inquiries (work_email);

-- ── 2. RLS Policies ────────────────────────────────────────────────────────────
ALTER TABLE public.corporate_inquiries ENABLE ROW LEVEL SECURITY;

-- Admins can see all inquiries
DROP POLICY IF EXISTS corporate_inquiries_admin_all ON public.corporate_inquiries;
CREATE POLICY corporate_inquiries_admin_all ON public.corporate_inquiries
  FOR ALL TO authenticated
  USING ((SELECT public.is_admin()))
  WITH CHECK ((SELECT public.is_admin()));

-- Service role (edge functions) can insert
DROP POLICY IF EXISTS corporate_inquiries_service_insert ON public.corporate_inquiries;
CREATE POLICY corporate_inquiries_service_insert ON public.corporate_inquiries
  FOR INSERT TO service_role
  WITH CHECK (true);

-- Service role can read/update
DROP POLICY IF EXISTS corporate_inquiries_service_read ON public.corporate_inquiries;
CREATE POLICY corporate_inquiries_service_read ON public.corporate_inquiries
  FOR SELECT TO service_role
  USING (true);

DROP POLICY IF EXISTS corporate_inquiries_service_update ON public.corporate_inquiries;
CREATE POLICY corporate_inquiries_service_update ON public.corporate_inquiries
  FOR UPDATE TO service_role
  USING (true)
  WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON public.corporate_inquiries TO service_role;
GRANT SELECT ON public.corporate_inquiries TO authenticated;

-- ── 3. Updated_at trigger ──────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS set_corporate_inquiries_updated_at ON public.corporate_inquiries;
CREATE TRIGGER set_corporate_inquiries_updated_at
  BEFORE UPDATE ON public.corporate_inquiries
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

COMMIT;