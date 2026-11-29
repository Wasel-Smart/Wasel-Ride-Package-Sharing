// Deno-side verification engine.
//
// This mirrors src/domain/verification (the React client's copy) so the edge
// function and the client compute identical risk scores and decisions. It is
// intentionally dependency-free: `supabase functions deploy` uploads only this
// function directory, so it cannot import from src/.

export type VerificationCheckType =
  | 'identity_authenticity'
  | 'liveness'
  | 'facial_match'
  | 'driving_licence'
  | 'vehicle_registration'
  | 'insurance'
  | 'inspection'
  | 'watchlist';

export type VerificationCheckStatus =
  | 'pending'
  | 'processing'
  | 'passed'
  | 'failed'
  | 'escalated'
  | 'unavailable'
  | 'expired';

export type VerificationDecision = 'approved' | 'rejected' | 'escalated';
export type RiskBand = 'low' | 'medium' | 'high';

export interface RiskSignal {
  code: string;
  label: string;
  weight: number;
  category: 'document' | 'identity' | 'eligibility' | 'fraud' | 'behaviour';
}

export interface RiskAssessment {
  score: number;
  band: RiskBand;
  signals: RiskSignal[];
}

export interface VerificationCheck {
  type: VerificationCheckType;
  status: VerificationCheckStatus;
  mandatory: boolean;
  provider: string | null;
  providerReference: string | null;
  confidence: number | null;
  details: Record<string, unknown>;
  failureReason: string | null;
  documentType: string | null;
  updatedAt: string | null;
}

export interface VerificationDecisionResult {
  decision: VerificationDecision;
  reasons: string[];
  recommendations: string[];
}

export const RISK_SCORE_MAX = 100;
export const RISK_BAND_MEDIUM_THRESHOLD = 30;
export const RISK_BAND_HIGH_THRESHOLD = 60;
export const DEFAULT_SIGNAL_WEIGHT = 15;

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

export function riskBandForScore(score: number): RiskBand {
  const clamped = Math.max(0, Math.min(RISK_SCORE_MAX, Math.round(Number.isFinite(score) ? score : 0)));
  if (clamped >= RISK_BAND_HIGH_THRESHOLD) return 'high';
  if (clamped >= RISK_BAND_MEDIUM_THRESHOLD) return 'medium';
  return 'low';
}

export function scoreRisk(signals: RiskSignal[]): RiskAssessment {
  const safe = Array.isArray(signals) ? signals : [];
  const total = safe.reduce((sum, signal) => {
    const weight = signal && Number.isFinite(signal.weight) ? signal.weight : DEFAULT_SIGNAL_WEIGHT;
    return sum + weight;
  }, 0);
  const score = Math.max(0, Math.min(RISK_SCORE_MAX, Math.round(total)));
  return { score, band: riskBandForScore(score), signals: safe };
}

function isMandatory(check: VerificationCheck): boolean {
  return check.mandatory || MANDATORY_SET.has(check.type);
}

/**
 * Fail-closed rules engine. An unavailable provider is never a pass: it forces
 * escalation to manual review. See src/domain/verification/rules.ts.
 */
export function decideVerification(
  checks: VerificationCheck[],
  risk: RiskAssessment,
  options: { escalateRiskThreshold?: number } = {},
): VerificationDecisionResult {
  const escalateThreshold = options.escalateRiskThreshold ?? RISK_BAND_HIGH_THRESHOLD;
  const safe = Array.isArray(checks) ? checks : [];
  const mandatory = safe.filter(isMandatory);
  const reasons: string[] = [];
  const recommendations: string[] = [];

  const hardFailures = mandatory.filter(c => c.status === 'failed' || c.status === 'expired');
  for (const check of hardFailures) {
    const label = CHECK_LABELS[check.type];
    reasons.push(check.failureReason ?? `${label} did not pass.`);
    recommendations.push(`Resolve ${label.toLowerCase()} and resubmit.`);
  }
  if (hardFailures.length > 0) {
    return { decision: 'rejected', reasons, recommendations };
  }

  const unresolved = mandatory.filter(c => c.status !== 'passed');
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

  if (risk.score >= escalateThreshold || risk.band === 'high') {
    reasons.push(`Risk score ${risk.score} (${risk.band}) exceeds the auto-approval threshold.`);
    recommendations.push('Route to manual review for a fraud check.');
    return { decision: 'escalated', reasons, recommendations };
  }

  reasons.push('All mandatory checks passed.');
  return { decision: 'approved', reasons, recommendations };
}

/** Builds risk signals from check outcomes (single source of how risk accrues). */
export function signalsFromChecks(checks: VerificationCheck[]): RiskSignal[] {
  const signals: RiskSignal[] = [];
  for (const check of checks) {
    if (check.status === 'failed' || check.status === 'expired') {
      signals.push({
        code: `${check.type}_${check.status}`,
        label: `${CHECK_LABELS[check.type]} ${check.status}`,
        weight: 40,
        category: 'document',
      });
    } else if (check.status === 'escalated' || check.status === 'unavailable') {
      signals.push({
        code: `${check.type}_${check.status}`,
        label: `${CHECK_LABELS[check.type]} ${check.status}`,
        weight: 20,
        category: 'identity',
      });
    }
    if (check.confidence !== null && check.confidence < 0.6) {
      signals.push({
        code: `${check.type}_low_confidence`,
        label: `${CHECK_LABELS[check.type]} low confidence`,
        weight: 15,
        category: 'fraud',
      });
    }
  }
  return signals;
}