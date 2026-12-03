-- Separate enum evolution into its own migration. PostgreSQL cannot use a newly
-- added enum label until the transaction adding it has committed.
ALTER TYPE public.booking_status_v2
  ADD VALUE IF NOT EXISTS 'pending_driver' AFTER 'pending_payment';
