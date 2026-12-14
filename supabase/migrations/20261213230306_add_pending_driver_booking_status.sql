-- The web booking flow creates requests awaiting driver review. Keep this as
-- its own migration because the new enum label cannot be used until commit.
ALTER TYPE public.booking_status_v2 ADD VALUE IF NOT EXISTS 'pending_driver';
