import { buildEdgeFunctionUrl } from '../utils/edgeFunctionConfig';
import { getSupabaseUrl } from '../utils/supabase/info';
import { getAuthDetails } from './core';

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

async function callMovementMembership(path: string, options: { method?: string; body?: Record<string, unknown> } = {}) {
  const context = await getAuthDetails();
  const supabaseUrl = getSupabaseUrl();
  const edgeUrl = buildEdgeFunctionUrl(supabaseUrl, undefined, `/movement-membership${path}`);

  const response = await fetch(edgeUrl, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${context.token}`,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP ${response.status}`);
  }

  return response.json();
}

export const movementMembershipAPI = {
  async getMembership(): Promise<{ membership: MovementMembershipSnapshot }> {
    return callMovementMembership('/');
  },

  async activatePlus(): Promise<{ membership: MovementMembershipSnapshot; activated: boolean }> {
    return callMovementMembership('/activate-plus', { method: 'POST' });
  },

  async cancelPlus(): Promise<{ membership: MovementMembershipSnapshot; cancelled: boolean }> {
    return callMovementMembership('/cancel-plus', { method: 'POST' });
  },

  async startPass(routeId: string): Promise<{ membership: MovementMembershipSnapshot; passStarted: boolean }> {
    return callMovementMembership('/start-pass', { method: 'POST', body: { routeId } });
  },

  async cancelPass(): Promise<{ membership: MovementMembershipSnapshot; passCancelled: boolean }> {
    return callMovementMembership('/cancel-pass', { method: 'POST' });
  },

  async recordActivity(activity: string, routeId?: string, points?: number): Promise<{ membership: MovementMembershipSnapshot; activityRecorded: boolean; pointsEarned: number }> {
    return callMovementMembership('/record-activity', { method: 'POST', body: { activity, routeId, points } });
  },
};