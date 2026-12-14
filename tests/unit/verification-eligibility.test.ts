import { describe, it, expect } from 'vitest';
import {
  isExpired,
  daysUntilExpiry,
  evaluateLicence,
  evaluateInsurance,
  evaluateInspection,
  evaluateVehicleRegistration,
} from '@/domain/verification/eligibility';

const PAST = new Date('2020-01-01');
const FUTURE = new Date('2099-01-01');
const NOW = new Date('2026-06-01');

describe('isExpired', () => {
  it('returns true for past date', () => {
    expect(isExpired(PAST.toISOString(), NOW)).toBe(true);
  });
  it('returns false for future date', () => {
    expect(isExpired(FUTURE.toISOString(), NOW)).toBe(false);
  });
  it('returns false for unparseable date', () => {
    expect(isExpired('not-a-date', NOW)).toBe(false);
  });
});

describe('daysUntilExpiry', () => {
  it('returns positive for future', () => {
    const days = daysUntilExpiry(FUTURE.toISOString(), NOW);
    expect(days).toBeGreaterThan(0);
  });
  it('returns negative for past', () => {
    const days = daysUntilExpiry(PAST.toISOString(), NOW);
    expect(days).toBeLessThan(0);
  });
  it('returns null for unparseable', () => {
    expect(daysUntilExpiry('bad', NOW)).toBeNull();
  });
});

describe('evaluateLicence', () => {
  it('eligible with valid number, category and future expiry', () => {
    const result = evaluateLicence({
      number: 'JO123456',
      categories: ['B'],
      requiredCategories: ['B'],
      expiry: '2099-01-01',
      now: NOW,
    });
    expect(result.status).toBe('eligible');
    expect(result.reasons).toHaveLength(0);
  });

  it('expired when expiry in past', () => {
    const result = evaluateLicence({ number: 'JO123456', categories: ['B'], expiry: '2020-01-01', now: NOW });
    expect(result.status).toBe('expired');
  });

  it('incomplete when expiry unparseable', () => {
    const result = evaluateLicence({ number: 'JO123456', categories: ['B'], expiry: 'bad', now: NOW });
    expect(result.status).toBe('incomplete');
  });

  it('not_eligible when missing required category', () => {
    const result = evaluateLicence({ number: 'JO123456', categories: ['B'], requiredCategories: ['C'], expiry: '2099-01-01', now: NOW });
    expect(result.status).toBe('not_eligible');
    expect(result.reasons[0]).toMatch(/missing required category/i);
  });

  it('not_eligible when number too short', () => {
    const result = evaluateLicence({ number: 'AB', categories: ['B'], expiry: '2099-01-01', now: NOW });
    expect(result.status).toBe('not_eligible');
  });
});

describe('evaluateInsurance', () => {
  it('eligible with valid policy and future expiry', () => {
    const result = evaluateInsurance({ policyNumber: 'POL-9999', expiry: '2099-01-01', now: NOW });
    expect(result.status).toBe('eligible');
  });

  it('expired when expiry in past', () => {
    const result = evaluateInsurance({ policyNumber: 'POL-9999', expiry: '2020-01-01', now: NOW });
    expect(result.status).toBe('expired');
  });

  it('not_eligible when policy number missing', () => {
    const result = evaluateInsurance({ policyNumber: '', expiry: '2099-01-01', now: NOW });
    expect(result.status).toBe('not_eligible');
  });
});

describe('evaluateInspection', () => {
  it('eligible when approved and not expired', () => {
    const result = evaluateInspection({ status: 'approved', expiry: '2099-01-01', now: NOW });
    expect(result.status).toBe('eligible');
  });

  it('eligible when status is passed', () => {
    const result = evaluateInspection({ status: 'passed', expiry: '2099-01-01', now: NOW });
    expect(result.status).toBe('eligible');
  });

  it('not_eligible when status is rejected', () => {
    const result = evaluateInspection({ status: 'rejected', now: NOW });
    expect(result.status).toBe('not_eligible');
  });

  it('expired when expiry in past', () => {
    const result = evaluateInspection({ status: 'approved', expiry: '2020-01-01', now: NOW });
    expect(result.status).toBe('expired');
  });

  it('incomplete when status is pending', () => {
    const result = evaluateInspection({ status: 'pending', expiry: '2099-01-01', now: NOW });
    expect(result.status).toBe('incomplete');
  });
});

describe('evaluateVehicleRegistration', () => {
  it('eligible when driver owns vehicle', () => {
    const result = evaluateVehicleRegistration({
      plateNumber: 'JO-1234',
      make: 'Toyota',
      model: 'Corolla',
      ownerName: 'Ahmad Ali',
      driverName: 'Ahmad Ali',
    });
    expect(result.status).toBe('eligible');
  });

  it('eligible when not owner but authorized', () => {
    const result = evaluateVehicleRegistration({
      plateNumber: 'JO-1234',
      make: 'Toyota',
      model: 'Corolla',
      ownerName: 'Company XYZ',
      driverName: 'Ahmad Ali',
      authorized: true,
    });
    expect(result.status).toBe('eligible');
  });

  it('not_eligible when not owner and not authorized', () => {
    const result = evaluateVehicleRegistration({
      plateNumber: 'JO-1234',
      make: 'Toyota',
      model: 'Corolla',
      ownerName: 'Someone Else',
      driverName: 'Ahmad Ali',
      authorized: false,
    });
    expect(result.status).toBe('not_eligible');
  });

  it('not_eligible when plate missing', () => {
    const result = evaluateVehicleRegistration({ plateNumber: '', make: 'Toyota', model: 'Corolla', ownerName: 'Ahmad', driverName: 'Ahmad' });
    expect(result.status).toBe('not_eligible');
  });
});
