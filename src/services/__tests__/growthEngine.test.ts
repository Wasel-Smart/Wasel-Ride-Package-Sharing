import { beforeEach, describe, expect, it, vi } from 'vitest';

const direct = vi.hoisted(() => ({
  getDirectGrowthAnalytics: vi.fn(),
  getDirectReferralSnapshot: vi.fn(),
  recordDirectGrowthEvent: vi.fn(),
  redeemDirectReferralCode: vi.fn(),
}));

vi.mock('../directSupabase', () => direct);

import {
  applyReferralCode,
  getCorridorDemandLeaders,
  getGrowthDashboard,
  getGrowthEventFeed,
  getReferralSnapshot,
  trackGrowthEvent,
} from '../growthEngine';

describe('growthEngine', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    direct.getDirectGrowthAnalytics.mockResolvedValue({
      funnel: { searched: 10, selected: 8, booked: 5, completed: 4 },
      serviceMix: { rides: 3, buses: 1, packages: 1, referrals: 2 },
      revenueJod: 25,
      activeDemand: 2,
      topCorridors: [],
    });
    direct.getDirectReferralSnapshot.mockResolvedValue({
      code: 'WASEL-123',
      invited: 2,
      converted: 1,
      pendingCredit: 3,
      earnedCredit: 5,
    });
    direct.recordDirectGrowthEvent.mockResolvedValue(undefined);
    direct.redeemDirectReferralCode.mockResolvedValue(undefined);
  });

  it('stores analytics in account-scoped local storage even if the backend is unavailable', async () => {
    direct.recordDirectGrowthEvent.mockRejectedValue(new Error('offline'));

    await trackGrowthEvent({
      userId: 'user/1',
      eventName: 'trip_search',
      funnelStage: 'searched',
      serviceType: 'ride',
      from: 'Amman',
      to: 'Aqaba',
      valueJod: 4.5,
    });

    expect(getGrowthEventFeed('user/1')).toHaveLength(1);
    expect(getGrowthEventFeed('user/1')[0]).toMatchObject({
      userId: 'user/1',
      eventName: 'trip_search',
      funnelStage: 'searched',
      valueJod: 4.5,
    });
    expect(getGrowthEventFeed('user-2')).toEqual([]);
    expect(window.localStorage.getItem('wasel-growth-events')).toBeNull();
  });

  it('sorts the event feed newest first and ignores records belonging to other users', () => {
    window.localStorage.setItem('wasel-growth-events:user-1', JSON.stringify([
      { userId: 'user-1', eventName: 'older', funnelStage: 'searched', serviceType: 'ride', createdAt: '2026-12-01T00:00:00Z' },
      { userId: 'user-2', eventName: 'foreign', funnelStage: 'booked', serviceType: 'package', createdAt: '2026-12-03T00:00:00Z' },
      { userId: 'user-1', eventName: 'newer', funnelStage: 'booked', serviceType: 'bus', createdAt: '2026-12-02T00:00:00Z' },
    ]));

    expect(getGrowthEventFeed('user-1').map(event => event.eventName)).toEqual(['newer', 'older']);
    expect(window.localStorage.getItem('wasel-growth-events')).toBeNull();
  });

  it('returns the remote referral snapshot and constructs a share URL', async () => {
    await expect(getReferralSnapshot({ id: 'user-1', name: 'Laith' })).resolves.toMatchObject({
      code: 'WASEL-123',
      invited: 2,
      shareUrl: expect.stringContaining('/app/auth?ref=WASEL-123'),
    });
    const cached = JSON.parse(window.localStorage.getItem('wasel-referral-snapshot') || '{}');
    expect(cached['user-1'].code).toBe('WASEL-123');
  });

  it('creates a deterministic local referral fallback and reuses it offline', async () => {
    direct.getDirectReferralSnapshot.mockRejectedValue(new Error('offline'));

    const first = await getReferralSnapshot({ id: 'user-2', name: 'Laith Nassar' });
    const second = await getReferralSnapshot({ id: 'user-2', name: 'Different Name' });

    expect(first?.code).toBe('WASEL-LAITHN');
    expect(second?.code).toBe(first?.code);
    expect(first?.shareUrl).toContain('/app/auth?ref=WASEL-LAITHN');
    await expect(getReferralSnapshot(null)).resolves.toBeNull();
  });

  it('requires a user and a non-empty code before referral redemption', async () => {
    await expect(applyReferralCode(null, 'WASEL-123')).rejects.toThrow('Sign in');
    await expect(applyReferralCode({ id: 'user-1' }, '  ')).rejects.toThrow('Enter a referral code');
    expect(direct.redeemDirectReferralCode).not.toHaveBeenCalled();
  });

  it('normalizes referral codes and records a redemption funnel event', async () => {
    const result = await applyReferralCode({ id: 'user-1', name: 'Driver' }, '  wasel-abc  ');

    expect(direct.redeemDirectReferralCode).toHaveBeenCalledWith('user-1', 'WASEL-ABC');
    expect(direct.recordDirectGrowthEvent).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-1',
      eventName: 'referral_attempted',
      funnelStage: 'redeemed',
      serviceType: 'referral',
    }));
    expect(result?.code).toBe('WASEL-123');
  });

  it('returns an empty dashboard for an empty user ID and the remote dashboard otherwise', async () => {
    await expect(getGrowthDashboard('')).resolves.toMatchObject({
      funnel: { searched: 0, selected: 0, booked: 0, completed: 0 },
      revenueJod: 0,
      activeDemand: 0,
    });
    await expect(getGrowthDashboard('user-1')).resolves.toMatchObject({
      funnel: { searched: 10, selected: 8, booked: 5, completed: 4 },
      revenueJod: 25,
    });
  });

  it('builds a scoped local dashboard when analytics API fails', async () => {
    direct.getDirectGrowthAnalytics.mockRejectedValue(new Error('offline'));
    await trackGrowthEvent({
      userId: 'user-1',
      eventName: 'search',
      funnelStage: 'searched',
      serviceType: 'ride',
      from: 'Amman',
      to: 'Aqaba',
      valueJod: 2,
    });
    await trackGrowthEvent({
      userId: 'user-1',
      eventName: 'booking',
      funnelStage: 'booked',
      serviceType: 'package',
      from: 'Amman',
      to: 'Aqaba',
      valueJod: 5,
    });
    window.localStorage.setItem('wasel-demand-alerts:user-1', JSON.stringify([
      { from: 'Amman', to: 'Aqaba', status: 'active', service: 'bus' },
      { from: 'Irbid', to: 'Zarqa', status: 'expired', service: 'ride' },
    ]));

    await expect(getGrowthDashboard('user-1')).resolves.toMatchObject({
      funnel: { searched: 1, booked: 1 },
      serviceMix: { rides: 1, packages: 1 },
      revenueJod: 7,
      activeDemand: 0,
      topCorridors: [expect.objectContaining({ corridor: 'Amman to Aqaba', demand: 0, conversions: 1 })],
    });
  });

  it('aggregates active corridor demand by service and respects the result limit', () => {
    window.localStorage.setItem('wasel-demand-alerts:user-1', JSON.stringify([
      { from: 'Amman', to: 'Aqaba', status: 'active', service: 'ride' },
      { from: 'Amman', to: 'Aqaba', status: 'active', service: 'ride' },
      { from: 'Irbid', to: 'Zarqa', status: 'active', service: 'bus' },
      { from: 'Amman', to: 'Irbid', status: 'expired', service: 'package' },
    ]));

    expect(getCorridorDemandLeaders(1, 'user-1')).toEqual([
      { corridor: 'Amman to Aqaba', active: 2, serviceLabel: 'Ride demand' },
    ]);
    expect(getCorridorDemandLeaders(3)).toEqual([]);
  });
});
