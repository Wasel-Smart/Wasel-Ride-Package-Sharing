import type {
  VerificationCheck,
  VerificationCheckType,
  VerificationDecision,
  VerificationProgress,
  VerificationProgressStep,
} from './types';
import { decideVerification } from './rules';
import { scoreRisk } from './risk';

/** Ordered labels for the progress tracker. */
const STEP_LABELS: Record<VerificationCheckType, string> = {
  identity_authenticity: 'Verify identity document',
  liveness: 'Confirm a live selfie',
  facial_match: 'Match selfie to identity',
  driving_licence: 'Validate driving licence',
  vehicle_registration: 'Validate vehicle registration',
  insurance: 'Validate insurance',
  inspection: 'Validate inspection',
  watchlist: 'Screen against watchlists',
};

/** Preferred display order for the tracker. */
const STEP_ORDER: VerificationCheckType[] = [
  'identity_authenticity',
  'liveness',
  'facial_match',
  'driving_licence',
  'vehicle_registration',
  'insurance',
  'inspection',
  'watchlist',
];

/** Target end-to-end minutes for a straightforward application. */
export const TARGET_VERIFICATION_MINUTES = 15;

function orderChecks(checks: VerificationCheck[]): VerificationCheck[] {
  return [...checks].sort((a, b) => {
    const ai = STEP_ORDER.indexOf(a.type);
    const bi = STEP_ORDER.indexOf(b.type);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
}

/**
 * Projects the real-time progress tracker from the current check set.
 *
 * `percent` is the share of checks that have reached a terminal state
 * (passed/failed/expired/escalated). `etaMinutes` is a simple remaining-time
 * estimate against the 15-minute target and never claims completion while a
 * mandatory check is unresolved.
 */
export function computeVerificationProgress(
  checks: VerificationCheck[],
  decision: VerificationDecision | null = null,
): VerificationProgress {
  const ordered = orderChecks(Array.isArray(checks) ? checks : []);
  const total = ordered.length;

  const steps: VerificationProgressStep[] = ordered.map(check => ({
    id: check.type,
    label: STEP_LABELS[check.type] ?? check.type,
    status: check.status,
    mandatory: check.mandatory,
    failureReason: check.failureReason,
  }));

  const terminal = new Set(['passed', 'failed', 'expired', 'escalated']);
  const completed = ordered.filter(check => terminal.has(check.status)).length;
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);

  const blocked = ordered.some(
    check => check.mandatory && check.status !== 'passed' && check.status !== 'failed',
  );

  const remaining = total - completed;
  const etaMinutes = total === 0 || remaining === 0
    ? 0
    : Math.max(1, Math.round((remaining / total) * TARGET_VERIFICATION_MINUTES));

  return { steps, completed, total, percent, etaMinutes, blocked, decision };
}

/**
 * Builds a progress view together with the current decision. Risk is scored from
 * an empty signal set here because this helper only previews progress; the
 * authoritative decision (with real signals) is computed by the server pipeline.
 */
export function buildProgressWithDecision(checks: VerificationCheck[]): VerificationProgress {
  const decision = decideVerification(checks, scoreRisk([])).decision;
  return computeVerificationProgress(checks, decision);
}