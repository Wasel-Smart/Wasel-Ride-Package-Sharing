-- ============================================================================
-- Legacy security/performance migration compatibility repair.
--
-- The original file targeted an obsolete schema (profiles.is_verified,
-- trips.user_id/booked_seats/origin/destination, reviews.rating, etc.).
-- Those columns are not present in the canonical baseline schema. The old
-- policies, triggers and views could not be applied and must not be replayed.
--
-- Canonical RLS policies and domain triggers are defined by the baseline and
-- later focused migrations. Keep this legacy timestamp migration safe and
-- limited to indexes whose columns exist in the canonical schema.
-- ============================================================================

-- Trips: published trip search and driver's trip history.
CREATE INDEX IF NOT EXISTS idx_trips_driver_status_departure
  ON public.trips (driver_id, status, departure_date);

CREATE INDEX IF NOT EXISTS idx_trips_published_search
  ON public.trips (status, departure_date, available_seats)
  WHERE status = 'published' AND available_seats > 0;

-- Bookings: passenger history and driver trip booking lookup.
CREATE INDEX IF NOT EXISTS idx_bookings_passenger_status_created
  ON public.bookings (passenger_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bookings_trip_status_created
  ON public.bookings (trip_id, status, created_at DESC);

-- Messages: conversation and unread-recipient lookup.
CREATE INDEX IF NOT EXISTS idx_messages_sender_created
  ON public.messages (sender_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_recipient_created
  ON public.messages (recipient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_unread_recipient
  ON public.messages (recipient_id, read_at)
  WHERE read_at IS NULL;

-- Notifications: recent and unread notifications for each user.
CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_unread_user
  ON public.notifications (user_id, read_at)
  WHERE read_at IS NULL;

-- Reviews: user review history.
CREATE INDEX IF NOT EXISTS idx_reviews_reviewee_created
  ON public.reviews (reviewee_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reviews_reviewer_created
  ON public.reviews (reviewer_id, created_at DESC);

ANALYZE public.trips;
ANALYZE public.bookings;
ANALYZE public.profiles;
ANALYZE public.messages;
ANALYZE public.notifications;
ANALYZE public.reviews;
