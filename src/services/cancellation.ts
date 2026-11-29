import { API_ENDPOINTS, apiGet, apiPost } from '@/utils/api';

export interface CancelBookingRequest {
  bookingId: string;
  reason: string;
  refundRequested?: boolean;
}

export interface CancelTripRequest {
  tripId: string;
  reason: string;
}

class CancellationService {
  async cancelBooking({ bookingId, reason, refundRequested = true }: CancelBookingRequest): Promise<{ refundRequired: boolean }> {
    const response = await apiPost<{ ok: boolean; refundRequired?: boolean }>(
      API_ENDPOINTS.CANCELLATIONS_BOOKING,
      { bookingId, reason, refundRequested },
    );
    return { refundRequired: Boolean(response.refundRequired) };
  }

  async cancelTrip({ tripId, reason }: CancelTripRequest): Promise<{ refundRequired: boolean }> {
    const response = await apiPost<{ ok: boolean; refundRequired?: boolean }>(
      API_ENDPOINTS.CANCELLATIONS_TRIP,
      { tripId, reason },
    );
    return { refundRequired: Boolean(response.refundRequired) };
  }

  async canCancelBooking(bookingId: string): Promise<{ canCancel: boolean; reason?: string }> {
    return apiGet<{ canCancel: boolean; reason?: string }>(
      API_ENDPOINTS.CANCELLATIONS_ELIGIBILITY(encodeURIComponent(bookingId)),
    );
  }
}

export const cancellationService = new CancellationService();

// ── Cancellation policy fee calculator ───────────────────────────────────────

export interface CancellationFeeResult {
  feeJOD: number;
  refundJOD: number;
  policyLabel: string;
  canCancelFree: boolean;
}

/**
 * Returns the cancellation fee given total fare and minutes until departure.
 *
 * Policy:
 *  > 60 min  : free cancellation, full refund
 *  30-60 min : 10% fee
 *  10-30 min : 25% fee
 *  < 10 min  : 50% fee (no-show tier)
 *  Departed  : no refund
 */
export function computeCancellationFee(
  fareFils: number,
  minutesUntilDeparture: number,
): CancellationFeeResult {
  const fare = fareFils / 1000; // convert fils to JOD
  if (minutesUntilDeparture > 60) {
    return { feeJOD: 0, refundJOD: fare, policyLabel: 'Free cancellation', canCancelFree: true };
  }
  if (minutesUntilDeparture > 30) {
    const fee = Math.round(fare * 0.10 * 100) / 100;
    return { feeJOD: fee, refundJOD: Math.round((fare - fee) * 100) / 100, policyLabel: '10% fee applies (< 60 min to departure)', canCancelFree: false };
  }
  if (minutesUntilDeparture > 10) {
    const fee = Math.round(fare * 0.25 * 100) / 100;
    return { feeJOD: fee, refundJOD: Math.round((fare - fee) * 100) / 100, policyLabel: '25% fee applies (< 30 min to departure)', canCancelFree: false };
  }
  if (minutesUntilDeparture > 0) {
    const fee = Math.round(fare * 0.50 * 100) / 100;
    return { feeJOD: fee, refundJOD: Math.round((fare - fee) * 100) / 100, policyLabel: '50% fee applies (< 10 min to departure)', canCancelFree: false };
  }
  return { feeJOD: fare, refundJOD: 0, policyLabel: 'No refund — trip already departed', canCancelFree: false };
}