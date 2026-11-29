import { describe, expect, it } from 'vitest';
import {
  buildSignals,
  computeVerificationProgress,
  decideVerification,
  evaluateInsurance,
  evaluateLicence,
  evaluateVehicleRegistration,
  isExpired,
  riskBandForScore,
  scoreRisk,
  type VerificationCheck,
  type VerificationCheckType,
} from '../../src/domain/verification';

const NOW = new Date('2026-11-29T00:00:00.000Z');
const FUTURE = '2027-11-29';
const PAST = '2020-01-01';

function makeCheck(
  type: VerificationCheckType,
  status: VerificationCheck['status'],
  overrides: Partial<VerificationCheck> = {},
): VerificationCheck {
  return {
    type,
    status,
    mandatory: true,
    provider: 'test',
    providerReference: null,
    confidence: null,
    details: {},
    failureReason: null,
    documentType: null,
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

function allPassed(): VerificationCheck[] {
  return [
    'identity_authenticity',
    'liveness',
    'facial_match',
    'driving_licence',
    'vehicle_registration',
    'insurance',
    'inspection',
    'watchlist',
  ].map(type => makeCheck(type as VerificationCheckType, 'passed'));
}

describe('risk engine', () => {
  it('clamps the score to 0-100 and bands correctly', () => {
    expect(riskBandForScore(0)).toBe('low');
    expect(riskBandForScore(29)).toBe('low');
    expect(riskBandForScore(30)).toBe('medium');
    expect(riskBandForScore(59)).toBe('medium');
    expect(riskBandForScore(60)).toBe('high');
    expect(riskBandForScore(150)).toBe('high');
  });

  it('sums weighted signals and clamps at the ceiling', () => {
    const signals = buildSignals([
      { code: 'a', label: 'A', category: 'fraud', weight: 40 },
      { code: 'b', label: 'B', category: 'document', weight: 40 },
      { code: 'c', label: 'C', category: 'identity', weight: 40 },
    ]);
    const result = scoreRisk(signals);
    expect(result.score).toBe(100);
    expect(result.band).toBe('high');
  });

  it('treats a missing weight as a conservative default', () => {
    const result = scoreRisk([
      { code: 'x', label: 'X', category: 'behaviour', weight: Number.NaN },
    ]);
    expect(result.score).toBeGreaterThan(0);
  });
});

describe('eligibility', () => {
  it('accepts a valid licence with the required category', () => {
    const result = evaluateLicence({
      number: 'DL-12345',
      categories: ['B'],
      requiredCategories: ['B'],
      expiry: FUTURE,
      now: NOW,
    });
    expect(result.status).toBe('eligible');
  });

  it('rejects an expired licence', () => {
    const result = evaluateLicence({ number: 'DL-1', categories: ['B'], expiry: PAST, now: NOW });
    expect(result.status).toBe('expired');
  });

  it('escalates (incomplete) when expiry is unparseable', () => {
    const result = evaluateLicence({ number: 'DL-1', categories: ['B'], expiry: null, now: NOW });
    expect(result.status).toBe('incomplete');
  });

  it('rejects a missing required category', () => {
    const result = evaluateLicence({
      number: 'DL-1',
      categories: ['B'],
      requiredCategories: ['C'],
      expiry: FUTURE,
      now: NOW,
    });
    expect(result.status).toBe('not_eligible');
  });

  it('validates insurance expiry', () => {
    expect(evaluateInsurance({ policyNumber: 'P1', expiry: FUTURE, now: NOW }).status).toBe('eligible');
    expect(evaluateInsurance({ policyNumber: 'P1', expiry: PAST, now: NOW }).status).toBe('expired');
  });

  it('validates vehicle ownership vs authorization', () => {
    const owned = evaluateVehicleRegistration({
      plateNumber: 'ABC123',
      make: 'Toyota',
      model: 'Corolla',
      ownerName: 'Same Person',
      driverName: 'same person',
    });
    expect(owned.status).toBe('eligible');

    const unauthorized = evaluateVehicleRegistration({
      plateNumber: 'ABC123',
      make: 'Toyota',
      model: 'Corolla',
      ownerName: 'Someone Else',
      driverName: 'Driver',
      authorized: false,
    });
    expect(unauthorized.status).toBe('not_eligible');
  });

  it('detects expired dates', () => {
    expect(isExpired(PAST, NOW)).toBe(true);
    expect(isExpired(FUTURE, NOW)).toBe(false);
  });
});

describe('rules engine (fail-closed)', () => {
  it('approves when every mandatory check passed and risk is low', () => {
    const result = decideVerification(allPassed(), scoreRisk([]));
    expect(result.decision).toBe('approved');
  });

  it('rejects on a failed mandatory check', () => {
    const checks = allPassed().map(c =>
      c.type === 'driving_licence' ? makeCheck('driving_licence', 'failed', { failureReason: 'Expired' }) : c,
    );
    const result = decideVerification(checks, scoreRisk([]));
    expect(result.decision).toBe('rejected');
    expect(result.reasons.join(' ')).toContain('Expired');
  });

  it('escalates when a provider is unavailable (never a pass)', () => {
    const checks = allPassed().map(c =>
      c.type === 'facial_match' ? makeCheck('facial_match', 'unavailable') : c,
    );
    const result = decideVerification(checks, scoreRisk([]));
    expect(result.decision).toBe('escalated');
  });

  it('escalates a fully-passed run with high risk', () => {
    const result = decideVerification(allPassed(), scoreRisk(buildSignals([
      { code: 'velocity', label: 'Velocity', category: 'behaviour', weight: 70 },
    ])));
    expect(result.decision).toBe('escalated');
  });

  it('escalates while checks are still pending', () => {
    const checks = allPassed().map(c =>
      c.type === 'insurance' ? makeCheck('insurance', 'pending') : c,
    );
    expect(decideVerification(checks, scoreRisk([])).decision).toBe('escalated');
  });
});

describe('progress tracker', () => {
  it('reports 0 percent with no checks and no false completion', () => {
    const progress = computeVerificationProgress([]);
    expect(progress.percent).toBe(0);
    expect(progress.total).toBe(0);
    expect(progress.blocked).toBe(false);
  });

  it('reflects partial completion and remaining estimate', () => {
    const checks = allPassed().map(c =>
      c.type === 'insurance' || c.type === 'inspection' || c.type === 'watchlist'
        ? makeCheck(c.type, 'pending')
        : c,
    );
    const progress = computeVerificationProgress(checks);
    expect(progress.completed).toBe(5);
    expect(progress.total).toBe(8);
    expect(progress.percent).toBe(63);
    expect(progress.blocked).toBe(true);
    expect(progress.etaMinutes).toBeGreaterThan(0);
  });

  it('marks 100 percent only when all checks are terminal', () => {
    const progress = computeVerificationProgress(allPassed());
    expect(progress.percent).toBe(100);
    expect(progress.etaMinutes).toBe(0);
  });
});