import {
    json,
    authenticateRequest,
    consumeRateLimit,
    sanitizePlainText,
} from './shared.ts';
import { resolveAccessRole, hasPermission } from '../_shared/rbac.ts';

export interface MovementMembershipSnapshot {
    plusActive: boolean;
    commuterPassRouteId: string | null;
    movementCredits: number;
    streakDays: number;
    dailyRouteId: string | null;
    loyaltyTier: 'starter' | 'dense' | 'network' | 'infrastructure';
    lastActivityDate: string | null;
    plusActivatedAt: string | null;
    plusCancelledAt: string | null;
}

const DEFAULT_SNAPSHOT: MovementMembershipSnapshot = {
    plusActive: false,
    commuterPassRouteId: null,
    movementCredits: 120,
    streakDays: 3,
    dailyRouteId: 'amman-zarqa-corridor',
    loyaltyTier: 'starter',
    lastActivityDate: null,
    plusActivatedAt: null,
    plusCancelledAt: null,
};

const POINTS = {
    ride_booked: 24,
    route_published: 34,
    package_created: 18,
    pass_started: 45,
    referral_unlocked: 30,
} as const;

function resolveTier(credits: number): 'starter' | 'dense' | 'network' | 'infrastructure' {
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

async function getMembership(admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>, userId: string): Promise<MovementMembershipSnapshot> {
    const { data, error } = await admin
        .from('movement_membership')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

    if (error) {
        console.error('[movement-membership] get error:', error.message);
        return DEFAULT_SNAPSHOT;
    }

    if (!data) {
        return DEFAULT_SNAPSHOT;
    }

    return {
        plusActive: data.plus_active ?? false,
        commuterPassRouteId: data.commuter_pass_route_id ?? null,
        movementCredits: data.movement_credits ?? 0,
        streakDays: data.streak_days ?? 0,
        dailyRouteId: data.daily_route_id ?? 'amman-zarqa-corridor',
        loyaltyTier: (data.loyalty_tier as MovementMembershipSnapshot['loyaltyTier']) ?? 'starter',
        lastActivityDate: data.last_activity_date ?? null,
        plusActivatedAt: data.plus_activated_at ?? null,
        plusCancelledAt: data.plus_cancelled_at ?? null,
    };
}

async function upsertMembership(
    admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
    userId: string,
    patch: Partial<MovementMembershipSnapshot>
): Promise<MovementMembershipSnapshot> {
    const dbPatch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
    };

    if (patch.plusActive !== undefined) {dbPatch.plus_active = patch.plusActive;}
    if (patch.commuterPassRouteId !== undefined) {dbPatch.commuter_pass_route_id = patch.commuterPassRouteId;}
    if (patch.movementCredits !== undefined) {dbPatch.movement_credits = patch.movementCredits;}
    if (patch.streakDays !== undefined && patch.streakDays !== 'increment') {dbPatch.streak_days = patch.streakDays;}
    if (patch.dailyRouteId !== undefined) {dbPatch.daily_route_id = patch.dailyRouteId;}
    if (patch.loyaltyTier !== undefined) {dbPatch.loyalty_tier = patch.loyaltyTier;}
    if (patch.lastActivityDate !== undefined) {dbPatch.last_activity_date = patch.lastActivityDate;}
    if (patch.plusActivatedAt !== undefined) {dbPatch.plus_activated_at = patch.plusActivatedAt;}
    if (patch.plusCancelledAt !== undefined) {dbPatch.plus_cancelled_at = patch.plusCancelledAt;}

    const { data, error } = await admin
        .from('movement_membership')
        .upsert({ user_id: userId, ...dbPatch }, { onConflict: 'user_id' })
        .select('*')
        .single();

    if (error) {
        console.error('[movement-membership] upsert error:', error.message);
        throw new Error('Unable to save membership');
    }

    return {
        plusActive: data.plus_active ?? false,
        commuterPassRouteId: data.commuter_pass_route_id ?? null,
        movementCredits: data.movement_credits ?? 0,
        streakDays: data.streak_days ?? 0,
        dailyRouteId: data.daily_route_id ?? 'amman-zarqa-corridor',
        loyaltyTier: (data.loyalty_tier as MovementMembershipSnapshot['loyaltyTier']) ?? 'starter',
        lastActivityDate: data.last_activity_date ?? null,
        plusActivatedAt: data.plus_activated_at ?? null,
        plusCancelledAt: data.plus_cancelled_at ?? null,
    };
}

export async function handleMovementMembershipRequest(request: Request, path: string) {
    const auth = await authenticateRequest(request);
    if ('error' in auth) {return auth.error;}

    const route = path.replace(/^\/movement-membership/, '') || '/';
    const userId = auth.canonicalUser.id;

    // GET /movement-membership
    if (request.method === 'GET' && route === '/') {
        const snapshot = await getMembership(auth.admin, userId);
        return json({ membership: snapshot });
    }

    // POST /movement-membership/activate-plus
    if (request.method === 'POST' && route === '/activate-plus') {
        const limited = await consumeRateLimit(auth.admin, `movement-plus-activate:${userId}`, 5, { windowSeconds: 3600, failClosed: true });
        if (limited) {return limited;}

        const snapshot = await getMembership(auth.admin, userId);
        const updated = await upsertMembership(auth.admin, userId, {
            plusActive: true,
            plusActivatedAt: new Date().toISOString(),
            loyaltyTier: resolveTier(snapshot.movementCredits),
        });

        // Record activity for streak
        const streak = updateStreak(snapshot.lastActivityDate);
        if (streak.streakDays !== null) {
            await upsertMembership(auth.admin, userId, {
                streakDays: streak.streakDays === 'increment' ? snapshot.streakDays + 1 : streak.streakDays,
                lastActivityDate: streak.lastActivityDate,
            });
        }

        return json({ membership: updated, activated: true }, 200);
    }

    // POST /movement-membership/cancel-plus
    if (request.method === 'POST' && route === '/cancel-plus') {
        const limited = await consumeRateLimit(auth.admin, `movement-plus-cancel:${userId}`, 5, { windowSeconds: 3600, failClosed: true });
        if (limited) {return limited;}

        const updated = await upsertMembership(auth.admin, userId, {
            plusActive: false,
            plusCancelledAt: new Date().toISOString(),
        });

        return json({ membership: updated, cancelled: true }, 200);
    }

    // POST /movement-membership/start-pass
    if (request.method === 'POST' && route === '/start-pass') {
        const limited = await consumeRateLimit(auth.admin, `movement-pass-start:${userId}`, 5, { windowSeconds: 3600, failClosed: true });
        if (limited) {return limited;}

        const body = await request.json().catch(() => ({})) as Record<string, unknown>;
        const routeId = sanitizePlainText(body.routeId ?? '', 100);
        if (!routeId) {
            return json({ error: 'routeId is required' }, 400);
        }

        const snapshot = await getMembership(auth.admin, userId);
        const streak = updateStreak(snapshot.lastActivityDate);
        const credits = snapshot.movementCredits + POINTS.pass_started;

        const updated = await upsertMembership(auth.admin, userId, {
            plusActive: true,
            commuterPassRouteId: routeId,
            dailyRouteId: routeId,
            movementCredits: credits,
            streakDays: streak.streakDays === 'increment' ? snapshot.streakDays + 1 : (streak.streakDays ?? snapshot.streakDays),
            loyaltyTier: resolveTier(credits),
            lastActivityDate: streak.lastActivityDate,
        });

        return json({ membership: updated, passStarted: true }, 200);
    }

    // POST /movement-membership/cancel-pass
    if (request.method === 'POST' && route === '/cancel-pass') {
        const limited = await consumeRateLimit(auth.admin, `movement-pass-cancel:${userId}`, 5, { windowSeconds: 3600, failClosed: true });
        if (limited) {return limited;}

        const updated = await upsertMembership(auth.admin, userId, {
            commuterPassRouteId: null,
        });

        return json({ membership: updated, passCancelled: true }, 200);
    }

    // POST /movement-membership/record-activity
    if (request.method === 'POST' && route === '/record-activity') {
        const limited = await consumeRateLimit(auth.admin, `movement-activity:${userId}`, 20, { windowSeconds: 3600, failClosed: true });
        if (limited) {return limited;}

        const body = await request.json().catch(() => ({})) as Record<string, unknown>;
        const activity = String(body.activity ?? '');
        const routeId = body.routeId ? sanitizePlainText(body.routeId, 100) : null;
        const points = typeof body.points === 'number' ? Math.max(0, body.points) : null;

        if (!activity) {
            return json({ error: 'activity is required' }, 400);
        }

        const snapshot = await getMembership(auth.admin, userId);
        const streak = updateStreak(snapshot.lastActivityDate);
        const earnedPoints = points ?? POINTS[activity as keyof typeof POINTS] ?? 0;
        const credits = snapshot.movementCredits + earnedPoints;

        const updated = await upsertMembership(auth.admin, userId, {
            movementCredits: credits,
            dailyRouteId: routeId ?? snapshot.dailyRouteId ?? 'amman-zarqa-corridor',
            streakDays: streak.streakDays === 'increment' ? snapshot.streakDays + 1 : (streak.streakDays ?? snapshot.streakDays),
            loyaltyTier: resolveTier(credits),
            lastActivityDate: streak.lastActivityDate,
        });

        return json({ membership: updated, activityRecorded: true, pointsEarned: earnedPoints }, 200);
    }

    return undefined;
}