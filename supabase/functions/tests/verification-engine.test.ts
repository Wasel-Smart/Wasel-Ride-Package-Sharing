/**
 * Edge function tests — verification engine (fail-closed guarantees)
 *
 * Run with:
 *   npm run test:edge -- verification
 *
 * The engine is the single decision point that can activate a driver. These
 * tests lock in the fail-closed contract: a missing/unavailable provider is
 * never a pass, expired/failed mandatory checks reject, and only a fully-passed
 * low-risk run auto-approves. They import the real module the handler uses.
 */

import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  decideVerification,
  scoreRisk,
  signalsFromChecks,
  type VerificationCheck,
  type VerificationCheckStatus,
  type VerificationCheckType,
} from '../make-server-0b1f4071/_shared/verification-engine.ts';

const ALL: VerificationCheckType[] = [
  'identity_authenticity',
  'liveness',
  'facial_match',
  'driving_licence',
  'vehicle_registration',
  'insurance',
  'inspection',
  'watchlist',
];

function check(type: VerificationCheckType, status: VerificationCheckStatus): VerificationCheck {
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
    updatedAt: null,
  };
}

function allPassed(): VerificationCheck[] {
  return ALL.map(t => check(t, 'passed'));
}

Deno.test('engine — approves a fully-passed low-risk run', () => {
  const decision = decideVerification(allPassed(), scoreRisk([]));
  assertEquals(decision.decision, 'approved');
});

Deno.test('engine — an unavailable provider escalates, never approves', () => {
  const checks = allPassed().map(c => (c.type === 'facial_match' ? check('facial_match', 'unavailable') : c));
  const decision = decideVerification(checks, scoreRisk(signalsFromChecks(checks)));
  assertEquals(decision.decision, 'escalated');
});

Deno.test('engine — an expired mandatory check rejects', () => {
  const checks = allPassed().map(c => (c.type === 'insurance' ? check('insurance', 'expired') : c));
  const decision = decideVerification(checks, scoreRisk(signalsFromChecks(checks)));
  assertEquals(decision.decision, 'rejected');
});

Deno.test('engine — a failed mandatory check rejects', () => {
  const checks = allPassed().map(c => (c.type === 'driving_licence' ? check('driving_licence', 'failed') : c));
  const decision = decideVerification(checks, scoreRisk(signalsFromChecks(checks)));
  assertEquals(decision.decision, 'rejected');
});

Deno.test('engine — high risk escalates even when all checks passed', () => {
  const checks = allPassed();
  const risk = scoreRisk([
    { code: 'velocity', label: 'Velocity', category: 'behaviour', weight: 80 },
  ]);
  const decision = decideVerification(checks, risk);
  assertEquals(decision.decision, 'escalated');
});

Deno.test('engine — pending checks escalate (no false completion)', () => {
  const checks = allPassed().map(c => (c.type === 'inspection' ? check('inspection', 'pending') : c));
  const decision = decideVerification(checks, scoreRisk([]));
  assertEquals(decision.decision, 'escalated');
});

Deno.test('engine — score is clamped to 0..100', () => {
  const risk = scoreRisk([
    { code: 'a', label: 'A', category: 'fraud', weight: 90 },
    { code: 'b', label: 'B', category: 'fraud', weight: 90 },
  ]);
  assertEquals(risk.score, 100);
  assertEquals(risk.band, 'high');
});