/**
 * Shared authentication helper for Supabase Edge Functions.
 *
 * Every edge function duplicated authenticateRequest() verbatim.
 * This module is the single source of truth so a security fix or
 * canonical-user-resolution change propagates to every handler at once.
 *
 * Usage:
 *   import { authenticateRequest, getAdminClient } from '../_shared/edge-auth.ts';
 *
 *   Deno.serve(async (req) => {
 *     const auth = await authenticateRequest(req);
 *     if ('error' in auth) return auth.error;
 *     // auth.admin, auth.authUser, auth.canonicalUser are all available
 *   });
 */

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function getAdminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !key) {throw new Error('Supabase not configured');}
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type CanonicalUser = {
  id: string;
  auth_user_id: string;
  email: string | null;
  full_name: string | null;
  phone_number: string | null;
  role: string;
  verification_level: string;
  phone_verified_at: string | null;
  [key: string]: unknown;
};

export type AuthContext = {
  admin: SupabaseClient;
  authUser: { id: string; email?: string | null; email_confirmed_at?: string | null; [key: string]: unknown };
  canonicalUser: CanonicalUser;
};

export type AuthResult = AuthContext | { error: Response };

/**
 * Authenticates a request by validating the Bearer token and resolving
 * the canonical app user (users table, not auth.users directly).
 *
 * Returns an AuthContext on success, or { error: Response } on failure.
 * Always derive identity from auth.uid() on the server — never trust caller-
 * supplied user IDs.
 */
export async function authenticateRequest(request: Request): Promise<AuthResult> {
  const authorization = request.headers.get('Authorization') ?? '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) {return { error: json({ error: 'Missing bearer token' }, 401) };}

  const admin = getAdminClient();

  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) {
    return { error: json({ error: 'Invalid auth token' }, 401) };
  }

  // Resolve canonical user: prefer auth_user_id match (new canonical schema)
  // then fall back to id match (legacy / migration-era rows).
  const { data: byAuthUser, error: byAuthError } = await admin
    .from('users')
    .select('*')
    .eq('auth_user_id', authData.user.id)
    .maybeSingle();

  if (byAuthError) {return { error: json({ error: 'Internal server error' }, 500) };}

  let canonicalUser = byAuthUser as CanonicalUser | null;
  if (!canonicalUser) {
    const fallback = await admin
      .from('users')
      .select('*')
      .eq('id', authData.user.id)
      .maybeSingle();
    canonicalUser = fallback.data as CanonicalUser | null;
    if (fallback.error || !canonicalUser) {
      return { error: json({ error: 'User not found' }, 404) };
    }
  }

  return {
    admin,
    authUser: authData.user as AuthContext['authUser'],
    canonicalUser,
  };
}

/**
 * Checks whether the caller has at least one of the allowed roles.
 * Always call this AFTER authenticateRequest — the role comes from the
 * server-authoritative canonicalUser, not from the JWT claim.
 */
export function assertRole(
  auth: AuthContext,
  allowedRoles: string[],
): Response | null {
  if (allowedRoles.includes(auth.canonicalUser.role)) {return null;}
  return json(
    { error: `This action requires one of the following roles: ${allowedRoles.join(', ')}` },
    403,
  );
}

/**
 * Returns the caller's canonical user ID string (safe, server-side).
 */
export function callerId(auth: AuthContext): string {
  return String(auth.canonicalUser.id);
}
