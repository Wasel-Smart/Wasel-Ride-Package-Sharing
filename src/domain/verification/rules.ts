import type {
  RiskAssessment,
  VerificationCheck,
  VerificationCheckType,
  VerificationDecisionResult,
} from './types';

/**
 * Checks that must resolve to `passed` before a driver can be auto-activated.
 * Everything here is mandatory: identity, liveness, face match, licence,
 * registration, insurance, inspection and watchlist screening.
 */
export const MANDATORY_CHECKS: readonly VerificationCheckType[] = [
  'identity_authenticity',
  'liveness',
  'facial_match',
  'driving_licence',
  'vehicle_registration',
  'insurance',
  'inspection',
  'watchlist',
];

const MANDATORY_SET = new Set<VerificationCheckType>(MANDATORY_CHECKS);

/** Human labels for decision reasons. */
const CHECK_LABELS: Record<VerificationCheckType, string> = {
  identity_authenticity: 'Identity document authenticity',
  liveness: 'Selfie liveness detection',
  facial_match: 'Selfie-to-ID facial match',
  driving_licence: 'Driving licence eligibility',
  vehicle_registration: 'Vehicle registration & ownership',
  insurance: 'Insurance validity',
  inspection: 'Vehicle inspection',
  watchlist: 'Watchlist / sanctions screening',
};

export interface DecisionOptions {
  /** Score at/above which a fully-passed run is still escalated. */
  escalateRiskThreshold?: number;
}

const DEFAULT_ESCALATE_RISK_THRESHOLD = 60;

function isMandatory(check: VerificationCheck): boolean {
  return check.mandatory || MANDATORY_SET.has(check.type);
}

/**
 * The automated approval / rejection / escalation rules engine.
 *
 * Contract (fail-closed):
 * - Any mandatory check that `failed` or `expired` → rejected.
 * - Any mandatory check that is not `passed` (pending/processing/unavailable/
 *   escalated) → escalated to manual review. An unavailable provider is never a
 *   pass.
 * - All mandatory checks `passed` but high risk → escalated.
 * - All mandatory checks `passed` and low/medium risk → approved.
 *
 * The engine is pure and deterministic: identical inputs always yield the same
 * decision, which is what makes the 15-minute auto-approval path auditable.
 */
export function decideVerification(
  checks: VerificationCheck[],
  risk: RiskAssessment,
  options: DecisionOptions = {},
): VerificationDecisionResult {
  const escalateThreshold = options.escalateRiskThreshold ?? DEFAULT_ESCALATE_RISK_THRESHOLD;
  const safeChecks = Array.isArray(checks) ? checks : [];
  const mandatory = safeChecks.filter(isMandatory);

  const reasons: string[] = [];
  const recommendations: string[] = [];

  // 1. Hard failures reject immediately.
  const hardFailures = mandatory.filter(
    check => check.status === 'failed' || check.status === 'expired',
  );
  for (const check of hardFailures) {
    const label = CHECK_LABELS[check.type];
    reasons.push(check.failureReason ?? `${label} did not pass.`);
    recommendations.push(`Resolve ${label.toLowerCase()} and resubmit.`);
  }
  if (hardFailures.length > 0) {
    return { decision: 'rejected', reasons, recommendations };
  }

  // 2. Anything not yet passed (including unavailable providers) → manual review.
  const unresolved = mandatory.filter(check => check.status !== 'passed');
  if (unresolved.length > 0) {
    for (const check of unresolved) {
      const label = CHECK_LABELS[check.type];
      if (check.status === 'unavailable') {
        reasons.push(`${label} could not be verified automatically.`);
        recommendations.push(`${label} requires manual review.`);
      } else if (check.status === 'escalated') {
        reasons.push(check.failureReason ?? `${label} needs manual review.`);
        recommendations.push(`A reviewer must confirm ${label.toLowerCase()}.`);
      } else {
        reasons.push(`${label} is still ${check.status}.`);
        recommendations.push(`${label} must complete before activation.`);
      }
    }
    return { decision: 'escalated', reasons, recommendations };
  }

  // 3. All mandatory checks passed — risk decides between approve and escalate.
  if (risk.score >= escalateThreshold || risk.band === 'high') {
    reasons.push(`Risk score ${risk.score} (${risk.band}) exceeds the auto-approval threshold.`);
    recommendations.push('Route to manual review for a fraud check.');
    return { decision: 'escalated', reasons, recommendations };
  }

  reasons.push('All mandatory checks passed.');
  return { decision: 'approved', reasons, recommendations };
}

/** Convenience: the set of mandatory check types still blocking activation. */
export function blockingChecks(checks: VerificationCheck[]): VerificationCheck[] {
  return (Array.isArray(checks) ? checks : []).filter(
    check => isMandatory(check) && check.status !== 'passed',
  );
}