import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const deps = vi.hoisted(() => ({
  createNotification: vi.fn(),
  getDemandAlerts: vi.fn(),
  getGrowthEventFeed: vi.fn(),
  buildRouteIntelligenceSnapshot: vi.fn(),
  getRideBookings: vi.fn(),
}));

vi.mock('../notifications.js', () => ({
  notificationsAPI: { createNotification: deps.createNotification },
}));
vi.mock('../demandCapture', () => ({ getDemandAlerts: deps.getDemandAlerts }));
vi.mock('../growthEngine', () => ({ getGrowthEventFeed: deps.getGrowthEventFeed }));
vi.mock('../routeDemandIntelligence', () => ({
  buildRouteIntelligenceSnapshot: deps.buildRouteIntelligenceSnapshot,
}));
vi.mock('../rideLifecycle', () => ({ getRideBookings: deps.getRideBookings }));

import {
  areRouteRemindersEqual,
  createReminderFromSuggestion,
  formatRouteReminderSchedule,
  getRecurringRouteSuggestions,
  getRouteReminderForCorridor,
  getRouteReminders,
  syncRouteReminders,
  upsertRouteReminder,
} from '../movementRetention';
import type { LiveCorridorSignal } from '../routeDemandIntelligence';

const signal = {
  id: 'amman-aqaba',
  label: 'Amman to Aqaba',
  from: 'Amman',
  to: 'Aqaba',
  activeDemandAlerts: 3,
  activeSupply: 1,
  forecastDemandScore: 82,
  routeOwnershipScore: 75,
  nextWaveWindow: 'Tomorrow morning',
  priceQuote: { finalPriceJod: 12 },
} as unknown as LiveCorridorSignal;

const snapshot = { allSignals: [signal], selectedSignal: signal };

describe('movementRetention', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    deps.createNotification.mockResolvedValue(undefined);
    deps.getDemandAlerts.mockReturnValue([]);
    deps.getGrowthEventFeed.mockReturnValue([]);
    deps.getRideBookings.mockReturnValue([]);
    deps.buildRouteIntelligenceSnapshot.mockReturnValue(snapshot);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads reminders in next-send order and resolves a corridor lookup', () => {
    const later = {
      id: 'later', corridorId: 'irbid-zarqa', label: 'Irbid to Zarqa',
      from: 'Irbid', to: 'Zarqa', frequency: 'daily', preferredTime: '08:00',
      nextReminderAt: '2026-12-08T08:00:00.000Z', enabled: true, createdAt: '2026-12-01T00:00:00.000Z',
    };
    const sooner = { ...later, id: 'sooner', corridorId: 'amman-aqaba', nextReminderAt: '2026-12-05T08:00:00.000Z' };
    window.localStorage.setItem('wasel-route-reminders', JSON.stringify([later, sooner]));

    expect(getRouteReminders().map(item => item.id)).toEqual(['sooner', 'later']);
    expect(getRouteReminderForCorridor('amman-aqaba')?.id).toBe('sooner');
    expect(getRouteReminderForCorridor('missing')).toBeNull();
  });

  it('recovers safely from malformed reminder storage', () => {
    window.localStorage.setItem('wasel-route-reminders', '{bad-json');
    expect(getRouteReminders()).toEqual([]);
    expect(getRouteReminderForCorridor('amman-aqaba')).toBeNull();
  });

  it('compares reminder preferences, schedule, and enabled state rather than only route identity', () => {
    const reminder = {
      id: 'r1', corridorId: 'amman-aqaba', label: 'Amman to Aqaba',
      from: 'Amman', to: 'Aqaba', frequency: 'daily' as const, preferredTime: '08:00',
      nextReminderAt: '2026-12-05T08:00:00.000Z', enabled: true, createdAt: '2026-12-01T00:00:00.000Z',
    };
    expect(areRouteRemindersEqual([reminder], [reminder])).toBe(true);
    expect(areRouteRemindersEqual([reminder], [{ ...reminder, preferredTime: '09:00' }])).toBe(false);
    expect(areRouteRemindersEqual([reminder], [{ ...reminder, frequency: 'weekly' }])).toBe(false);
    expect(areRouteRemindersEqual([reminder], [{ ...reminder, enabled: false }])).toBe(false);
    expect(areRouteRemindersEqual([reminder], [])).toBe(false);
    expect(areRouteRemindersEqual([], [])).toBe(true);
  });

  it('derives recurring suggestions from forward and reverse corridor activity', () => {
    deps.getGrowthEventFeed.mockReturnValue([
      { from: 'Amman', to: 'Aqaba', createdAt: '2026-12-01T08:00:00.000Z' },
      { from: 'Aqaba', to: 'Amman', createdAt: '2026-12-02T12:00:00.000Z' },
    ]);
    deps.getRideBookings.mockReturnValue([
      { from: 'Amman', to: 'Aqaba', createdAt: '2026-12-03T18:00:00.000Z' },
    ]);
    deps.getDemandAlerts.mockReturnValue([]);

    const [suggestion] = getRecurringRouteSuggestions(1, 'user-1');
    expect(suggestion).toMatchObject({
      corridorId: 'amman-aqaba',
      weeklyFrequency: 3,
      recommendedTime: '12:30',
      recommendedFrequency: 'weekdays',
    });
    expect(suggestion?.reason).toContain('Demand alerts are stacking up');
    expect(deps.buildRouteIntelligenceSnapshot).toHaveBeenCalledWith({ userId: 'user-1' });
  });

  it('uses daily suggestions when no route usage history exists', () => {
    const [suggestion] = getRecurringRouteSuggestions(4);
    expect(suggestion).toMatchObject({
      weeklyFrequency: 0,
      recommendedTime: '07:30',
      recommendedFrequency: 'daily',
    });
  });

  it('creates and updates a reminder while preserving its original creation time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T12:00:00.000Z'));
    const args = {
      corridorId: 'amman-aqaba',
      label: 'Amman to Aqaba',
      from: 'Amman',
      to: 'Aqaba',
      preferredTime: '11:00',
      frequency: 'weekdays' as const,
    };
    const first = upsertRouteReminder(args);
    expect(new Date(first.nextReminderAt).toISOString()).toBe('2026-12-06T11:00:00.000Z');
    const updated = upsertRouteReminder({ ...args, preferredTime: '15:30', frequency: 'weekly' });
    expect(updated.id).toBe(first.id);
    expect(updated.createdAt).toBe(first.createdAt);
    expect(updated.preferredTime).toBe('15:30');
    expect(getRouteReminders()).toHaveLength(1);
  });

  it('creates reminders from suggestions and formats each frequency', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T10:00:00.000Z'));
    const reminder = createReminderFromSuggestion({
      corridorId: 'amman-aqaba',
      label: 'Amman to Aqaba',
      from: 'Amman',
      to: 'Aqaba',
      confidenceScore: 80,
      weeklyFrequency: 3,
      reason: 'Strong corridor',
      recommendedTime: '12:30',
      recommendedFrequency: 'weekly',
      liveSignal: signal,
      priceQuote: signal.priceQuote,
    });
    expect(reminder.preferredTime).toBe('12:30');
    expect(formatRouteReminderSchedule(reminder)).toBe('Weekly at 12:30');
    expect(formatRouteReminderSchedule({ ...reminder, frequency: 'weekdays' })).toBe('Weekdays at 12:30');
    expect(formatRouteReminderSchedule({ ...reminder, frequency: 'daily' })).toBe('Daily at 12:30');
  });

  it('sends due reminders, skips disabled reminders, and schedules the next occurrence', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T12:00:00.000Z'));
    window.localStorage.setItem('wasel-route-reminders', JSON.stringify([
      {
        id: 'due', corridorId: 'amman-aqaba', label: 'Amman to Aqaba',
        from: 'Amman', to: 'Aqaba', frequency: 'daily', preferredTime: '07:30',
        nextReminderAt: '2026-12-03T07:30:00.000Z', enabled: true, createdAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'disabled', corridorId: 'irbid-zarqa', label: 'Irbid to Zarqa',
        from: 'Irbid', to: 'Zarqa', frequency: 'daily', preferredTime: '07:30',
        nextReminderAt: '2026-12-03T07:30:00.000Z', enabled: false, createdAt: '2026-12-01T00:00:00.000Z',
      },
    ]));

    await expect(syncRouteReminders({ id: 'user-1', email: 'user@example.com', phone: '+962790000000' })).resolves.toEqual(['due']);
    expect(deps.createNotification).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Route reminder: Amman to Aqaba',
      type: 'trip_updates',
      channels: ['in_app', 'push', 'email', 'sms'],
      contact: { email: 'user@example.com', phone: '+962790000000' },
    }));
    expect(getRouteReminders().find(item => item.id === 'due')?.lastSentAt).toBe('2026-12-03T12:00:00.000Z');
    expect(new Date(getRouteReminders().find(item => item.id === 'due')!.nextReminderAt).getTime())
      .toBeGreaterThan(Date.now());
  });

  it('does not send anything when no enabled reminder is due', async () => {
    window.localStorage.setItem('wasel-route-reminders', JSON.stringify([
      {
        id: 'future', corridorId: 'amman-aqaba', label: 'Amman to Aqaba',
        from: 'Amman', to: 'Aqaba', frequency: 'daily', preferredTime: '07:30',
        nextReminderAt: '2999-01-01T07:30:00.000Z', enabled: true, createdAt: '2026-12-01T00:00:00.000Z',
      },
    ]));
    await expect(syncRouteReminders()).resolves.toEqual([]);
    expect(deps.createNotification).not.toHaveBeenCalled();
  });
});
