/**
 * Auth Assurance Level (AAL) enforcement for edge functions.
 *
 * Supabase issues aal1 (password-only) or aal2 (MFA-verified) tokens.
 * Sensitive operations (wallet withdrawals, driver verification, admin actions)
 * must reject aal1 tokens to prevent account-takeover attacks where a stolen
 * password gives access to irreversible financial operations.
 *
 * Usage:
 *   const aalCheck = requireAal2(req, jwtClaims);
 *   if (aalCheck) return aalCheck;  // 403 response
 */

export type JwtClaims = Record<string, unknown>;

/** Extract the AAL from a decoded JWT payload. Returns null when absent. */
export function extractAal(claims: JwtClaims): string | null {
  // Supabase places aal inside `amr` (array of auth method references)
  // as well as a top-level `aal` claim on some token versions.
  if (typeof claims.aal === 'string') {return claims.aal;}
  const amr = claims.amr;
  if (Array.isArray(amr)) {
    for (const entry of amr) {
      if (typeof entry === 'object' && entry !== null && 'aal' in entry) {
        return String((entry as Record<string, unknown>).aal);
      }
    }
  }
  return null;
}

/** Returns true only when the token already satisfies AAL2 (MFA completed). */
export function satisfiesRequiredAal(
  requiresAal2: boolean,
  aal: string | null | undefined,
): boolean {
  if (!requiresAal2) {return true;}
  return aal === 'aal2';
}

/**
 * Returns a 403 Response when the request's JWT is below AAL2.
 * Returns null when the check passes (caller continues normally).
 *
 * @param claims   Decoded JWT payload (from admin.auth.getUser or jwt()).
 * @param operation Human-readable label for the denied operation (for logs).
 */
export function requireAal2(
  claims: JwtClaims,
  operation = 'this operation',
): Response | null {
  const aal = extractAal(claims);
  if (aal === 'aal2') {return null;}
  return new Response(
    JSON.stringify({
      error: `MFA verification required for ${operation}. Complete a second factor and retry.`,
      code: 'aal2_required',
    }),
    {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

/**
 * Returns a 403 Response when the token is NOT an aal1 service call, i.e.,
 * enforces that callers have at minimum completed password authentication.
 * Pass when the route needs aal1-or-better (the common case).
 */
export function requireAal1(claims: JwtClaims): Response | null {
  const aal = extractAal(claims);
  if (aal === 'aal1' || aal === 'aal2') {return null;}
  // Token has no recognized AAL — treat as unauthenticated.
  return new Response(
    JSON.stringify({ error: 'Authentication required.', code: 'aal1_required' }),
    { status: 401, headers: { 'Content-Type': 'application/json' } },
  );
}
