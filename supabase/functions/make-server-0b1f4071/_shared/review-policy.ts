const REVIEWABLE_BOOKING_STATUSES = new Set( [ 'confirmed', 'checked_in', 'completed' ] );

export function isCompletedReviewBooking( booking: Record<string, unknown> ): boolean {
  const bookingStatus = String( booking.booking_status ?? booking.status ?? '' );
  if ( !REVIEWABLE_BOOKING_STATUSES.has( bookingStatus ) ) {return false;}
  const tripValue = booking.trips;
  const trip = Array.isArray( tripValue ) ? tripValue[ 0 ] : tripValue;
  return Boolean( trip && typeof trip === 'object' && ( trip as Record<string, unknown> ).trip_status === 'completed' );
}

export function matchesExistingReview(
  existing: Record<string, unknown>,
  rating: number,
  comment: string | null,
): boolean {
  const tags = Array.isArray( existing.tags ) ? existing.tags : [];
  return Number( existing.rating ) === rating &&
    ( String( existing.review ?? '' ).trim() || null ) === comment &&
    tags.length === 0;
}
