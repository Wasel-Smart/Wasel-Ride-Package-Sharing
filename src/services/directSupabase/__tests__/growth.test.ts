import { beforeEach, describe, expect, it, vi } from 'vitest';

const helpers = vi.hoisted(() => ({
  getDb: vi.fn(),
  toNumber: vi.fn((value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback),
}));
const userContext = vi.hoisted(() => ({ buildUserContext: vi.fn() }));

vi.mock('../helpers.js', () => helpers);
vi.mock('../userContext', () => userContext);

import {
  createDirectDemandAlert,
  getDirectDemandAlerts,
  getDirectGrowthAnalytics,
  recordDirectGrowthEvent,
} from '../growth';

function makeQuery(result: { data?: unknown; error?: unknown }) {
  const calls: Array<[string, unknown[]]> = [];
  const query: Record<string, unknown> = { calls };
  for (const method of ['insert', 'select', 'order', 'limit', 'eq']) {
    query[method] = vi.fn((...args: unknown[]) => {
      calls.push([method, args]);
      return query;
    });
  }
  query.maybeSingle = vi.fn(() => Promise.resolve(result));
  query.single = vi.fn(() => Promise.resolve(result));
  query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return query as unknown as {
    calls: Array<[string, unknown[]]>;
    maybeSingle: ReturnType<typeof vi.fn>;
    single: ReturnType<typeof vi.fn>;
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => unknown;
    [key: string]: unknown;
  };
}

function makeDb(results: Array<{ data?: unknown; error?: unknown }>) {
  const from = vi.fn(() => makeQuery(results.shift() ?? { data: [], error: null }));
  return { from };
}

const context = {
  authUserId: 'auth-user-1',
  user: { id: 'canonical-user-1' },
  wallet: null,
  verification: null,
  driver: null,
};

describe('directSupabase growth and demand queries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userContext.buildUserContext.mockResolvedValue(context);
  });

  it('records authenticated and anonymous growth events with safe defaults', async () => {
    const row = { id: 'event-1', event_name: 'trip_search' };
    const query = makeQuery({ data: row, error: null });
    helpers.getDb.mockReturnValue({ from: vi.fn(() => query) } as never);

    await expect(recordDirectGrowthEvent({
      userId: 'user-1',
      eventName: 'trip_search',
      funnelStage: 'searched',
      serviceType: 'ride',
      from: 'Amman',
      to: 'Aqaba',
    })).resolves.toEqual(row);
    expect(query.calls.find(([method]) => method === 'insert')?.[1][0]).toMatchObject({
      user_id: 'canonical-user-1',
      event_name: 'trip_search',
      route_from: 'Amman',
      route_to: 'Aqaba',
      monetary_value_jod: 0,
      metadata: null,
    });

    userContext.buildUserContext.mockRejectedValue(new Error('no user context'));
    const anonymous = makeQuery({ data: null, error: null });
    helpers.getDb.mockReturnValue({ from: vi.fn(() => anonymous) } as never);
    await expect(recordDirectGrowthEvent({
      eventName: 'view',
      funnelStage: 'searched',
      serviceType: 'bus',
      valueJod: 2,
      metadata: { source: 'home' },
    })).resolves.toBeNull();
    expect(anonymous.calls.find(([method]) => method === 'insert')?.[1][0]).toMatchObject({
      user_id: null,
      monetary_value_jod: 2,
      metadata: { source: 'home' },
    });
  });

  it('rejects demand-alert writes without an authenticated user scope', async () => {
    await expect(createDirectDemandAlert({
      from: 'Amman', to: 'Aqaba', date: '2026-12-20', service: 'ride', seatsOrSlots: 1,
    })).rejects.toThrow('signed-in user');
    userContext.buildUserContext.mockResolvedValue(null);
    await expect(createDirectDemandAlert({
      from: 'Amman', to: 'Aqaba', date: '2026-12-20', service: 'ride', seatsOrSlots: 1, userId: 'user-1',
    })).rejects.toThrow('Unable to resolve');
    expect(helpers.getDb).not.toHaveBeenCalled();
  });

  it('creates a user-scoped demand alert and reads alerts newest first', async () => {
    const created = { id: 'alert-1', status: 'active' };
    const insertQuery = makeQuery({ data: created, error: null });
    const readQuery = makeQuery({ data: [created], error: null });
    const db = { from: vi.fn().mockReturnValueOnce(insertQuery).mockReturnValueOnce(readQuery) };
    helpers.getDb.mockReturnValue(db as never);

    await expect(createDirectDemandAlert({
      from: 'Amman', to: 'Aqaba', date: '2026-12-20', service: 'package', seatsOrSlots: 2, userId: 'user-1',
    })).resolves.toEqual(created);
    expect(insertQuery.calls.find(([method]) => method === 'insert')?.[1][0]).toMatchObject({
      user_id: 'canonical-user-1',
      origin_city: 'Amman',
      destination_city: 'Aqaba',
      service_type: 'package',
      seats_or_slots: 2,
      status: 'active',
    });

    await expect(getDirectDemandAlerts('user-1')).resolves.toEqual([created]);
    expect(readQuery.calls).toEqual(expect.arrayContaining([
      ['order', ['created_at', { ascending: false }]],
      ['limit', [100]],
      ['eq', ['user_id', 'canonical-user-1']],
    ]));
  });

  it('rejects unscoped demand-alert reads and propagates database errors', async () => {
    await expect(getDirectDemandAlerts()).rejects.toThrow('signed-in user');
    const failure = makeQuery({ data: null, error: new Error('read failed') });
    helpers.getDb.mockReturnValue({ from: vi.fn(() => failure) } as never);
    await expect(getDirectDemandAlerts('user-1')).rejects.toThrow('read failed');
  });

  it('aggregates funnel, service mix, revenue, active demand, and corridor performance', async () => {
    const events = [
      { funnel_stage: 'searched', service_type: 'ride', route_from: 'Amman', route_to: 'Aqaba', monetary_value_jod: '2' },
      { funnel_stage: 'booked', service_type: 'package', route_from: 'Amman', route_to: 'Aqaba', monetary_value_jod: 5 },
      { funnel_stage: 'completed', service_type: 'referral', route_from: null, route_to: null, monetary_value_jod: 3 },
      { funnel_stage: 'selected', service_type: 'bus', route_from: 'Irbid', route_to: 'Zarqa', monetary_value_jod: null },
    ];
    const alerts = [
      { origin_city: 'Amman', destination_city: 'Aqaba', status: 'active' },
      { origin_city: 'Amman', destination_city: 'Aqaba', status: 'expired' },
    ];
    const db = { from: vi.fn()
      .mockReturnValueOnce(makeQuery({ data: events, error: null }))
      .mockReturnValueOnce(makeQuery({ data: alerts, error: null })) };
    helpers.getDb.mockReturnValue(db as never);

    await expect(getDirectGrowthAnalytics('user-1')).resolves.toEqual({
      funnel: { searched: 1, selected: 1, booked: 1, completed: 1 },
      serviceMix: { rides: 1, buses: 1, packages: 1, referrals: 1 },
      revenueJod: 10,
      activeDemand: 1,
      topCorridors: [
        { corridor: 'Amman to Aqaba', demand: 2, conversions: 1 },
        { corridor: 'Irbid to Zarqa', demand: 0, conversions: 0 },
      ],
    });
  });

  it('rejects analytics without user scope and propagates query failures', async () => {
    await expect(getDirectGrowthAnalytics('')).rejects.toThrow('signed-in user');
    const failure = makeQuery({ data: null, error: new Error('analytics failed') });
    helpers.getDb.mockReturnValue({ from: vi.fn(() => failure) } as never);
    await expect(getDirectGrowthAnalytics('user-1')).rejects.toThrow('analytics failed');
  });
});
