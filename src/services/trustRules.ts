import type { WaselUser } from '../contexts/LocalAuth';

export type TrustCapability =
  'offer_ride' | 'carry_packages' | 'receive_payouts' | 'priority_support';

export interface TrustGateResult {
  allowed: boolean;
  reason: string | null;
  recommendation: string | null;
}

function verificationRank ( level?: string ): number {
  switch ( level ) {
    case 'level_3':
      return 3;
    case 'level_2':
      return 2;
    case 'level_1':
      return 1;
    default:
      return 0;
  }
}

// Only operator-approved drivers may publish trips. Submission and approval are
// distinct states; the server enforces the same boundary for every write path.
const CLEARED_DRIVER_STATUSES = new Set(['approved', 'online', 'offline', 'busy']);

/**
 * Driver clearance is an operational approval, not a trust-score or
 * verification-level threshold. Only the persisted driver status can grant it.
 * Missing, stale, or unverified status fails closed until the profile API returns
 * the canonical operator-approved driver row.
 */
export function isDriverCleared(
  user: Pick<WaselUser, 'verificationLevel' | 'driverStatus' | 'verified'>,
): boolean {
  const status = typeof user.driverStatus === 'string' ? user.driverStatus.trim().toLowerCase() : '';
  return user.verified === true && CLEARED_DRIVER_STATUSES.has(status);
}

/** True once a license submission is recorded, including rejected submissions that need correction. */
export function hasSubmittedDriverDocuments(
  user: Pick<WaselUser, 'verificationLevel' | 'driverStatus' | 'driverDocumentsSubmitted'>,
): boolean {
  if (typeof user.driverDocumentsSubmitted === 'boolean') {
    return user.driverDocumentsSubmitted;
  }
  const status = typeof user.driverStatus === 'string' ? user.driverStatus.trim().toLowerCase() : '';
  if (status) {
    return (
      CLEARED_DRIVER_STATUSES.has(status) ||
      status === 'pending_approval' ||
      status === 'rejected' ||
      status === 'suspended'
    );
  }
  // Older profile payloads may not include driver_status. Level 2 means a
  // submission is being reviewed; level 3 alone never proves approval.
  return verificationRank(user.verificationLevel) >= 2;
}

function evaluateOfferRide(user: Pick<WaselUser, 'role' | 'phoneVerified' | 'emailVerified' | 'verificationLevel' | 'driverStatus' | 'driverDocumentsSubmitted' | 'verified'>): TrustGateResult {
  if (user.role !== 'driver' && user.role !== 'both') {
    return { allowed: false, reason: 'Turn on Driver mode first.', recommendation: 'Open Driver to start.' };
  }
  if (!user.phoneVerified || !user.emailVerified) {
    return { allowed: false, reason: 'Verify phone and email.', recommendation: 'Finish checks in Trust Center.' };
  }
  if (!hasSubmittedDriverDocuments(user)) {
    return {
      allowed: false,
      reason: 'Submit your driver documents first.',
      recommendation: 'Add your license in Trust Center to start the review.',
    };
  }
  if (!isDriverCleared(user)) {
    return {
      allowed: false,
      reason: 'Driver approval is required before publishing rides.',
      recommendation: 'Wait for the Trust Center to approve your documents.',
    };
  }
  return { allowed: true, reason: null, recommendation: null };
}

function evaluateCarryPackages(user: Pick<WaselUser, 'role' | 'trustScore' | 'verificationLevel' | 'driverStatus' | 'verified'>): TrustGateResult {
  if (user.role !== 'driver' && user.role !== 'both') {
    return { allowed: false, reason: 'Turn on Driver mode first.', recommendation: 'Complete driver setup.' };
  }
  if (!isDriverCleared(user) || user.trustScore < 70) {
    return { allowed: false, reason: 'Packages need full trust approval.', recommendation: 'Reach full driver verification first.' };
  }
  return { allowed: true, reason: null, recommendation: null };
}

function evaluateReceivePayouts(user: Pick<WaselUser, 'emailVerified'>): TrustGateResult {
  if (!user.emailVerified) {
    return { allowed: false, reason: 'Payouts need a verified email.', recommendation: 'Confirm your email address.' };
  }
  return { allowed: true, reason: null, recommendation: null };
}

export function evaluateTrustCapability(
  user:
    | Pick<
      WaselUser,
      | 'role'
      | 'verificationLevel'
      | 'walletStatus'
      | 'trustScore'
      | 'phoneVerified'
      | 'emailVerified'
      | 'driverStatus'
      | 'driverDocumentsSubmitted'
      | 'verified'
    >
    | null
    | undefined,
  capability: TrustCapability,
): TrustGateResult {
  if (!user) {
    return { allowed: false, reason: 'Sign in to continue.', recommendation: 'Open your account first.' };
  }

  const walletBlocked =
    user.walletStatus === 'frozen' ||
    user.walletStatus === 'closed' ||
    user.walletStatus === 'unavailable';

  if (walletBlocked && capability !== 'priority_support') {
    return { allowed: false, reason: 'Wallet needs review.', recommendation: 'Fix wallet status in Wallet or Settings.' };
  }

  if (capability === 'offer_ride') {
    return evaluateOfferRide(user);
  }

  if (capability === 'carry_packages') {
    return evaluateCarryPackages(user);
  }

  if (capability === 'receive_payouts') {
    return evaluateReceivePayouts(user);
  }

  if (user.trustScore < 70) {
    return { allowed: false, reason: 'Priority support needs stronger trust.', recommendation: 'Complete checks and keep a good trip record.' };
  }

  return { allowed: true, reason: null, recommendation: null };
}

export function getTrustReadinessSummary (
  user:
    | Pick<
      WaselUser,
      | 'role'
      | 'verificationLevel'
      | 'walletStatus'
      | 'trustScore'
      | 'phoneVerified'
      | 'emailVerified'
      | 'driverStatus'
      | 'driverDocumentsSubmitted'
      | 'verified'
    >
    | null
    | undefined,
) {
  return {
    canOfferRide: evaluateTrustCapability( user, 'offer_ride' ).allowed,
    canCarryPackages: evaluateTrustCapability( user, 'carry_packages' ).allowed,
    canReceivePayouts: evaluateTrustCapability( user, 'receive_payouts' ).allowed,
    canUsePrioritySupport: evaluateTrustCapability( user, 'priority_support' ).allowed,
  };
}
