import { describe, it, expect } from 'vitest';
import { SettlementLedger, type LedgerPosting } from '@/domain/payments/settlement';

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
    expect(postings).toHaveLength(1);
    expect(postings[0]?.debitAccount).toBe('COURIER_CASH_HOLDING');
    expect(postings[0]?.creditAccount).toBe('PLATFORM_COMMISSION');
    expect(postings[0]?.amountJod).toBe(4);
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

  it('verifyZeroSum is a structural invariant -- always true for double-entry postings', () => {
    // Every LedgerPosting adds +amount to one account and -amount to another,
    // so the grand net is always zero by construction. verifyZeroSum confirms
    // the double-entry structure, not business correctness.
    const postings = SettlementLedger.recordPackageDeliveryCod({
      packageId: 'x', courierId: 'c', merchantId: 'm',
      totalCodCollectedJod: 10, deliveryFeeJod: 2,
    });
    expect(SettlementLedger.verifyZeroSum(postings)).toBe(true);
  });

  it('verifyEscrowSettled returns false when escrow is overdrawn', () => {
    // escrow credited 100, then debited 100 + 50 extra => net escrow = +50 (not settled)
    const overdraw: LedgerPosting[] = [
      { id: 'T1', orderOrTripId: 'o', entityType: 'package',
        debitAccount: 'COURIER_CASH_HOLDING', creditAccount: 'PLATFORM_ESCROW',
        amountJod: 100, description: 'in', timestamp: new Date().toISOString() },
      { id: 'T2', orderOrTripId: 'o', entityType: 'package',
        debitAccount: 'PLATFORM_ESCROW', creditAccount: 'PLATFORM_COMMISSION',
        amountJod: 100, description: 'fee', timestamp: new Date().toISOString() },
      { id: 'T3', orderOrTripId: 'o', entityType: 'package',
        debitAccount: 'PLATFORM_ESCROW', creditAccount: 'MERCHANT_PAYABLE',
        amountJod: 50, description: 'extra', timestamp: new Date().toISOString() },
    ];
    expect(SettlementLedger.verifyEscrowSettled(overdraw)).toBe(false);
  });
});



