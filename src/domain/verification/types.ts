/**
 * Canonical types for the Driver & Vehicle Verification System.
 *
 * This module is dependency-free on purpose: it is imported by the React client
 * (src/features/verification), the edge function pipeline
 * (supabase/functions/make-server-0b1f4071/_handlers/verification.ts) and the
 * unit tests. Keeping it pure means the risk, rules and progress engines can be
 * reasoned about and tested in isolation, and that the client and server can
 * never disagree about a decision.
 */

/** A document a driver uploads as part of onboarding. */
export type VerificationDocumentType =
  | 'identity'
  | 'selfie'
  | 'driving_licence'
  | 'vehicle_registration'
  | 'insurance'
  | 'inspection';

/** A discrete verification check the pipeline must resolve. */
export type VerificationCheckType =
  | 'identity_authenticity'
  | 'liveness'
  | 'facial_match'
  | 'driving_licence'
  | 'vehicle_registration'
  | 'insurance'
  | 'inspection'
  | 'watchlist';

/**
 * Lifecycle of a single check.
 *
 * - `pending` / `processing` — not yet resolved.
 * - `passed` — the provider (or deterministic rule) confirmed the check.
 * - `failed` — the check was evaluated and did not pass (e.g. expired licence).
 * - `escalated` — a human must decide (ambiguous, low confidence, mismatch).
 * - `unavailable` — the external provider is not configured / unreachable. This
 *   is NEVER treated as a pass; the rules engine escalates it.
 * - `expired` — the underlying document has expired and must be resubmitted.
 */
export type VerificationCheckStatus =
  | 'pending'
  | 'processing'
  | 'passed'
  | 'failed'
  | 'escalated'
  | 'unavailable'
  | 'expired';

/** Overall verification run lifecycle. */
export type VerificationRunStatus =
  | 'pending'
  | 'processing'
  | 'approved'
  | 'rejected'
  | 'needs_review';

/** The automated decision produced by the rules engine. */
export type VerificationDecision = 'approved' | 'rejected' | 'escalated';

/** Risk band derived from the numeric risk score. */
export type RiskBand = 'low' | 'medium' | 'high';

/** A single fraud / risk signal that contributed to the score. */
export interface RiskSignal {
  /** Stable machine code, e.g. `document_authenticity_failed`. */
  code: string;
  /** Human-readable explanation for reviewers. */
  label: string;
  /** Points this signal added to the risk score. */
  weight: number;
  /** Grouping used by the admin dashboard. */
  category: 'document' | 'identity' | 'eligibility' | 'fraud' | 'behaviour';
}

/** A single verification check result persisted by the pipeline. */
export interface VerificationCheck {
  type: VerificationCheckType;
  status: VerificationCheckStatus;
  /** Whether this check must pass before a driver can be activated. */
  mandatory: boolean;
  /** Provider that produced the result, or `rule` for deterministic checks. */
  provider: string | null;
  /** Provider-side reference for audit / webhook correlation. */
  providerReference: string | null;
  /** Normalised 0-100 confidence where the provider supplies one. */
  confidence: number | null;
  /** Structured provider details (OCR fields, match scores, etc.). */
  details: Record<string, unknown>;
  /** Populated when status is failed / escalated / expired. */
  failureReason: string | null;
  /** Document type this check evaluated, when applicable. */
  documentType: VerificationDocumentType | null;
  updatedAt: string | null;
}

/** Aggregate result of the risk engine. */
export interface RiskAssessment {
  score: number;
  band: RiskBand;
  signals: RiskSignal[];
}

/** Decision produced by the rules engine. */
export interface VerificationDecisionResult {
  decision: VerificationDecision;
  reasons: string[];
  recommendations: string[];
}

/** One ordered step in the real-time progress tracker. */
export interface VerificationProgressStep {
  id: VerificationCheckType;
  label: string;
  status: VerificationCheckStatus;
  mandatory: boolean;
  failureReason: string | null;
}

/** Aggregate progress for the tracker UI. */
export interface VerificationProgress {
  steps: VerificationProgressStep[];
  completed: number;
  total: number;
  percent: number;
  /** Estimated remaining minutes for a straightforward application. */
  etaMinutes: number;
  /** True when at least one mandatory check is blocking completion. */
  blocked: boolean;
  decision: VerificationDecision | null;
}

/** The full verification run as exposed to the client. */
export interface VerificationRunView {
  runId: string;
  status: VerificationRunStatus;
  decision: VerificationDecision | null;
  riskScore: number;
  riskBand: RiskBand;
  checks: VerificationCheck[];
  progress: VerificationProgress;
  submittedAt: string | null;
  decidedAt: string | null;
  failureReasons: string[];
}