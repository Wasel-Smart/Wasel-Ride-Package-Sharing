import { fromMinorUnits, minorUnitExponent, normalizeAmount, toMinorUnits, toStripeMinorUnits } from './currency';

describe('mobile currency', () => {
  it('uses 3 decimals for JOD (case/whitespace-insensitive) and 2 otherwise', () => {
    expect(minorUnitExponent(' JOD ')).toBe(3);
    expect(minorUnitExponent('usd')).toBe(2);
    expect(minorUnitExponent(undefined as never)).toBe(2);
  });
  it('converts to and from minor units', () => {
    expect(toMinorUnits(8.25, 'JOD')).toBe(8250);
    expect(toMinorUnits(8.25, 'USD')).toBe(825);
    expect(fromMinorUnits(8250, 'JOD')).toBe(8.25);
  });
  it('rounds Stripe three-decimal amounts to a multiple of 10', () => {
    expect(toStripeMinorUnits(5.124, 'JOD') % 10).toBe(0);
    expect(toStripeMinorUnits(5.124, 'JOD')).toBe(5120);
    expect(toStripeMinorUnits(5.12, 'USD')).toBe(512);
  });
  it('normalizeAmount rejects non-numbers and out-of-range values', () => {
    expect(normalizeAmount('5')).toBeNull();
    expect(normalizeAmount(NaN)).toBeNull();
    expect(normalizeAmount(49)).toBeNull();
    expect(normalizeAmount(500_001)).toBeNull();
    expect(normalizeAmount(100.4)).toBe(100);
  });
});
