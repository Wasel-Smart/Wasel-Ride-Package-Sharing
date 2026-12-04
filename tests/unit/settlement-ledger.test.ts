import { describe, it, expect } from 'vitest';
import { SettlementLedger } from '@/domain/payments/settlement';

describe('SettlementLedger — package COD', () => {
  const baseParams = {
    packageId: 'pkg-1',
    courierId: 'courier-1',
    merchantId: 'merchant-1',
    totalCodCollectedJod: 50,
    deliveryFeeJod: 5,
  };

  it('produces 3 postings', () => {
    const postings = SettlementLedger.recordPackageDeliveryCod(baseParams);
    expect(postings).toHaveLength(3);
  });

  it('cash posting debits COURIER_CASH_HOLDING, credits PLATFORM_ESCROW', () => {
    const postings = SettlementLedger.recordPackageDeliveryCod(baseParams);
    const cash = postings.find(p => p.id.includes('CASH'));
    expect(cash?.debitAccount).toBe('COURIER_CASH_HOLDING');
    expect(cash?.creditAccount).toBe('PLATFORM_ESCROW');
    expect(cash?.amountJod).toBe(50);
  });

  it('fee posting debits PLATFORM_ESCROW, credits PLATFORM_COMMISSION', () => {
    const postings = SettlementLedger.recordPackageDeliveryCod(baseParams);
    const fee = postings.find(p => p.id.includes('FEE'));
    expect(fee?.debitAccount).toBe('PLATFORM_ESCROW');
    expect(fee?.creditAccount).toBe('PLATFORM_COMMISSION');
    expect(fee?.amountJod).toBe(5);
  });

  it('merchant posting is net of delivery fee', () => {
    const postings = SettlementLedger.recordPackageDeliveryCod(baseParams);
    const merchant = postings.find(p => p.id.includes('MERCHANT'));
    expect(merchant?.amountJod).toBe(45);
  });

  it('zero-sum invariant holds', () => {
    const postings = SettlementLedger.recordPackageDeliveryCod(baseParams);
    expect(SettlementLedger.verifyZeroSum(postings)).toBe(true);
  });

  it('escrow is fully settled', () => {
    const postings = SettlementLedger.recordPackageDeliveryCod(baseParams);
    expect(SettlementLedger.verifyEscrowSettled(postings)).toBe(true);
  });

  it('throws when fee exceeds COD total', () => {
    expect(() =>
      SettlementLedger.recordPackageDeliveryCod({ ...baseParams, deliveryFeeJod: 60 })
    ).toThrow(RangeError);
  });

  it('throws for negative amount', () => {
    expect(() =>
      SettlementLedger.recordPackageDeliveryCod({ ...baseParams, totalCodCollectedJod: -1 })
    ).toThrow(RangeError);
  });
});

describe('SettlementLedger — cash ride', () => {
  const baseParams = {
    tripId: 'trip-1',
    driverId: 'driver-1',
    riderId: 'rider-1',
    totalFareJod: 20,
    platformCommissionJod: 4,
  };

  it('produces 1 posting', () => {
    const postings = SettlementLedger.recordCashRideCompletion(baseParams);
    expect(postings).toHaveLength(1);
  });

  it('commission posting debits COURIER_CASH_HOLDING', () => {
    const postings = SettlementLedger.recordCashRideCompletion(baseParams);
    expect(postings[0].debitAccount).toBe('COURIER_CASH_HOLDING');
    expect(postings[0].creditAccount).toBe('PLATFORM_COMMISSION');
    expect(postings[0].amountJod).toBe(4);
  });

  it('throws when commission exceeds fare', () => {
    expect(() =>
      SettlementLedger.recordCashRideCompletion({ ...baseParams, platformCommissionJod: 25 })
    ).toThrow(RangeError);
  });
});

describe('SettlementLedger — verifyZeroSum', () => {
  it('returns true for empty postings', () => {
    expect(SettlementLedger.verifyZeroSum([])).toBe(true);
  });

  it('returns false for unbalanced postings', () => {
    // Build a genuinely unbalanced set: one posting that debits without a matching credit.
    const unbalanced = [
      {
        id: 'TX-1',
        orderOrTripId: 'order-1',
        entityType: 'package' as const,
        debitAccount: 'COURIER_CASH_HOLDING' as const,
        creditAccount: 'PLATFORM_ESCROW' as const,
        amountJod: 100,
        description: 'full debit',
        timestamp: new Date().toISOString(),
      },
      {
        id: 'TX-2',
        orderOrTripId: 'order-1',
        entityType: 'package' as const,
        debitAccount: 'PLATFORM_ESCROW' as const,
        creditAccount: 'PLATFORM_COMMISSION' as const,
        // Credit 40 back but debit was 100 — leaves 60 unaccounted in PLATFORM_ESCROW
        amountJod: 40,
        description: 'partial credit back',
        timestamp: new Date().toISOString(),
      },
    ];
    expect(SettlementLedger.verifyZeroSum(unbalanced)).toBe(false);
  });
});

