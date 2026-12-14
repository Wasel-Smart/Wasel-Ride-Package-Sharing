import { getDb, getWalletByCanonicalUserId } from './helpers';
import type { DriverRow, RawVerificationRecord, UserContext, UserRow } from './types';

type UserSeed = {
  email?: string | null;
  full_name?: string | null;
  phone_number?: string | null;
};

async function requestCanonicalUser(fullName?: string | null): Promise<UserRow> {
  const db = getDb();
  const { data, error } = await db.rpc('app_ensure_canonical_user', {
    p_full_name: fullName?.trim() || null,
  });
  if (error) {throw error;}
  if (!data || typeof data !== 'object' || Array.isArray(data) || !('id' in data)) {
    throw new Error('Canonical user profile could not be resolved.');
  }
  return data as unknown as UserRow;
}

export async function resolveCanonicalUser(_userKey: string): Promise<UserRow | null> {
  return requestCanonicalUser();
}

export async function ensureCanonicalUser(_userKey: string, seed?: UserSeed): Promise<UserRow> {
  return requestCanonicalUser(seed?.full_name);
}

export async function getDriverByCanonicalUserId(userId: string): Promise<DriverRow | null> {
  const db = getDb();
  const { data, error } = await db.from('drivers').select('*').eq('user_id', userId).maybeSingle();
  if (error) {throw error;}
  return (data as DriverRow | null) ?? null;
}

export async function ensureDriverForUser(context: UserContext): Promise<DriverRow> {
  if (!context.driver) {
    // license_number is NOT NULL. The driver row is created by the validated
    // document-submission transaction, never by the trip-creation path.
    throw new Error(
      'Submit your driver license number in Trust Center before offering rides.',
    );
  }

  // Keep pending profiles available to the UI so the driver can review setup
  // status. The trip INSERT RLS policy independently requires operator approval.
  const allowedStatuses = ['draft', 'approved', 'online', 'offline', 'busy', 'pending_approval'];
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
