import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { isCompletedReviewBooking, matchesExistingReview } from '../make-server-0b1f4071/_shared/review-policy.ts';

Deno.test('review policy — allows a confirmed booking only after server trip completion', () => {
  assertEquals(isCompletedReviewBooking({
    booking_status: 'confirmed',
    trips: { trip_status: 'completed' },
  }), true);
  assertEquals(isCompletedReviewBooking({
    booking_status: 'confirmed',
    trips: { trip_status: 'in_progress' },
  }), false);
});

Deno.test('review policy — rejects cancelled and missing-trip bookings', () => {
  assertEquals(isCompletedReviewBooking({
    booking_status: 'cancelled',
    trips: { trip_status: 'completed' },
  }), false);
  assertEquals(isCompletedReviewBooking({ booking_status: 'completed', trips: null }), false);
});

Deno.test('review policy — accepts PostgREST array relations for completed trips', () => {
  assertEquals(isCompletedReviewBooking({
    booking_status: 'checked_in',
    trips: [{ trip_status: 'completed' }],
  }), true);
});

Deno.test('review policy — exact retry is idempotent but changed ratings cannot overwrite', () => {
  const existing = { rating: 5, review: 'Great trip', tags: [], created_at: '2026-12-14T10:00:00Z' };
  assertEquals(matchesExistingReview(existing, 5, 'Great trip'), true);
  assertEquals(matchesExistingReview(existing, 4, 'Great trip'), false);
  assertEquals(matchesExistingReview(existing, 5, 'Different comment'), false);
  assertEquals(matchesExistingReview({ ...existing, tags: ['safe_driving'] }, 5, 'Great trip'), false);
});
