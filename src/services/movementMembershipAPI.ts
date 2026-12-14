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

  async cancelPass(): Promise<{ membership: MovementMembershipSnapshot; passCancelled: boolean }> {
    return callMovementMembership('/cancel-pass', { method: 'POST' });
  },
};
