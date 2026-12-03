import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const direct = vi.hoisted(() => ({
  createDirectSupportTicket: vi.fn(),
  getDirectSupportTickets: vi.fn(),
  updateDirectSupportTicketStatus: vi.fn(),
}));

vi.mock('../../src/services/directSupabase', () => direct);

import {
  createSupportTicket,
  getSupportTickets,
  getSupportTicketsForRelatedId,
  updateSupportTicketStatus,
  type SupportTicket,
} from '../../src/services/supportInbox';

const LEGACY_KEY = 'wasel-support-tickets';
const scopedKey = (userId: string) => `${LEGACY_KEY}:${userId}`;

function seedTicket(overrides: Partial<SupportTicket> = {}): SupportTicket {
  return {
    id: 'ticket-1',
    topic: 'general',
    subject: 'Existing ticket',
    detail: 'Existing detail',
    status: 'open',
    priority: 'low',
    channel: 'in_app',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    history: [{
      id: 'event-1',
      status: 'open',
      note: 'Created',
      createdAt: '2026-01-01T10:00:00.000Z',
    }],
    ...overrides,
  };
}

function store(key: string, value: unknown) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

function read<T>(key: string): T {
  return JSON.parse(window.localStorage.getItem(key) ?? 'null') as T;
}

beforeEach(() => {
  window.localStorage.clear();
  direct.createDirectSupportTicket.mockReset();
  direct.getDirectSupportTickets.mockReset();
  direct.updateDirectSupportTicketStatus.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('support inbox persistence and mapping', () => {
  it('returns an empty guest inbox without making a remote request', async () => {
    await expect(getSupportTickets()).resolves.toEqual([]);
    expect(direct.getDirectSupportTickets).not.toHaveBeenCalled();
  });

  it('reads the legacy local key and sorts tickets by most recently updated', async () => {
    store(LEGACY_KEY, [
      seedTicket({ id: 'older', updatedAt: '2026-01-01T10:00:00.000Z' }),
      seedTicket({ id: 'newer', updatedAt: '2026-01-03T10:00:00.000Z' }),
    ]);

    const tickets = await getSupportTickets();

    expect(tickets.map(ticket => ticket.id)).toEqual(['newer', 'older']);
  });

  it('ignores malformed local JSON and non-array values', async () => {
    window.localStorage.setItem(LEGACY_KEY, '{bad json');
    await expect(getSupportTickets()).resolves.toEqual([]);

    store(LEGACY_KEY, { ticket: 'not-an-array' });
    await expect(getSupportTickets()).resolves.toEqual([]);
  });

  it('loads authenticated tickets, maps their events, and caches the remote result', async () => {
    direct.getDirectSupportTickets.mockResolvedValue({
      tickets: [{
        id: 'remote-1',
        topic: 'payment',
        subject: '  Payment issue  ',
        detail: '  Charge not visible  ',
        related_id: 'booking-1',
        route_label: 'Amman to Aqaba',
        status: 'investigating',
        priority: 'urgent',
        channel: 'operations',
        resolution_summary: 'Checking settlement',
        created_at: '2026-02-01T10:00:00.000Z',
        updated_at: '2026-02-02T10:00:00.000Z',
      }],
      events: [{
        id: 'event-remote-1',
        ticket_id: 'remote-1',
        status: 'investigating',
        note: '  Assigned to operations  ',
        created_at: '2026-02-01T11:00:00.000Z',
      }],
    });

    const tickets = await getSupportTickets('user-1');

    expect(direct.getDirectSupportTickets).toHaveBeenCalledWith('user-1');
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({
      id: 'remote-1',
      topic: 'payment',
      subject: 'Payment issue',
      detail: 'Charge not visible',
      relatedId: 'booking-1',
      routeLabel: 'Amman to Aqaba',
      status: 'investigating',
      priority: 'urgent',
      channel: 'operations',
      resolutionSummary: 'Checking settlement',
    });
    expect(tickets[0]!.history).toEqual([{
      id: 'event-remote-1',
      status: 'investigating',
      note: 'Assigned to operations',
      createdAt: '2026-02-01T11:00:00.000Z',
    }]);
    expect(read<SupportTicket[]>(scopedKey('user-1'))).toEqual(tickets);
  });

  it('falls back to the scoped local inbox when the remote read fails', async () => {
    const local = seedTicket({ id: 'cached-ticket' });
    store(scopedKey('user-1'), [local]);
    direct.getDirectSupportTickets.mockRejectedValue(new Error('offline'));

    await expect(getSupportTickets('user-1')).resolves.toEqual([local]);
  });

  it('normalizes unknown remote fields and supplies a default event', async () => {
    direct.getDirectSupportTickets.mockResolvedValue({
      tickets: [{
        id: 'remote-unknown',
        topic: 'not-a-topic',
        subject: ' ',
        detail: null,
        status: 'not-a-status',
        priority: 'not-a-priority',
        channel: 'not-a-channel',
        created_at: '2026-02-03T10:00:00.000Z',
      }],
      events: [
        { id: 'orphan', ticket_id: '', status: 'closed', note: 'orphan event' },
      ],
    });

    const ticket = (await getSupportTickets('user-2'))[0]!;

    expect(ticket).toMatchObject({
      id: 'remote-unknown',
      topic: 'general',
      subject: 'Support request',
      detail: '',
      status: 'open',
      priority: 'low',
      channel: 'in_app',
    });
    expect(ticket.history).toHaveLength(1);
    expect(ticket.history[0]!.note).toBe('Support ticket created and waiting for review.');
  });

  it('returns no related tickets when the related ID is absent', async () => {
    await expect(getSupportTicketsForRelatedId('user-1')).resolves.toEqual([]);
    expect(direct.getDirectSupportTickets).not.toHaveBeenCalled();
  });

  it('filters tickets by related ID', async () => {
    store(LEGACY_KEY, [
      seedTicket({ id: 'ride', relatedId: 'ride-1' }),
      seedTicket({ id: 'booking', relatedId: 'booking-1' }),
    ]);

    const tickets = await getSupportTicketsForRelatedId(null, 'ride-1');

    expect(tickets.map(ticket => ticket.id)).toEqual(['ride']);
  });
});

describe('support ticket creation', () => {
  it('creates a guest ticket with trimmed text and a low-priority default', async () => {
    const ticket = await createSupportTicket(null, {
      topic: 'general',
      subject: '  General question  ',
      detail: '  Please help  ',
    });

    expect(ticket).toMatchObject({
      topic: 'general',
      subject: 'General question',
      detail: 'Please help',
      status: 'open',
      priority: 'low',
      channel: 'in_app',
    });
    expect(ticket.history[0]!.note).toBe('Support ticket created and waiting for review.');
    expect(read<SupportTicket[]>(LEGACY_KEY)).toEqual([ticket]);
    expect(direct.createDirectSupportTicket).not.toHaveBeenCalled();
  });

  it.each(['payment', 'refund', 'package_dispute'] as const)(
    'defaults %s tickets to high priority',
    async topic => {
      const ticket = await createSupportTicket(null, {
        topic,
        subject: 'Urgent help',
        detail: 'Please investigate',
      });
      expect(ticket.priority).toBe('high');
      expect(ticket.status).toBe('open');
    },
  );

  it('moves explicitly urgent guest tickets straight to investigating', async () => {
    const ticket = await createSupportTicket(null, {
      topic: 'general',
      subject: 'Urgent',
      detail: 'Immediate assistance',
      priority: 'urgent',
      channel: 'phone',
    });

    expect(ticket.status).toBe('investigating');
    expect(ticket.channel).toBe('phone');
    expect(ticket.history[0]!.note).toBe('Operations accepted this ticket immediately.');
  });

  it('creates authenticated tickets remotely and caches the mapped response', async () => {
    direct.createDirectSupportTicket.mockResolvedValue({
      ticket: {
        id: 'remote-created',
        topic: 'ride_issue',
        subject: 'Driver did not arrive',
        detail: 'Waiting at pickup',
        status: 'open',
        priority: 'normal',
        channel: 'in_app',
        created_at: '2026-02-04T10:00:00.000Z',
        updated_at: '2026-02-04T10:00:00.000Z',
      },
      event: {
        id: 'remote-created-event',
        status: 'open',
        note: 'Ticket opened',
        created_at: '2026-02-04T10:00:00.000Z',
      },
    });

    const ticket = await createSupportTicket('user-3', {
      topic: 'ride_issue',
      subject: 'Driver did not arrive',
      detail: 'Waiting at pickup',
      relatedId: 'trip-3',
    });

    expect(direct.createDirectSupportTicket).toHaveBeenCalledWith('user-3', expect.objectContaining({
      topic: 'ride_issue',
      relatedId: 'trip-3',
    }));
    expect(ticket.id).toBe('remote-created');
    expect(ticket.history[0]!.id).toBe('remote-created-event');
    expect(read<SupportTicket[]>(scopedKey('user-3'))).toEqual([ticket]);
  });

  it('falls back to a local ticket when authenticated creation fails', async () => {
    direct.createDirectSupportTicket.mockRejectedValue(new Error('network down'));

    const ticket = await createSupportTicket('user-4', {
      topic: 'cancellation',
      subject: 'Cancel my ride',
      detail: 'Plans changed',
    });

    expect(ticket.topic).toBe('cancellation');
    expect(ticket.priority).toBe('normal');
    expect(read<SupportTicket[]>(scopedKey('user-4'))).toEqual([ticket]);
  });
});

describe('support ticket status updates', () => {
  it('updates a guest ticket, appends history, and stores resolution details', async () => {
    store(LEGACY_KEY, [seedTicket()]);
    const updated = await updateSupportTicketStatus(null, 'ticket-1', 'resolved', {
      note: 'Refund completed',
      resolutionSummary: 'Refunded to wallet',
      priority: 'high',
      channel: 'operations',
    });

    expect(updated).toMatchObject({
      status: 'resolved',
      priority: 'high',
      channel: 'operations',
      resolutionSummary: 'Refunded to wallet',
    });
    expect(updated?.history).toHaveLength(2);
    expect(updated?.history[1]?.note).toBe('Refund completed');
    expect(read<SupportTicket[]>(LEGACY_KEY)[0]!).toEqual(updated);
  });

  it('returns null when a guest ticket cannot be found', async () => {
    await expect(updateSupportTicketStatus(null, 'missing', 'closed')).resolves.toBeNull();
  });

  it('updates authenticated tickets remotely and maps the returned event', async () => {
    store(scopedKey('user-5'), [seedTicket()]);
    direct.updateDirectSupportTicketStatus.mockResolvedValue({
      ticket: {
        id: 'ticket-1',
        topic: 'general',
        subject: 'Existing ticket',
        detail: 'Existing detail',
        status: 'closed',
        priority: 'normal',
        channel: 'email',
        created_at: '2026-01-01T10:00:00.000Z',
        updated_at: '2026-02-05T10:00:00.000Z',
      },
      event: {
        id: 'remote-close-event',
        status: 'closed',
        note: 'Closed by support',
        created_at: '2026-02-05T10:00:00.000Z',
      },
    });

    const updated = await updateSupportTicketStatus('user-5', 'ticket-1', 'closed', {
      note: 'Closed by support',
    });

    expect(direct.updateDirectSupportTicketStatus).toHaveBeenCalledWith(
      'user-5',
      'ticket-1',
      'closed',
      { note: 'Closed by support' },
    );
    expect(updated?.status).toBe('closed');
    expect(updated).not.toBeNull();
    expect(updated!.history[updated!.history.length - 1]?.id).toBe('remote-close-event');
  });

  it('falls back to the local update when the remote status change fails', async () => {
    store(scopedKey('user-6'), [seedTicket()]);
    direct.updateDirectSupportTicketStatus.mockRejectedValue(new Error('offline'));

    const updated = await updateSupportTicketStatus('user-6', 'ticket-1', 'waiting_on_user', {
      note: 'Need more details',
    });

    expect(updated?.status).toBe('waiting_on_user');
    expect(updated).not.toBeNull();
    expect(updated!.history[updated!.history.length - 1]?.note).toBe('Need more details');
  });

  it('returns null when a remote update fails and there is no cached ticket', async () => {
    direct.updateDirectSupportTicketStatus.mockRejectedValue(new Error('offline'));

    await expect(updateSupportTicketStatus('user-7', 'missing', 'closed')).resolves.toBeNull();
  });
});
