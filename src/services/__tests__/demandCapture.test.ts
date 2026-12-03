import { beforeEach, describe, expect, it, vi } from 'vitest';

const direct = vi.hoisted(() => ({
  createDirectDemandAlert: vi.fn(),
  getDirectDemandAlerts: vi.fn(),
}));
const growth = vi.hoisted(() => ({ trackGrowthEvent: vi.fn() }));

vi.mock('../directSupabase', () => direct);
vi.mock('../growthEngine', () => growth);

import {
  createDemandAlert,
  getDemandAlerts,
  getDemandStats,
  hydrateDemandAlerts,
} from '../demandCapture';

describe('demandCapture', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    direct.createDirectDemandAlert.mockResolvedValue({ id: 'remote-1' });
    direct.getDirectDemandAlerts.mockResolvedValue([]);
    growth.trackGrowthEvent.mockResolvedValue(undefined);
  });

  it('requires an authenticated owner before storing a private alert', () => {
    expect(() =>
      createDemandAlert({
        from: 'Amman',
        to: 'Aqaba',
        date: '2026-12-20',
        service: 'ride',
      }),
    ).toThrow('Sign in is required');
    expect(direct.createDirectDemandAlert).not.toHaveBeenCalled();
  });

  it('creates a user-scoped alert, clamps capacity, and syncs analytics', async () => {
    const alert = createDemandAlert({
      userId: 'user/1',
      from: 'Amman',
      to: 'Aqaba',
      date: '2026-12-20',
      service: 'ride',
      seatsOrSlots: 0,
    });

    expect(alert.seatsOrSlots).toBe(1);
    expect(alert.status).toBe('active');
    expect(JSON.parse(window.localStorage.getItem('wasel-demand-alerts:user%2F1') || '[]')).toHaveLength(1);
    expect(direct.createDirectDemandAlert).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user/1',
      from: 'Amman',
      to: 'Aqaba',
      seatsOrSlots: 1,
    }));
    expect(growth.trackGrowthEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: 'demand_alert_created',
      serviceType: 'ride',
    }));

    await vi.waitFor(() => {
      expect(getDemandAlerts('user/1')[0]?.backendId).toBe('remote-1');
    });
  });

  it('deduplicates active alerts for the same route, date, and service', () => {
    const input = {
      userId: 'user-1',
      from: 'Amman',
      to: 'Aqaba',
      date: '2026-12-20',
      service: 'bus' as const,
    };
    const first = createDemandAlert(input);
    const second = createDemandAlert(input);

    expect(second.id).toBe(first.id);
    expect(direct.createDirectDemandAlert).toHaveBeenCalledTimes(1);
  });

  it('isolates each account and reports only active service demand', () => {
    window.localStorage.setItem('wasel-demand-alerts', JSON.stringify([{ id: 'legacy' }]));
    window.localStorage.setItem('wasel-demand-alerts:user-1', JSON.stringify([
      { id: 'ride-1', from: 'Amman', to: 'Aqaba', date: '2026-12-20', service: 'ride', status: 'active', createdAt: '2026-12-01T00:00:00Z' },
      { id: 'bus-1', from: 'Amman', to: 'Irbid', date: '2026-12-20', service: 'bus', status: 'active', createdAt: '2026-12-02T00:00:00Z' },
      { id: 'package-1', from: 'Amman', to: 'Aqaba', date: '2026-12-20', service: 'package', status: 'matched', createdAt: '2026-12-03T00:00:00Z' },
    ]));
    window.localStorage.setItem('wasel-demand-alerts:user-2', JSON.stringify([
      { id: 'other', from: 'Irbid', to: 'Zarqa', date: '2026-12-20', service: 'ride', status: 'active', createdAt: '2026-12-04T00:00:00Z' },
    ]));

    expect(getDemandAlerts('user-1').map(item => item.id)).toEqual(['package-1', 'bus-1', 'ride-1']);
    expect(getDemandStats('user-1')).toEqual({ active: 2, rides: 1, buses: 1, packages: 0 });
    expect(getDemandAlerts('user-2')).toHaveLength(1);
    expect(window.localStorage.getItem('wasel-demand-alerts')).toBeNull();
  });

  it('merges remote rows and normalizes unsupported service and status values', async () => {
    window.localStorage.setItem('wasel-demand-alerts:user-1', JSON.stringify([
      { id: 'local-1', from: 'Amman', to: 'Aqaba', date: '2026-12-20', service: 'ride', status: 'active', createdAt: '2026-12-01T00:00:00Z' },
    ]));
    direct.getDirectDemandAlerts.mockResolvedValue([
      { id: 'remote-1', origin_city: 'Amman', destination_city: 'Aqaba', requested_date: '2026-12-20', service_type: 'ride', seats_or_slots: '3', status: 'matched', created_at: '2026-12-02T00:00:00Z' },
      { id: 'remote-2', origin_city: 'Irbid', destination_city: 'Zarqa', requested_date: '2026-12-21T00:00:00Z', service_type: 'unknown', seats_or_slots: 0, status: 'unknown', created_at: '2026-12-03T00:00:00Z' },
    ]);

    const alerts = await hydrateDemandAlerts('user-1');
    expect(alerts).toHaveLength(2);
    expect(alerts.find(item => item.id === 'remote-1')).toMatchObject({
      backendId: 'remote-1',
      service: 'ride',
      status: 'matched',
      seatsOrSlots: 3,
    });
    expect(alerts.find(item => item.id === 'remote-2')).toMatchObject({
      service: 'ride',
      status: 'active',
      seatsOrSlots: 1,
      date: '2026-12-21',
    });
  });

  it('falls back to local data when remote hydration fails', async () => {
    window.localStorage.setItem('wasel-demand-alerts:user-1', JSON.stringify([
      { id: 'local-1', from: 'Amman', to: 'Aqaba', date: '2026-12-20', service: 'package', status: 'active', createdAt: '2026-12-01T00:00:00Z' },
    ]));
    direct.getDirectDemandAlerts.mockRejectedValue(new Error('offline'));

    await expect(hydrateDemandAlerts('user-1')).resolves.toMatchObject([
      { id: 'local-1', service: 'package' },
    ]);
    await expect(hydrateDemandAlerts()).resolves.toEqual([]);
  });

  it('ignores malformed local JSON without crashing', () => {
    window.localStorage.setItem('wasel-demand-alerts:user-1', '{not-json');
    expect(getDemandAlerts('user-1')).toEqual([]);
    expect(getDemandStats('user-1')).toEqual({ active: 0, rides: 0, buses: 0, packages: 0 });
  });
});
