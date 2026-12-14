import { describe, it, expect } from 'vitest';
import { evaluateTrustCapability, getTrustReadinessSummary } from '../trustRules';
import type { WaselUser } from '../../contexts/LocalAuth';

type TrustUser = Pick<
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
>;

const clearedDriver: TrustUser = {
  role: 'driver',
  verificationLevel: 'level_3',
  walletStatus: 'active',
  trustScore: 80,
  phoneVerified: true,
  emailVerified: true,
  driverStatus: 'approved',
  driverDocumentsSubmitted: true,
  verified: true,
};

const rider: TrustUser = {
  role: 'rider',
  verificationLevel: 'level_1',
  walletStatus: 'active',
  trustScore: 60,
  phoneVerified: true,
  emailVerified: true,
  driverStatus: undefined,
  driverDocumentsSubmitted: false,
  verified: false,
};

describe('evaluateTrustCapability — null user', () => {
  it('blocks all capabilities when user is null', () => {
    expect(evaluateTrustCapability(null, 'offer_ride').allowed).toBe(false);
    expect(evaluateTrustCapability(undefined, 'carry_packages').allowed).toBe(false);
  });
});

describe('evaluateTrustCapability — wallet blocked', () => {
  it.each(['frozen', 'closed', 'unavailable'] as const)('blocks non-support capabilities when wallet is %s', (status) => {
    const user: TrustUser = { ...clearedDriver, walletStatus: status };
    expect(evaluateTrustCapability(user, 'offer_ride').allowed).toBe(false);
    expect(evaluateTrustCapability(user, 'carry_packages').allowed).toBe(false);
    expect(evaluateTrustCapability(user, 'receive_payouts').allowed).toBe(false);
  });

  it('does not block priority_support when wallet is frozen', () => {
    const user: TrustUser = { ...clearedDriver, walletStatus: 'frozen' };
    expect(evaluateTrustCapability(user, 'priority_support').allowed).toBe(true);
  });

  it('does not block when wallet is limited', () => {
    const user: TrustUser = { ...clearedDriver, walletStatus: 'limited' };
    expect(evaluateTrustCapability(user, 'offer_ride').allowed).toBe(true);
  });
});

describe('evaluateTrustCapability — offer_ride', () => {
  it('allows a fully cleared driver', () => {
    expect(evaluateTrustCapability(clearedDriver, 'offer_ride').allowed).toBe(true);
  });

  it('blocks a rider (no driver mode)', () => {
    expect(evaluateTrustCapability(rider, 'offer_ride').allowed).toBe(false);
  });

  it('blocks when phone is not verified', () => {
    const user: TrustUser = { ...clearedDriver, phoneVerified: false };
    expect(evaluateTrustCapability(user, 'offer_ride').allowed).toBe(false);
  });

  it('blocks when email is not verified', () => {
    const user: TrustUser = { ...clearedDriver, emailVerified: false };
    expect(evaluateTrustCapability(user, 'offer_ride').allowed).toBe(false);
  });

  it('blocks when documents not submitted', () => {
    const user: TrustUser = { ...clearedDriver, driverDocumentsSubmitted: false, driverStatus: undefined, verified: false };
    expect(evaluateTrustCapability(user, 'offer_ride').allowed).toBe(false);
  });

  it('blocks when driver is pending approval (not yet cleared)', () => {
    const user: TrustUser = { ...clearedDriver, driverStatus: 'pending_approval', verified: false };
    expect(evaluateTrustCapability(user, 'offer_ride').allowed).toBe(false);
  });

  it('allows the both role', () => {
    const user: TrustUser = { ...clearedDriver, role: 'both' };
    expect(evaluateTrustCapability(user, 'offer_ride').allowed).toBe(true);
  });
});

describe('evaluateTrustCapability — carry_packages', () => {
  it('allows a cleared driver with trustScore >= 70', () => {
    expect(evaluateTrustCapability(clearedDriver, 'carry_packages').allowed).toBe(true);
  });

  it('blocks when trustScore < 70', () => {
    const user: TrustUser = { ...clearedDriver, trustScore: 69 };
    expect(evaluateTrustCapability(user, 'carry_packages').allowed).toBe(false);
  });

  it('blocks a rider', () => {
    expect(evaluateTrustCapability(rider, 'carry_packages').allowed).toBe(false);
  });
});

describe('evaluateTrustCapability — receive_payouts', () => {
  it('allows when email is verified', () => {
    expect(evaluateTrustCapability(rider, 'receive_payouts').allowed).toBe(true);
  });

  it('blocks when email is not verified', () => {
    const user: TrustUser = { ...rider, emailVerified: false };
    expect(evaluateTrustCapability(user, 'receive_payouts').allowed).toBe(false);
  });
});

describe('evaluateTrustCapability — priority_support', () => {
  it('allows when trustScore >= 70', () => {
    expect(evaluateTrustCapability(clearedDriver, 'priority_support').allowed).toBe(true);
  });

  it('blocks when trustScore < 70', () => {
    const user: TrustUser = { ...clearedDriver, trustScore: 69 };
    expect(evaluateTrustCapability(user, 'priority_support').allowed).toBe(false);
  });
});

describe('getTrustReadinessSummary', () => {
  it('returns all true for a fully cleared driver', () => {
    const summary = getTrustReadinessSummary(clearedDriver);
    expect(summary.canOfferRide).toBe(true);
    expect(summary.canCarryPackages).toBe(true);
    expect(summary.canReceivePayouts).toBe(true);
    expect(summary.canUsePrioritySupport).toBe(true);
  });

  it('returns all false for null', () => {
    const summary = getTrustReadinessSummary(null);
    expect(summary.canOfferRide).toBe(false);
    expect(summary.canCarryPackages).toBe(false);
    expect(summary.canReceivePayouts).toBe(false);
    expect(summary.canUsePrioritySupport).toBe(false);
  });

  it('rider with verified email can only receive payouts and priority support', () => {
    const summary = getTrustReadinessSummary(rider);
    expect(summary.canOfferRide).toBe(false);
    expect(summary.canCarryPackages).toBe(false);
    expect(summary.canReceivePayouts).toBe(true);
    // trustScore 60 < 70
    expect(summary.canUsePrioritySupport).toBe(false);
  });
});
