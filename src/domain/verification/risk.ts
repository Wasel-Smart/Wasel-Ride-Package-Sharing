import type { RiskAssessment, RiskBand, RiskSignal } from './types';

/** Score ceilings and band thresholds — the single source of truth. */
export const RISK_SCORE_MAX = 100;
export const RISK_BAND_MEDIUM_THRESHOLD = 30;
export const RISK_BAND_HIGH_THRESHOLD = 60;

/**
 * Default weight applied to a signal when the caller does not supply one.
 * Kept conservative: an unweighted signal should nudge toward review, not
 * silently pass.
 */
export const DEFAULT_SIGNAL_WEIGHT = 15;

const finiteNumber = (value: unknown, fallback = 0): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/** Maps a numeric score to its band. */
export function riskBandForScore(score: number): RiskBand {
  const clamped = Math.max(0, Math.min(RISK_SCORE_MAX, Math.round(finiteNumber(score))));
  if (clamped >= RISK_BAND_HIGH_THRESHOLD) {
    return 'high';
  }
  if (clamped >= RISK_BAND_MEDIUM_THRESHOLD) {
    return 'medium';
  }
  return 'low';
}

/**
 * Aggregates weighted signals into a 0-100 risk score and band.
 *
 * The score is the clamped sum of signal weights. Signals with a non-finite or
 * missing weight fall back to DEFAULT_SIGNAL_WEIGHT so a malformed provider
 * payload cannot accidentally contribute zero risk.
 */
export function scoreRisk(signals: RiskSignal[]): RiskAssessment {
  const safeSignals = Array.isArray(signals) ? signals : [];
  const total = safeSignals.reduce((sum, signal) => {
    const weight = signal && Number.isFinite(signal.weight)
      ? signal.weight
      : DEFAULT_SIGNAL_WEIGHT;
    return sum + weight;
  }, 0);

  const score = Math.max(0, Math.min(RISK_SCORE_MAX, Math.round(total)));

  return {
    score,
    band: riskBandForScore(score),
    signals: safeSignals,
  };
}

/**
 * Builds the canonical fraud / risk signals from raw check outcomes.
 *
 * This is the only place that decides how a failed or escalated check maps to
 * risk points, so the client preview and the server decision stay aligned.
 */
export interface RiskSignalInput {
  code: string;
  label: string;
  category: RiskSignal['category'];
  weight?: number;
}

export function buildSignals(inputs: RiskSignalInput[]): RiskSignal[] {
  return (Array.isArray(inputs) ? inputs : []).map(input => ({
    code: input.code,
    label: input.label,
    category: input.category,
    weight: Number.isFinite(input.weight) ? (input.weight as number) : DEFAULT_SIGNAL_WEIGHT,
  }));
}