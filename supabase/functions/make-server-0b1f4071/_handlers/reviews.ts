import {
  json,
  authenticateRequest,
  sanitizePlainText,
  isPlainObject,
  type AdminClient,
} from './shared.ts';
import { isCompletedReviewBooking, matchesExistingReview } from '../_shared/review-policy.ts';

/**
 * `/reviews` — post-ride review submitted by the rider.
 *
 * This is NOT a rename of `POST /ratings`. The two endpoints take different
 * bodies and have different contracts:
 *
 *   /ratings  { bookingId, tripId, driverId, rating, review, tags }
 *             requires a booking that is already `completed`
 *
 *   /reviews  { reviewee_id, role, overall_rating, comment, trip_id }
 *             can arrive before the booking status sync finishes, but only
 *             after the server has persisted the trip as `completed`
 *
 * So /reviews resolves the rider's own booking, verifies the completed trip
 * and actual driver, then maps the client field names onto the `ratings` table.
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Find the booking this review belongs to. The client sends either the trip id
 * or a share code (the first 8 characters of the booking id, upper-cased).
 */
async function resolveBookingForReview (
  admin: AdminClient,
  userId: string,
  tripReference: string,
): Promise<Record<string, unknown> | null> {
  const selection = 'booking_id, passenger_id, trip_id, booking_status, created_at, trips(trip_status)';
  if ( UUID_PATTERN.test( tripReference ) ) {
    const { data, error } = await admin
      .from( 'bookings' )
      .select( selection )
      .eq( 'passenger_id', userId )
      .eq( 'trip_id', tripReference )
      .maybeSingle();
    if ( error ) {throw error;}
    return data && isCompletedReviewBooking( data as Record<string, unknown> )
      ? data as Record<string, unknown>
      : null;
  }

  const { data, error } = await admin
    .from( 'bookings' )
    .select( selection )
    .eq( 'passenger_id', userId )
    .order( 'created_at', { ascending: false } )
    .limit( 25 );

  if ( error ) {throw error;}

  const candidates = ( Array.isArray( data ) ? data : [] )
    .filter( ( booking: Record<string, unknown> ) => isCompletedReviewBooking( booking ) );

  if ( tripReference ) {
    const shareCode = tripReference.slice( 0, 8 ).toUpperCase();
    const byShareCode = candidates.find( ( booking: Record<string, unknown> ) => (
      String( booking.booking_id ?? '' ).slice( 0, 8 ).toUpperCase() === shareCode
    ) );
    if ( byShareCode ) {return byShareCode;}
  }

  return null;
}

/**
 * A review is only legitimate for the driver on a server-completed trip.
 * `trips.driver_id` points at the drivers table, but some read paths hand the
 * client the driver profile id instead, so both identifiers are accepted.
 */
async function resolveReviewableDriverId (
  admin: AdminClient,
  tripId: string,
  revieweeId: string,
): Promise<{ driverId: string; userId: string } | null> {
  const { data: trip, error: tripError } = await admin
    .from( 'trips' )
    .select( 'driver_id, trip_status' )
    .eq( 'trip_id', tripId )
    .maybeSingle();
  if ( tripError ) {throw tripError;}

  const tripRow = trip as Record<string, unknown> | null;
  const driverId = String( tripRow?.driver_id ?? '' );
  if ( tripRow?.trip_status !== 'completed' ) {return null;}
  if ( !driverId ) {return null;}

  const { data: driver, error: driverError } = await admin
    .from( 'drivers' )
    .select( 'user_id' )
    .eq( 'driver_id', driverId )
    .maybeSingle();
  if ( driverError ) {throw driverError;}

  const driverUserId = String( ( driver as Record<string, unknown> | null )?.user_id ?? '' );
  if ( !driverUserId || ( driverId !== revieweeId && driverUserId !== revieweeId ) ) {return null;}
  return { driverId, userId: driverUserId };
}

type ReviewWriteResult =
  | { kind: 'created' | 'replayed'; row: Record<string, unknown> }
  | { kind: 'conflict' }
  | { kind: 'error'; stage: string; code: string };

async function persistImmutableReview (
  admin: AdminClient,
  input: {
    bookingId: string;
    tripId: string;
    riderId: string;
    driverId: string;
    rating: number;
    comment: string | null;
  },
): Promise<ReviewWriteResult> {
  const existingResult = await admin.from( 'ratings' )
    .select( 'id, rating, review, tags, created_at' )
    .eq( 'booking_id', input.bookingId )
    .eq( 'rider_id', input.riderId )
    .maybeSingle();
  if ( existingResult.error ) {
    return { kind: 'error', stage: 'existing-review-lookup', code: existingResult.error.code ?? 'unknown' };
  }
  if ( existingResult.data ) {
    return matchesExistingReview( existingResult.data as Record<string, unknown>, input.rating, input.comment )
      ? { kind: 'replayed', row: existingResult.data as Record<string, unknown> }
      : { kind: 'conflict' };
  }

  const inserted = await admin.from( 'ratings' ).insert( {
    booking_id: input.bookingId,
    trip_id: input.tripId,
    rider_id: input.riderId,
    driver_id: input.driverId,
    rating: input.rating,
    review: input.comment,
    tags: [],
  } ).select( '*' ).single();
  if ( !inserted.error && inserted.data ) {
    return { kind: 'created', row: inserted.data as Record<string, unknown> };
  }
  if ( inserted.error?.code !== '23505' ) {
    return { kind: 'error', stage: 'review-insert', code: inserted.error?.code ?? 'unknown' };
  }

  // Another request won the unique booking/rider insert race. Replay only the
  // exact same payload, otherwise treat the stored review as immutable.
  const raced = await admin.from( 'ratings' )
    .select( 'id, rating, review, tags, created_at' )
    .eq( 'booking_id', input.bookingId )
    .eq( 'rider_id', input.riderId )
    .maybeSingle();
  if ( raced.error ) {
    return { kind: 'error', stage: 'duplicate-review-lookup', code: raced.error.code ?? 'unknown' };
  }
  if ( !raced.data ) {return { kind: 'error', stage: 'duplicate-review-missing-row', code: 'unknown' };}
  return matchesExistingReview( raced.data as Record<string, unknown>, input.rating, input.comment )
    ? { kind: 'replayed', row: raced.data as Record<string, unknown> }
    : { kind: 'conflict' };
}

function reviewPayload (
  row: Record<string, unknown>,
  input: { tripId: string; revieweeId: string; rating: number; comment: string | null },
) {
  return {
    id: String( row.id ?? '' ),
    trip_id: input.tripId,
    reviewee_id: input.revieweeId,
    overall_rating: input.rating,
    comment: input.comment,
    created_at: String( row.created_at ?? '' ),
  };
}

async function notifyReviewee (
  admin: AdminClient,
  context: { tripId: string; driver: { userId: string } },
  rating: number,
) {
  try {
    const { error } = await admin.from( 'notifications' ).insert( {
      user_id: context.driver.userId,
      type: 'rating_received',
      title: 'New Rating',
      message: `You received a ${ rating }-star rating`,
      metadata: { priority: 'medium', tripId: context.tripId, rating },
      read: false,
      is_read: false,
    } );
    if ( error ) {
      console.warn( '[reviews] driver notification insert failed', { code: error.code ?? 'unknown' } );
    }
  } catch ( error ) {
    console.warn( '[reviews] driver notification failed', {
      code: typeof error === 'object' && error && 'code' in error ? String( error.code ) : 'unknown',
    } );
  }
}

type ParsedReviewData = { rating: number; revieweeId: string; tripReference: string; comment: string | null };
type ParsedReviewInput = { ok: true; value: ParsedReviewData } | { ok: false; error: string };

function parseReviewInput ( body: Record<string, unknown> ): ParsedReviewInput {
  const overallRating = Number( body.overall_rating );
  if ( !Number.isFinite( overallRating ) || overallRating < 1 || overallRating > 5 ) {
    return { ok: false, error: 'overall_rating must be between 1 and 5' };
  }
  const revieweeId = String( body.reviewee_id ?? '' ).trim();
  if ( !revieweeId ) {return { ok: false, error: 'reviewee_id is required' };}
  return {
    ok: true,
    value: {
      rating: Math.round( overallRating ),
      revieweeId,
      tripReference: String( body.trip_id ?? '' ).trim(),
      comment: sanitizePlainText( body.comment ?? '', 2000 ) || null,
    },
  };
}

type ReviewContextResult =
  | { kind: 'resolved'; bookingId: string; tripId: string; driver: { driverId: string; userId: string } }
  | { kind: 'not_found' }
  | { kind: 'driver_mismatch' }
  | { kind: 'error'; stage: string; code: string };

async function resolveReviewContext (
  admin: AdminClient,
  riderId: string,
  tripReference: string,
  revieweeId: string,
): Promise<ReviewContextResult> {
  let booking: Record<string, unknown> | null;
  try {
    booking = await resolveBookingForReview( admin, riderId, tripReference );
  } catch ( error ) {
    return {
      kind: 'error',
      stage: 'booking-resolution',
      code: typeof error === 'object' && error && 'code' in error ? String( error.code ) : 'unknown',
    };
  }
  if ( !booking ) {return { kind: 'not_found' };}

  const tripId = String( booking.trip_id ?? '' );
  if ( !UUID_PATTERN.test( tripId ) ) {return { kind: 'not_found' };}

  try {
    const driver = await resolveReviewableDriverId( admin, tripId, revieweeId );
    return driver ? { kind: 'resolved', bookingId: String( booking.booking_id ), tripId, driver }
      : { kind: 'driver_mismatch' };
  } catch ( error ) {
    return {
      kind: 'error',
      stage: 'driver-resolution',
      code: typeof error === 'object' && error && 'code' in error ? String( error.code ) : 'unknown',
    };
  }
}

export async function handleSubmitReview ( request: Request ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const body = await request.json().catch( () => ( {} ) );
  if ( !isPlainObject( body ) ) {return json( { error: 'Invalid request body' }, 400 );}
  const input = parseReviewInput( body );
  if ( !input.ok ) {return json( { error: input.error }, 400 );}
  const review = input.value;
  const { admin, canonicalUser } = auth;
  const context = await resolveReviewContext( admin, canonicalUser.id, review.tripReference, review.revieweeId );
  if ( context.kind === 'error' ) {
    console.error( '[reviews] review eligibility lookup failed', { stage: context.stage, code: context.code } );
    return json( { error: 'Unable to verify this completed trip for review.' }, 500 );
  }
  if ( context.kind === 'not_found' ) {return json( { error: 'No completed trip was found to review' }, 409 );}
  if ( context.kind === 'driver_mismatch' ) {
    return json( { error: 'You can only review a driver you travelled with' }, 403 );
  }

  let write: ReviewWriteResult;
  try {
    write = await persistImmutableReview( admin, {
      bookingId: context.bookingId,
      tripId: context.tripId,
      riderId: canonicalUser.id,
      driverId: context.driver.driverId,
      rating: review.rating,
      comment: review.comment,
    } );
  } catch ( error ) {
    console.error( '[reviews] persistence failed', {
      code: typeof error === 'object' && error && 'code' in error ? String( error.code ) : 'unknown',
    } );
    return json( { error: 'Review could not be submitted. Please try again.' }, 500 );
  }
  if ( write.kind === 'conflict' ) {
    return json( { error: 'A review has already been submitted for this trip and cannot be changed.' }, 409 );
  }
  if ( write.kind === 'error' ) {
    console.error( '[reviews] database operation failed', { stage: write.stage, code: write.code } );
    return json( { error: 'Review could not be submitted. Please try again.' }, 500 );
  }

  // Best-effort: a failed notification must not fail the review.
  if ( write.kind === 'created' ) {
    await notifyReviewee( admin, context, review.rating );
  }

  return json( {
    ok: true,
    replayed: write.kind === 'replayed',
    review: reviewPayload( write.row, {
      tripId: context.tripId,
      revieweeId: review.revieweeId,
      rating: review.rating,
      comment: review.comment,
    } ),
  }, write.kind === 'replayed' ? 200 : 201 );
}
