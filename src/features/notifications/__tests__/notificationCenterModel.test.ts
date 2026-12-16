import { describe, it, expect } from 'vitest';
import {
  getNotificationCategory,
  matchesNotificationFilter,
  matchesNotificationSearch,
  buildNotificationSections,
  getNotificationSummary,
} from '../notificationCenterModel';
import type { Notification } from '../../../hooks/useNotifications';

function makeNotification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: 'n1',
    user_id: 'user-1',
    type: 'system',
    title: 'Test',
    message: 'Test message',
    read: false,
    created_at: new Date().toISOString(),
    priority: 'medium',
    ...overrides,
  };
}

describe('getNotificationCategory', () => {
  it('categorises ride notifications', () => {
    expect(getNotificationCategory(makeNotification({ type: 'trip', title: 'Your ride is confirmed' }))).toBe('rides');
  });
  it('categorises wallet notifications', () => {
    expect(getNotificationCategory(makeNotification({ title: 'Payment received', message: 'wallet credited' }))).toBe('wallet');
  });
  it('categorises trust notifications', () => {
    expect(getNotificationCategory(makeNotification({ title: 'Verification required', message: '' }))).toBe('trust');
  });
  it('falls back to system for unknown type', () => {
    expect(getNotificationCategory(makeNotification({ title: 'Hello', message: 'World', type: 'system' }))).toBe('system');
  });
});

describe('matchesNotificationSearch', () => {
  it('matches on title', () => {
    expect(matchesNotificationSearch(makeNotification({ title: 'Ride cancelled' }), 'ride')).toBe(true);
  });
  it('matches on message', () => {
    expect(matchesNotificationSearch(makeNotification({ message: 'Your booking is pending' }), 'booking')).toBe(true);
  });
  it('is case-insensitive', () => {
    expect(matchesNotificationSearch(makeNotification({ title: 'PAYMENT' }), 'payment')).toBe(true);
  });
  it('returns false when no match', () => {
    expect(matchesNotificationSearch(makeNotification({ title: 'Hello', message: 'World' }), 'zzznomatch')).toBe(false);
  });
  it('returns true for empty query', () => {
    expect(matchesNotificationSearch(makeNotification(), '')).toBe(true);
  });
});

describe('matchesNotificationFilter', () => {
  const archivedIds = new Set(['archived']);

  it('filters unread notifications and excludes archived items from normal views', () => {
    expect(matchesNotificationFilter({ notification: makeNotification(), filter: 'unread', archivedIds })).toBe(true);
    expect(matchesNotificationFilter({ notification: makeNotification({ id: 'archived' }), filter: 'all', archivedIds })).toBe(false);
  });

  it('shows archived notifications only in the archived view', () => {
    const archived = makeNotification({ id: 'archived', read: true });
    expect(matchesNotificationFilter({ notification: archived, filter: 'archived', archivedIds })).toBe(true);
    expect(matchesNotificationFilter({ notification: archived, filter: 'unread', archivedIds })).toBe(false);
  });

  it('matches urgent and category filters', () => {
    expect(matchesNotificationFilter({ notification: makeNotification({ priority: 'high' }), filter: 'urgent', archivedIds })).toBe(true);
    expect(matchesNotificationFilter({ notification: makeNotification({ type: 'trip' }), filter: 'rides', archivedIds })).toBe(true);
  });
});

describe('buildNotificationSections', () => {
  const now = new Date('2026-12-16T10:00:00Z');
  const labels = { today: 'Today', week: 'This week', earlier: 'Earlier' };

  it('puts a notification from today into the today bucket', () => {
    const n = makeNotification({ created_at: '2026-12-16T08:00:00Z' });
    const sections = buildNotificationSections([n], now, labels);
    expect(sections).toHaveLength(1);
    expect(sections[0]?.key).toBe('today');
    expect(sections[0]?.items).toHaveLength(1);
  });

  it('puts a notification from 3 days ago into the week bucket', () => {
    const n = makeNotification({ created_at: '2026-12-13T08:00:00Z' });
    const sections = buildNotificationSections([n], now, labels);
    expect(sections).toHaveLength(1);
    expect(sections[0]?.key).toBe('week');
  });

  it('puts a notification from 10 days ago into the earlier bucket', () => {
    const n = makeNotification({ created_at: '2026-12-06T08:00:00Z' });
    const sections = buildNotificationSections([n], now, labels);
    expect(sections).toHaveLength(1);
    expect(sections[0]?.key).toBe('earlier');
  });

  it('filters out empty sections', () => {
    const sections = buildNotificationSections([], now, labels);
    expect(sections).toHaveLength(0);
  });
});

describe('getNotificationSummary', () => {
  it('counts unread notifications', () => {
    const notifications = [
      makeNotification({ id: '1', read: false }),
      makeNotification({ id: '2', read: true }),
      makeNotification({ id: '3', read: false }),
    ];
    const summary = getNotificationSummary(notifications, new Set());
    expect(summary.unread).toBe(2);
    expect(summary.total).toBe(3);
  });

  it('excludes archived notifications', () => {
    const notifications = [
      makeNotification({ id: '1', read: false }),
      makeNotification({ id: '2', read: false }),
    ];
    const summary = getNotificationSummary(notifications, new Set(['1']));
    expect(summary.total).toBe(1);
    expect(summary.archived).toBe(1);
  });

  it('counts urgent notifications', () => {
    const notifications = [
      makeNotification({ id: '1', priority: 'urgent' }),
      makeNotification({ id: '2', priority: 'medium' }),
      makeNotification({ id: '3', priority: 'high' }),
    ];
    const summary = getNotificationSummary(notifications, new Set());
    expect(summary.urgent).toBe(2);
  });
});
