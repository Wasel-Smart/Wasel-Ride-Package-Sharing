import { beforeEach, describe, expect, it, vi } from 'vitest';

const backend = vi.hoisted(() => ({
  runBackendWorkflow: vi.fn(),
  requestEdgeJson: vi.fn(),
}));
const direct = vi.hoisted(() => ({
  getDirectCommunicationPreferences: vi.fn(),
  getDirectCommunicationDeliveries: vi.fn(),
  queueDirectCommunicationDeliveries: vi.fn(),
  upsertDirectCommunicationPreferences: vi.fn(),
}));
const env = vi.hoisted(() => ({
  getConfig: vi.fn(() => ({
    enableEmailNotifications: true,
    enableSmsNotifications: true,
    enableWhatsAppNotifications: true,
    supportWhatsAppNumber: '+962790000000',
  })),
}));

vi.mock('../backendWorkflow', () => backend);
vi.mock('../directSupabase', () => direct);
vi.mock('../../utils/env', () => env);

import {
  buildDeliveryPlan,
  defaultCommunicationPreferences,
  getCommunicationCapabilities,
  getCommunicationDeliveryHistory,
  getCommunicationPreferences,
  queueCommunicationDeliveries,
  resolveNotificationTopic,
  updateCommunicationPreferences,
} from '../communicationPreferences';

describe('communicationPreferences', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    env.getConfig.mockReturnValue({
      enableEmailNotifications: true,
      enableSmsNotifications: true,
      enableWhatsAppNotifications: true,
      supportWhatsAppNumber: '+962790000000',
    });
    backend.runBackendWorkflow.mockImplementation(async ({ fallback }: { fallback: () => unknown }) => fallback());
    direct.getDirectCommunicationPreferences.mockResolvedValue(null);
    direct.getDirectCommunicationDeliveries.mockResolvedValue([]);
    direct.queueDirectCommunicationDeliveries.mockResolvedValue(undefined);
    direct.upsertDirectCommunicationPreferences.mockResolvedValue(undefined);
  });

  it('maps notification types to their policy topics', () => {
    expect(resolveNotificationTopic('promotion offer')).toBe('promotions');
    expect(resolveNotificationTopic('new chat message')).toBe('messages');
    expect(resolveNotificationTopic('booking request')).toBe('booking_requests');
    expect(resolveNotificationTopic('prayer alert')).toBe('prayer_reminders');
    expect(resolveNotificationTopic('wallet security support')).toBe('critical_alerts');
    expect(resolveNotificationTopic('trip changed')).toBe('trip_updates');
  });

  it('derives channel capabilities from config and available contact details', () => {
    const capabilities = getCommunicationCapabilities({ email: 'user@example.com', phone: '+962790000000' });
    expect(capabilities).toEqual({
      inApp: true,
      push: false,
      email: true,
      sms: true,
      whatsapp: true,
    });
    expect(getCommunicationCapabilities()).toMatchObject({ email: false, sms: false, whatsapp: false });
  });

  it('filters delivery channels by both topic preferences and channel capability', () => {
    const preferences = { ...defaultCommunicationPreferences, promotions: true, whatsapp: true };
    const capabilities = { inApp: true, push: false, email: true, sms: false, whatsapp: true };
    expect(buildDeliveryPlan({ type: 'promotion', preferences, capabilities })).toEqual([
      'in_app', 'email',
    ]);
    expect(buildDeliveryPlan({
      type: 'message',
      preferences: { ...preferences, messages: false },
      capabilities,
    })).toEqual([]);
    expect(buildDeliveryPlan({
      type: 'promotion',
      preferences,
      capabilities,
      explicitChannels: ['whatsapp', 'sms', 'push'],
    })).toEqual(['whatsapp']);
  });

  it('returns defaults for guests and normalizes server preferences for signed-in users', async () => {
    await expect(getCommunicationPreferences()).resolves.toEqual(defaultCommunicationPreferences);
    direct.getDirectCommunicationPreferences.mockResolvedValue({
      in_app_enabled: false,
      push_enabled: true,
      email_enabled: false,
      sms_enabled: true,
      whatsapp_enabled: true,
      trip_updates_enabled: false,
      booking_requests_enabled: true,
      messages_enabled: false,
      promotions_enabled: true,
      prayer_reminders_enabled: false,
      critical_alerts_enabled: true,
      preferred_language: 'ar',
    });

    await expect(getCommunicationPreferences('user-1')).resolves.toMatchObject({
      inApp: false,
      push: true,
      email: false,
      sms: true,
      whatsapp: true,
      tripUpdates: false,
      bookingRequests: true,
      messages: false,
      promotions: true,
      prayerReminders: false,
      criticalAlerts: true,
      preferredLanguage: 'ar',
    });
    expect(window.localStorage.getItem('wasel.communication.preferences:user-1')).not.toBeNull();
  });

  it('falls back to a normalized local preference snapshot when the backend is unavailable', async () => {
    window.localStorage.setItem('wasel.communication.preferences:user-1', JSON.stringify({
      email: false,
      promotions: true,
      preferredLanguage: 'ar',
    }));
    backend.runBackendWorkflow.mockRejectedValue(new Error('offline'));

    await expect(getCommunicationPreferences('user-1')).resolves.toMatchObject({
      email: false,
      promotions: true,
      preferredLanguage: 'ar',
      inApp: true,
    });
  });

  it('persists guest updates locally and maps signed-in updates to database fields', async () => {
    const guest = await updateCommunicationPreferences(null, { promotions: true, preferredLanguage: 'ar' });
    expect(guest.promotions).toBe(true);
    expect(guest.preferredLanguage).toBe('ar');
    expect(direct.upsertDirectCommunicationPreferences).not.toHaveBeenCalled();

    const updated = await updateCommunicationPreferences('user-1', {
      email: false,
      sms: false,
      whatsapp: true,
      preferredLanguage: 'ar',
    });
    expect(updated).toMatchObject({ email: false, sms: false, whatsapp: true, preferredLanguage: 'ar' });
    expect(direct.upsertDirectCommunicationPreferences).toHaveBeenCalledWith('user-1', expect.objectContaining({
      email_enabled: false,
      sms_enabled: false,
      whatsapp_enabled: true,
      preferred_language: 'ar',
    }));
  });

  it('keeps local preference updates when server synchronization fails', async () => {
    backend.runBackendWorkflow.mockRejectedValue(new Error('offline'));
    await expect(updateCommunicationPreferences('user-1', { promotions: true })).resolves.toMatchObject({
      promotions: true,
    });
    expect(JSON.parse(window.localStorage.getItem('wasel.communication.preferences:user-1') || '{}').promotions).toBe(true);
  });

  it('stores guest delivery requests locally and skips empty queues', async () => {
    await expect(queueCommunicationDeliveries({ requests: [] })).resolves.toEqual({ queued: 0, source: 'none' });
    const result = await queueCommunicationDeliveries({
      requests: [{ channel: 'email', destination: 'user@example.com', subject: 'Trip update', body: 'Your trip changed.' }],
    });
    expect(result).toMatchObject({ queued: 1, source: 'local' });
    await expect(getCommunicationDeliveryHistory()).resolves.toHaveLength(1);
  });

  it('uses the backend for authenticated delivery queues and falls back to local outbox', async () => {
    const requests = [{ channel: 'sms' as const, destination: '+962790000000', body: 'Wasel trip update' }];
    await expect(queueCommunicationDeliveries({ userId: 'user-1', notificationId: 'n-1', requests }))
      .resolves.toEqual({ queued: 1, source: 'server' });
    expect(direct.queueDirectCommunicationDeliveries).toHaveBeenCalledWith('user-1', [
      expect.objectContaining({ channel: 'sms', notification_id: 'n-1' }),
    ]);

    backend.runBackendWorkflow.mockRejectedValue(new Error('offline'));
    await expect(queueCommunicationDeliveries({ userId: 'user-2', requests }))
      .resolves.toEqual({ queued: 1, source: 'local' });
  });

  it('loads remote delivery history and filters local fallback records by account', async () => {
    direct.getDirectCommunicationDeliveries.mockResolvedValue([{ id: 'remote-1', channel: 'email' }]);
    await expect(getCommunicationDeliveryHistory('user-1')).resolves.toEqual([
      { id: 'remote-1', channel: 'email' },
    ]);

    await queueCommunicationDeliveries({
      userId: 'user-1',
      requests: [{ channel: 'email', destination: 'one@example.com', body: 'one' }],
    });
    await queueCommunicationDeliveries({
      userId: 'user-2',
      requests: [{ channel: 'email', destination: 'two@example.com', body: 'two' }],
    });
    direct.getDirectCommunicationDeliveries.mockRejectedValue(new Error('offline'));
    await expect(getCommunicationDeliveryHistory('user-1')).resolves.toHaveLength(1);
    expect((await getCommunicationDeliveryHistory('user-1'))[0]).toMatchObject({ userId: 'user-1' });
  });
});
