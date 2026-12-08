import { supabase } from '../../utils/supabase/client';
import { getDb, getWalletByCanonicalUserId } from './helpers';
import type { DriverRow, RawVerificationRecord, UserContext, UserRow } from './types';

type UserSeed = {
  email?: string | null;
  full_name?: string | null;
  phone_number?: string | null;
};

export async function resolveCanonicalUser(userKey: string): Promise<UserRow | null> {
  const db = getDb();
  const { data: byAuth } = await db
    .from('users')
    .select('*')
    .eq('auth_user_id', userKey)
    .maybeSingle();
  if (byAuth) {return byAuth as UserRow;}

  const { data: byId, error } = await db.from('users').select('*').eq('id', userKey).maybeSingle();
  if (error) {throw error;}
  return (byId as UserRow | null) ?? null;
}

function resolveAuthUserProperty(
  authUser: { email?: string | null; user_metadata?: Record<string, unknown>; phone?: string | null },
  key: 'email' | 'full_name' | 'phone_number',
  fallback: string | null,
): string | null {
  if (key === 'email') {
    return authUser.email || null;
  }
  if (key === 'full_name') {
    const name =
      String(authUser.user_metadata?.full_name ?? authUser.user_metadata?.name ?? '').trim();
    return name || null;
  }
  if (key === 'phone_number') {
    const phone =
      String(
        authUser.user_metadata?.phone_number ??
          authUser.user_metadata?.phone ??
          authUser.phone ??
          '',
      ).trim();
    return phone || null;
  }
  return fallback;
}

async function resolveAuthSeed(userKey: string, seed?: UserSeed): Promise<UserSeed> {
  const mergedSeed: UserSeed = {
    email: seed?.email?.trim() || null,
    full_name: seed?.full_name?.trim() || null,
    phone_number: seed?.phone_number?.trim() || null,
  };

  if ((!mergedSeed.email || !mergedSeed.full_name || !mergedSeed.phone_number) && supabase) {
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));

    if (authUser && authUser.id === userKey) {
      mergedSeed.email = mergedSeed.email || resolveAuthUserProperty(authUser, 'email', null) || null;
      mergedSeed.full_name =
        mergedSeed.full_name ||
        resolveAuthUserProperty(authUser, 'full_name', null) ||
        null;
      mergedSeed.phone_number =
        mergedSeed.phone_number ||
        resolveAuthUserProperty(authUser, 'phone_number', null) ||
        null;
    }
  }

  return mergedSeed;
}

export async function ensureCanonicalUser(userKey: string, seed?: UserSeed): Promise<UserRow> {
  const existing = await resolveCanonicalUser(userKey);
  if (existing) {return existing;}

  const resolvedSeed = await resolveAuthSeed(userKey, seed);
  if (!resolvedSeed.email || !resolvedSeed.full_name || !resolvedSeed.phone_number) {
    throw new Error(
      'User profile is incomplete. Complete your account profile in Supabase before continuing.',
    );
  }

  const db = getDb();
  const { data, error } = await db
    .from('users')
    .insert({
      auth_user_id: userKey,
      email: resolvedSeed.email,
      full_name: resolvedSeed.full_name,
      phone_number: resolvedSeed.phone_number,
      // Role is always initialized to the least-privileged canonical value.
      // Auth user_metadata is user-editable and must never choose authorization.
      role: 'passenger',
    })
    .select('*')
    .single();
  if (error) {throw error;}
  return data as UserRow;
}

export async function getDriverByCanonicalUserId(userId: string): Promise<DriverRow | null> {
  const db = getDb();
  const { data: user, error: userError } = await db
    .from('users')
    .select('auth_user_id')
    .eq('id', userId)
    .maybeSingle();
  if (userError) {throw userError;}
  if (!user?.auth_user_id) {return null;}
  const { data, error } = await db.from('drivers').select('*').eq('id', user.auth_user_id).maybeSingle();
  if (error) {throw error;}
  if (!data) {return null;}
  const driver = data as DriverRow;
  return {
    ...driver,
    id: driver.id ?? driver.driver_id ?? user.auth_user_id,
    driver_id: driver.id ?? driver.driver_id ?? user.auth_user_id,
    user_id: userId,
    driver_status:
      driver.verification_status === 'approved'
        ? 'approved'
        : driver.verification_status === 'rejected'
          ? 'rejected'
          : driver.verification_status === 'pending'
            ? 'pending_approval'
            : driver.status ?? 'offline',
  };
}

export async function ensureDriverForUser(context: UserContext): Promise<DriverRow> {
  if (!context.driver) {
    throw new Error(
      'Driver profile is not provisioned. Submit your license and vehicle documents before offering rides.',
    );
  }

  // Keep pending profiles available to the UI so the driver can review setup
  // status. The trip INSERT RLS policy independently requires operator approval.
  const allowedStatuses = ['approved', 'online', 'offline', 'busy', 'pending_approval'];
  if (!allowedStatuses.includes(context.driver.driver_status ?? '')) {
    throw new Error(
      'Driver profile is pending approval. You can offer rides after driver verification is approved.',
    );
  }

  return context.driver;
}

export async function getLatestVerificationRecord(
  canonicalUserId: string,
): Promise<RawVerificationRecord | null> {
  const db = getDb();
  const { data, error } = await db
    .from('verification_records')
    .select(
      'document_status, verification_level, verification_timestamp, failure_reason, updated_at',
    )
    .eq('user_id', canonicalUserId)
    .order('verification_timestamp', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {throw error;}
  return (data as RawVerificationRecord | null) ?? null;
}

export async function buildUserContext(
  userKey: string,
  seed?: Parameters<typeof ensureCanonicalUser>[1],
): Promise<UserContext> {
  const user = await ensureCanonicalUser(userKey, seed);
  const [wallet, verification, driver] = await Promise.all([
    getWalletByCanonicalUserId(user.id).catch(() => null),
    getLatestVerificationRecord(user.id).catch(() => null),
    getDriverByCanonicalUserId(user.id).catch(() => null),
  ]);
  return {
    user,
    wallet,
    verification,
    driver,
    authUserId: user.auth_user_id ?? userKey,
  };
}
