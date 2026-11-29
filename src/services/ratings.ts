import { API_ENDPOINTS, apiGet, apiPost } from '../utils/api';

export interface RatingSubmission {
  bookingId: string;
  tripId: string;
  driverId: string;
  rating: number;
  review?: string;
  tags?: string[];
}

export interface TripReviewSubmission {
  reviewee_id: string;
  role: 'driver';
  overall_rating: number;
  comment: string;
  trip_id: string;
}

export interface DriverRating {
  averageRating: number;
  totalRatings: number;
  recentReviews: Array<{
    rating: number;
    review: string;
    tags: string[];
    createdAt: string;
  }>;
}

class RatingsService {
  async submitTripReview(submission: TripReviewSubmission): Promise<void> {
    if (!Number.isFinite(submission.overall_rating) || submission.overall_rating < 1 || submission.overall_rating > 5) {
      throw new Error('Rating must be between 1 and 5');
    }
    if (!submission.reviewee_id.trim() || !submission.trip_id.trim()) {
      throw new Error('A driver and trip are required to submit a review');
    }
    await apiPost(API_ENDPOINTS.REVIEWS, submission);
  }

  async submitRating(submission: RatingSubmission): Promise<void> {
    if (!Number.isFinite(submission.rating) || submission.rating < 1 || submission.rating > 5) {
      throw new Error('Rating must be between 1 and 5');
    }
    await apiPost(API_ENDPOINTS.RATINGS, {
      bookingId: submission.bookingId,
      // The API resolves trip and driver from the persisted booking; client values
      // are deliberately omitted from the write contract.
      rating: submission.rating,
      review: submission.review,
      tags: submission.tags ?? [],
    });
  }

  async getDriverRating(driverId: string): Promise<DriverRating> {
    return apiGet<DriverRating>(API_ENDPOINTS.RATINGS_DRIVER(encodeURIComponent(driverId)));
  }

  async canRateBooking(bookingId: string): Promise<{ canRate: boolean; reason?: string }> {
    return apiGet<{ canRate: boolean; reason?: string }>(
      API_ENDPOINTS.RATINGS_ELIGIBILITY(encodeURIComponent(bookingId)),
    );
  }
}

export const ratingsService = new RatingsService();

// ── Passenger-side rating (driver rates the passenger) ────────────────────

export interface PassengerRatingSubmission {
  bookingId: string;
  passengerId: string;
  rating: number;
  comment?: string;
  tags?: string[];
}

export interface PassengerRating {
  averageRating: number;
  totalRatings: number;
}

class PassengerRatingsService {
  async submitPassengerRating(submission: PassengerRatingSubmission): Promise<void> {
    if (!Number.isFinite(submission.rating) || submission.rating < 1 || submission.rating > 5) {
      throw new Error('Rating must be between 1 and 5');
    }
    if (!submission.passengerId.trim() || !submission.bookingId.trim()) {
      throw new Error('A passenger and booking are required to submit a review');
    }
    await apiPost(API_ENDPOINTS.REVIEWS, {
      reviewee_id: submission.passengerId,
      role: 'passenger',
      overall_rating: submission.rating,
      comment: submission.comment ?? '',
      trip_id: submission.bookingId,
      tags: submission.tags ?? [],
    });
  }

  async getPassengerRating(passengerId: string): Promise<PassengerRating> {
    return apiGet<PassengerRating>(
      `/v1/ratings/passenger/${encodeURIComponent(passengerId)}`,
    );
  }

  /** Recomputes the driver's cached average rating server-side. */
  async refreshDriverAggregation(driverId: string): Promise<void> {
    await apiPost(`/v1/ratings/driver/${encodeURIComponent(driverId)}/recompute`, {});
  }
}

export const passengerRatingsService = new PassengerRatingsService();

// ── Rating reminders ─────────────────────────────────────────────────────────

const PENDING_RATINGS_KEY = 'wasel-pending-ratings';

export interface PendingRating {
  bookingId: string;
  tripId: string;
  driverName: string;
  completedAt: string;
}

export function queuePendingRating(item: PendingRating): void {
  if (typeof window === 'undefined') { return; }
  try {
    const raw = window.localStorage.getItem(PENDING_RATINGS_KEY);
    const existing: PendingRating[] = raw ? JSON.parse(raw) : [];
    const deduped = [item, ...existing.filter(r => r.bookingId !== item.bookingId)].slice(0, 10);
    window.localStorage.setItem(PENDING_RATINGS_KEY, JSON.stringify(deduped));
  } catch { /* ignore */ }
}

export function getPendingRatings(): PendingRating[] {
  if (typeof window === 'undefined') { return []; }
  try {
    const raw = window.localStorage.getItem(PENDING_RATINGS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

export function dismissPendingRating(bookingId: string): void {
  if (typeof window === 'undefined') { return; }
  try {
    const raw = window.localStorage.getItem(PENDING_RATINGS_KEY);
    const existing: PendingRating[] = raw ? JSON.parse(raw) : [];
    window.localStorage.setItem(PENDING_RATINGS_KEY, JSON.stringify(existing.filter(r => r.bookingId !== bookingId)));
  } catch { /* ignore */ }
}
