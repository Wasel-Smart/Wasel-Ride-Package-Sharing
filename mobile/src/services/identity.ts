/**
 * Maps the Supabase auth user to the public.users row.
 *
 * Most tables (messages, bookings, wallets, safety_incidents, ...) reference
 * public.users.id, which is NOT the same value as auth.users.id.
 */
import { supabase } from '../lib/config';

export interface UserIdentity {
  authId: string;
  publicId: string;
}

let cached: UserIdentity | null = null;

export function clearIdentityCache(): void {
  cached = null;
}

export async function getUserIdentity(): Promise<UserIdentity> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!user?.id) throw new Error('User not authenticated');

  if (cached && cached.authId === user.id) return cached;

  let publicId: string | null = null;

  const viaRpc = await supabase.rpc('app_ensure_canonical_user', {
    p_full_name: typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name
      : null,
  });
  if (viaRpc.error) {throw viaRpc.error;}
  const profile = viaRpc.data as unknown as { id?: unknown } | null;
  publicId = typeof profile?.id === 'string' ? profile.id : null;

  if (!publicId) throw new Error('Profile could not be created for this account');

  cached = { authId: user.id, publicId };
  return cached;
}
