import { supabase } from '../utils/supabase/client';
import {
  DEFAULT_CORRIDOR_ID,
  getCorridorOpportunityById,
  type CorridorOpportunity,
} from '../config/wasel-movement-network';

const MEMBERSHIP_KEY = 'wasel-movement-membership';

export type MovementActivityType =
  'ride_booked' | 'route_published' | 'package_created' | 'pass_started' | 'referral_unlocked';

export type LoyaltyTier = 'starter' | 'dense' | 'network' | 'infrastructure';

export interface MovementMembershipSnapshot {
  plusActive: boolean;
  commuterPassRouteId: string | null;
  movementCredits: number;
  streakDays: number;
  dailyRouteId: string | null;
  loyaltyTier: LoyaltyTier;
  lastActivityDate: string | null;
}

const DEFAULT_SNAPSHOT: MovementMembershipSnapshot = {
  plusActive: false,
  commuterPassRouteId: null,
  movementCredits: 0,
  streakDays: 0,
  dailyRouteId: DEFAULT_CORRIDOR_ID,
  loyaltyTier: 'starter',
  lastActivityDate: null,
};

const DEFAULT_POINTS: Record<MovementActivityType, number> = {
  ride_booked: 24,
  route_published: 34,
  package_created: 18,
  pass_started: 45,
  referral_unlocked: 30,
};

function isBrowser() {
  return typeof window !== 'undefined';
}

function readSnapshot(): MovementMembershipSnapshot {
  if (!isBrowser()) {return DEFAULT_SNAPSHOT;}

  try {
    const raw = window.localStorage.getItem(MEMBERSHIP_KEY);
    const parsed = raw ? JSON.parse(raw) : null;

    if (!parsed || typeof parsed !== 'object') {
      return DEFAULT_SNAPSHOT;
    }

    return {
      plusActive: Boolean(parsed.plusActive),
      commuterPassRouteId:
        typeof parsed.commuterPassRouteId === 'string' ? parsed.commuterPassRouteId : null,
      movementCredits:
        Number(parsed.movementCredits ?? DEFAULT_SNAPSHOT.movementCredits) ||
        DEFAULT_SNAPSHOT.movementCredits,
      streakDays:
        Number(parsed.streakDays ?? DEFAULT_SNAPSHOT.streakDays) || DEFAULT_SNAPSHOT.streakDays,
      dailyRouteId:
        typeof parsed.dailyRouteId === 'string'
          ? parsed.dailyRouteId
          : DEFAULT_SNAPSHOT.dailyRouteId,
      loyaltyTier: resolveTier(
        Number(parsed.movementCredits ?? DEFAULT_SNAPSHOT.movementCredits) ||
          DEFAULT_SNAPSHOT.movementCredits,
      ),
      lastActivityDate:
        typeof parsed.lastActivityDate === 'string' ? parsed.lastActivityDate : null,
    };
  } catch {
    return DEFAULT_SNAPSHOT;
  }
}

function writeSnapshot(snapshot: MovementMembershipSnapshot) {
  if (!isBrowser()) {return snapshot;}
  window.localStorage.setItem(MEMBERSHIP_KEY, JSON.stringify(snapshot));
  return snapshot;
}

function resolveTier(credits: number): LoyaltyTier {
  if (credits >= 900) {return 'infrastructure';}
  if (credits >= 600) {return 'network';}
  if (credits >= 300) {return 'dense';}
  return 'starter';
}

function updateStreak(previousDate: string | null) {
  const today = new Date().toISOString().slice(0, 10);
  if (!previousDate) {return { streakDays: 1, lastActivityDate: today };}
  if (previousDate === today) {return { streakDays: null, lastActivityDate: today };}

  const diffDays = Math.round(
    (new Date(today).getTime() - new Date(previousDate).getTime()) / 86_400_000,
  );

  if (diffDays === 1) {
    return { streakDays: 'increment', lastActivityDate: today } as const;
  }

  return { streakDays: 1, lastActivityDate: today };
}

// ── Supabase persistence ───────────────────────────────────────────────────

/**
 * Loads the membership snapshot from Supabase for the given user.
 * Returns null when the row does not exist yet or Supabase is unavailable.
 */
async function loadSnapshotFromDB(userId: string): Promise<MovementMembershipSnapshot | null> {
  if (!supabase || !userId) { return null; }
  try {
    const { data, error } = await supabase
      .from('movement_membership')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error || !data) { return null; }
    return {
      plusActive: Boolean(data.plus_active),
      commuterPassRouteId: typeof data.commuter_pass_route_id === 'string' ? data.commuter_pass_route_id : null,
      movementCredits: Number(data.movement_credits ?? 0),
      streakDays: Number(data.streak_days ?? 0),
      dailyRouteId: typeof data.daily_route_id === 'string' ? data.daily_route_id : DEFAULT_CORRIDOR_ID,
      loyaltyTier: resolveTier(Number(data.movement_credits ?? 0)),
      lastActivityDate: typeof data.last_activity_date === 'string' ? data.last_activity_date : null,
    };
  } catch {
    return null;
  }
}

/**
 * Writes the snapshot to Supabase (upsert) for the given user.
 * Errors are logged but never thrown — localStorage remains the source of truth
 * for the UI; Supabase is the durable store.
 */
async function saveSnapshotToDB(userId: string, snapshot: MovementMembershipSnapshot): Promise<void> {
  if (!supabase || !userId) { return; }
  try {
    await supabase.from('movement_membership').upsert({
      user_id: userId,
      plus_active: snapshot.plusActive,
      commuter_pass_route_id: snapshot.commuterPassRouteId,
      movement_credits: snapshot.movementCredits,
      streak_days: snapshot.streakDays,
      daily_route_id: snapshot.dailyRouteId,
      loyalty_tier: snapshot.loyaltyTier,
      last_activity_date: snapshot.lastActivityDate,
    }, { onConflict: 'user_id' });
  } catch (err) {
    console.warn('[movementMembership] DB save failed:', err instanceof Error ? err.message : String(err));
  }
}

/**
 * Hydrates local membership state from Supabase on first load.
 * Call this once after the user signs in to sync cross-device state.
 */
export async function hydrateMovementMembership(userId: string): Promise<void> {
  const dbSnapshot = await loadSnapshotFromDB(userId);
  if (!dbSnapshot) { return; }
  // DB wins over localStorage (it may be newer from another device)
  writeSnapshot(dbSnapshot);
}

/** Write to localStorage AND schedule a Supabase upsert. userId optional — skipped when not signed in. */
function writeSnapshotWithSync(snapshot: MovementMembershipSnapshot, userId?: string | null): MovementMembershipSnapshot {
  writeSnapshot(snapshot);
  if (userId) {
    saveSnapshotToDB(userId, snapshot).catch(() => { /* logged inside */ });
  }
  return snapshot;
}
export function getMovementMembershipSnapshot() {
  const snapshot = readSnapshot();
  const corridor = snapshot.dailyRouteId
    ? getCorridorOpportunityById(snapshot.dailyRouteId)
    : getCorridorOpportunityById(DEFAULT_CORRIDOR_ID);

  return {
    ...snapshot,
    loyaltyTier: resolveTier(snapshot.movementCredits),
    dailyRoute: corridor,
    commuterPassRoute: snapshot.commuterPassRouteId
      ? getCorridorOpportunityById(snapshot.commuterPassRouteId)
      : null,
  };
}

export function activateWaselPlus(userId?: string | null) {
  const current = readSnapshot();
  const next = {
    ...current,
    plusActive: true,
    loyaltyTier: resolveTier(current.movementCredits),
  };
  return writeSnapshotWithSync(next, userId);
}

export function setWaselPlusActive(active: boolean, userId?: string | null) {
  const current = readSnapshot();
  const next = {
    ...current,
    plusActive: active,
    loyaltyTier: resolveTier(current.movementCredits),
  };
  return writeSnapshotWithSync(next, userId);
}

/**
 * Ends the active commuter pass. The pass and the daily route share an id, so
 * only the pass reference is cleared — the daily corridor stays as the user's
 * default route.
 */
export function cancelCommuterPass(userId?: string | null) {
  const current = readSnapshot();
  return writeSnapshotWithSync({ ...current, commuterPassRouteId: null }, userId);
}

export function startCommuterPass(routeId: string, userId?: string | null) {
  const current = readSnapshot();
  const streak = updateStreak(current.lastActivityDate);
  const credits = current.movementCredits + DEFAULT_POINTS.pass_started;
  const next: MovementMembershipSnapshot = {
    ...current,
    plusActive: true,
    commuterPassRouteId: routeId,
    dailyRouteId: routeId,
    movementCredits: credits,
    streakDays:
      streak.streakDays === 'increment'
        ? current.streakDays + 1
        : (streak.streakDays ?? current.streakDays),
    loyaltyTier: resolveTier(credits),
    lastActivityDate: streak.lastActivityDate,
  };
  return writeSnapshotWithSync(next, userId);
}

export function recordMovementActivity(
  activity: MovementActivityType,
  routeId?: string | null,
  points?: number,
  userId?: string | null,
) {
  const current = readSnapshot();
  const streak = updateStreak(current.lastActivityDate);
  const credits = current.movementCredits + Math.max(0, points ?? DEFAULT_POINTS[activity]);
  const next: MovementMembershipSnapshot = {
    ...current,
    movementCredits: credits,
    dailyRouteId: routeId ?? current.dailyRouteId ?? DEFAULT_CORRIDOR_ID,
    streakDays:
      streak.streakDays === 'increment'
        ? current.streakDays + 1
        : (streak.streakDays ?? current.streakDays),
    loyaltyTier: resolveTier(credits),
    lastActivityDate: streak.lastActivityDate,
  };
  return writeSnapshotWithSync(next, userId);
}

export function getMembershipCorridor(routeId?: string | null): CorridorOpportunity | null {
  if (!routeId) {return getCorridorOpportunityById(DEFAULT_CORRIDOR_ID);}
  return getCorridorOpportunityById(routeId);
}

// ── Referral code flow ────────────────────────────────────────────────────────

/**
 * Generates a referral code for the user (deterministic from their user ID).
 * Format: WSL-XXXXXXXX (8 uppercase alphanumeric chars).
 */
export function generateReferralCode(userId: string): string {
  const hash = userId.replace(/-/g, '').slice(0, 8).toUpperCase();
  return `WSL-${hash}`;
}

/**
 * Redeems a referral code and credits both the referrer and the new user.
 * Returns the number of credits awarded to this user.
 */
export async function redeemReferralCode(
  userId: string,
  referralCode: string,
): Promise<{ creditsAwarded: number; referrerCode: string }> {
  if (!supabase) { throw new Error('Referral redemption requires a Supabase connection.'); }
  // Normalize code
  const code = referralCode.trim().toUpperCase();
  if (!/^WSL-[A-Z0-9]{8}$/.test(code)) {
    throw new Error('Invalid referral code format. Codes look like WSL-XXXXXXXX.');
  }
  const { error } = await supabase.rpc('redeem_referral_code', {
    p_user_id: userId,
    p_referral_code: code,
  });
  if (error) { throw new Error(`Could not redeem referral code: ${error.message}`); }
  // Award credits locally
  // The RPC awards both participants atomically in Postgres. Update only this
  // device's snapshot here so a background upsert cannot overwrite those rows.
  recordMovementActivity('referral_unlocked', null, DEFAULT_POINTS.referral_unlocked);
  return { creditsAwarded: DEFAULT_POINTS.referral_unlocked, referrerCode: code };
}

// ── Credit expiry ─────────────────────────────────────────────────────────────

/**
 * Credits expire if no activity is recorded for 180 days.
 * This function checks last activity and zeroes expired credits,
 * then syncs the update. Call on app load after `hydrateMovementMembership`.
 */
export function expireStaleCredits(userId?: string | null): MovementMembershipSnapshot {
  const current = readSnapshot();
  if (!current.lastActivityDate) { return current; }
  const daysSince = Math.floor(
    (Date.now() - new Date(current.lastActivityDate).getTime()) / 86_400_000,
  );
  if (daysSince < 180) { return current; }
  const next = { ...current, movementCredits: 0, loyaltyTier: resolveTier(0) as LoyaltyTier };
  return writeSnapshotWithSync(next, userId);
}
