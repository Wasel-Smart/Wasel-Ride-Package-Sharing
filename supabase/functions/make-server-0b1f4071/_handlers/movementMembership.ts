import {
    json,
    authenticateRequest,
    consumeRateLimit,
} from './shared.ts';
import { guardUnverifiedMovementMutation } from './movementMembershipPolicy.ts';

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
    movementCredits: 0,
    streakDays: 0,
    dailyRouteId: 'amman-zarqa-corridor',
    loyaltyTier: 'starter',
    lastActivityDate: null,
    plusActivatedAt: null,
    plusCancelledAt: null,
};

// deno-lint-ignore no-explicit-any
async function getMembership(admin: any, userId: string): Promise<MovementMembershipSnapshot> {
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
    // deno-lint-ignore no-explicit-any
    admin: any,
    userId: string,
    patch: Partial<Pick<MovementMembershipSnapshot,
        'commuterPassRouteId' | 'streakDays' | 'dailyRouteId' | 'lastActivityDate'>>
): Promise<MovementMembershipSnapshot> {
    const dbPatch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
    };

    if (patch.commuterPassRouteId !== undefined) {dbPatch.commuter_pass_route_id = patch.commuterPassRouteId;}
    if (typeof patch.streakDays === 'number') {dbPatch.streak_days = patch.streakDays;}
    if (patch.dailyRouteId !== undefined) {dbPatch.daily_route_id = patch.dailyRouteId;}
    if (patch.lastActivityDate !== undefined) {dbPatch.last_activity_date = patch.lastActivityDate;}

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
    const unavailableMutation = guardUnverifiedMovementMutation(request.method, route);
    if (unavailableMutation) {return unavailableMutation;}

    // GET /movement-membership
    if (request.method === 'GET' && route === '/') {
        const snapshot = await getMembership(auth.admin, userId);
        return json({ membership: snapshot });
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

    return undefined;
}
