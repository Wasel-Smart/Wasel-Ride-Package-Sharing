/**
 * MFA Enforcement
 *
 * Wraps Supabase AAL2 for all-user MFA enforcement.
 * TOTP verification delegates to the edge function (two-factor-runtime.ts)
 * via the existing /v1/auth/2fa/* endpoints — no client-side TOTP stub.
 */

import { createClient } from '@supabase/supabase-js';
import { logger } from './monitoring';
import { sanitizeLogMessage } from './sanitization';

export type MFAMethod = 'totp' | 'sms' | 'email' | 'webauthn';
export type MFAEnforcement = 'optional' | 'all-users';

export interface MFAStatus {
  enabled: boolean;
  method: MFAMethod | null;
  aal: 'aal1' | 'aal2' | null;
}

function getSupabase() {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
    if (!url || !key) { return null; }
  return createClient(url, key);
}

/**
 * Returns the current AAL level for the active session.
 * Returns null if no session exists.
 */
export async function getCurrentAAL(): Promise<'aal1' | 'aal2' | null> {
  const sb = getSupabase();
    if (!sb) { return null; }
  try {
    const { data, error } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
        if (error) { throw error; }
    const level = String(data.currentLevel ?? '');
        if (level === 'aal1') { return 'aal1'; }
        if (level === 'aal2') { return 'aal2'; }
    return null;
  } catch (err) {
    logger.warning('MFA: AAL check failed', { error: sanitizeLogMessage(String(err)) });
    return null;
  }
}

/**
 * Returns true if the current session satisfies AAL2.
 * Fails closed: returns false on any error.
 */
export async function isAAL2Satisfied(): Promise<boolean> {
  try {
    const aal = await getCurrentAAL();
    return aal === 'aal2';
  } catch {
    return false;
  }
}

/**
 * Returns true if the user has at least one MFA factor enrolled.
 */
export async function isMFAEnrolled(): Promise<boolean> {
  const sb = getSupabase();
    if (!sb) { return false; }
  try {
    const { data, error } = await sb.auth.mfa.listFactors();
        if (error) { throw error; }
    return (data.totp?.length ?? 0) > 0 || (data.phone?.length ?? 0) > 0;
  } catch (err) {
    logger.warning('MFA: factor list failed', { error: sanitizeLogMessage(String(err)) });
    return false;
  }
}

/**
 * Challenges and verifies a TOTP code via Supabase MFA.
 * Never accepts arbitrary codes — delegates to Supabase's server-side TOTP.
 * Returns false on any error (fail closed).
 */
export async function verifyTOTPChallenge(code: string): Promise<boolean> {
  const sb = getSupabase();
    if (!sb) { return false; }

    if (!/^\d{6}$/.test(code.trim())) { return false; }

  try {
    const { data: factors, error: listErr } = await sb.auth.mfa.listFactors();
        if (listErr) { throw listErr; }

    const totpFactor = factors.totp?.[0];
        if (!totpFactor) { return false; }

    const { data: challenge, error: challengeErr } = await sb.auth.mfa.challenge({
      factorId: totpFactor.id,
    });
        if (challengeErr) { throw challengeErr; }

    const { error: verifyErr } = await sb.auth.mfa.verify({
      factorId: totpFactor.id,
      challengeId: challenge.id,
      code: code.trim(),
    });

    if (verifyErr) {
      logger.warning('MFA: TOTP verify failed', { error: sanitizeLogMessage(verifyErr.message) });
      return false;
    }

    return true;
  } catch (err) {
    logger.warning('MFA: challenge/verify threw', { error: sanitizeLogMessage(String(err)) });
    return false;
  }
}

/**
 * Checks whether MFA is required for a given operation.
 * All payment, wallet, and account-sensitive operations require AAL2.
 */
export const MFA_REQUIRED_OPERATIONS = new Set([
  'wallet:withdraw',
  'wallet:send',
  'wallet:topup',
  'wallet:pay',
  'payment:create',
  'payment:refund',
  'account:password_change',
  'account:email_change',
  'account:delete',
]);

export function isMFARequiredForOperation(operation: string): boolean {
  return MFA_REQUIRED_OPERATIONS.has(operation);
}

export default {
  getCurrentAAL,
  isAAL2Satisfied,
  isMFAEnrolled,
  verifyTOTPChallenge,
  isMFARequiredForOperation,
  MFA_REQUIRED_OPERATIONS,
};
