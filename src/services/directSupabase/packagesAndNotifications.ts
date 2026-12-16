// ── Package & notification operations ──────────────────────────────────────

import { getDb, packageSizeFromWeight } from './helpers.js';
import { buildUserContext } from './userContext';
import { sanitizeHtml } from '../../utils/sanitization';
import { apiRequest, API_ENDPOINTS } from '../../utils/api';
import { calculatePackageQuote } from '../../shared/pricing/priceCalculator';
import type {
  RawCommunicationDelivery,
  RawCommunicationPreferences,
  RawNotification,
  RawPackage,
} from './types';

// ── Packages ──────────────────────────────────────────────────────────────────

export async function createDirectPackage(input: {
  userId: string;
  trackingNumber: string;
  from: string;
  to: string;
  weightKg: number;
  description: string;
  recipientName?: string;
  recipientPhone?: string;
}) {
  const sender = await buildUserContext(input.userId);
  const db = getDb();
  const deliveryFee = calculatePackageQuote({
    originName: input.from,
    destinationName: input.to,
    weightKg: input.weightKg,
  }).price;
  const platformFee = Number((deliveryFee * 0.12).toFixed(3));
  const driverEarning = Number((deliveryFee - platformFee).toFixed(3));
  const { data, error } = await db
    .from('packages')
    .insert({
      tracking_number: input.trackingNumber,
      package_code: input.trackingNumber,
      qr_code: input.trackingNumber,
      sender_id: sender.user.id,
      receiver_name: input.recipientName?.trim() || 'Recipient',
      receiver_phone: input.recipientPhone?.trim() || 'Not provided',
      origin_name: input.from,
      origin_location: null,
      destination_name: input.to,
      destination_location: null,
      size: packageSizeFromWeight(input.weightKg),
      weight_kg: input.weightKg,
      description: input.description,
      fee_amount: deliveryFee,
      delivery_fee: deliveryFee,
      platform_fee: platformFee,
      driver_earning: driverEarning,
      escrow_status: 'pending',
      package_status: 'created',
      status: 'posted',
    })
    .select('*')
    .single();
  if (error) {throw error;}
  return data as RawPackage;
}

export async function getDirectPackageByTrackingId(trackingNumber: string) {
  const safeTracking = trackingNumber.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!safeTracking) {return null;}
  const db = getDb();
  const { data, error } = await db
    .from('packages')
    .select('*')
    .or(`tracking_number.eq.${safeTracking},package_code.eq.${safeTracking}`)
    .maybeSingle();
  if (error) {throw error;}
  return (data as RawPackage | null) ?? null;
}

export async function updateDirectPackageStatus(
  trackingNumber: string,
  status: 'matched' | 'in_transit' | 'delivered' | 'cancelled' | 'disputed',
) {
  const safeTracking = trackingNumber.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!safeTracking) {return null;}
  const db = getDb();
  const { data, error } = await db
    .from('packages')
    .update({ status, package_status: status })
    .or(`tracking_number.eq.${safeTracking},package_code.eq.${safeTracking}`)
    .select('*')
    .maybeSingle();
  if (error) {throw error;}
  return (data as RawPackage | null) ?? null;
}

// ── Notifications ────────────────────────────────────────────────────────────

export async function getDirectNotifications(userId: string) {
  const context = await buildUserContext(userId);
  const db = getDb();
  const { data, error } = await db
    .from('notifications')
    .select('*')
    .eq('user_id', context.user.id)
    .order('created_at', { ascending: false });
  if (error) {throw error;}
  return Array.isArray(data) ? (data as RawNotification[]) : [];
}

export async function markDirectNotificationAsRead(notificationId: string, userId: string) {
  const context = await buildUserContext(userId);
  const db = getDb();
  const { data, error } = await db
    .from('notifications')
    .update({ read: true, is_read: true, read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .eq('user_id', context.user.id)
    .select('*')
    .maybeSingle();
  if (error) {throw error;}
  return data as RawNotification | null;
}

export async function createDirectNotification(input: {
  userId: string;
  title: string;
  message: string;
  type: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  action_url?: string;
}) {
  const context = await buildUserContext(input.userId);
  const db = getDb();
  const { data, error } = await db
    .from('notifications')
    .insert({
      user_id: context.user.id,
      title: sanitizeHtml(input.title),
      message: sanitizeHtml(input.message),
      type: input.type,
      read: false,
      is_read: false,
      metadata: { priority: input.priority ?? 'medium', action_url: input.action_url },
    })
    .select('*')
    .single();
  if (error) {throw error;}
  return data as RawNotification;
}

export async function getDirectCommunicationPreferences(userId: string) {
  await buildUserContext(userId);
  const response = await apiRequest<{ preferences?: RawCommunicationPreferences | null }>(
    API_ENDPOINTS.COMMUNICATIONS_PREFS,
  );
  return response.preferences ?? null;
}

export async function upsertDirectCommunicationPreferences(
  userId: string,
  updates: Record<string, unknown>,
) {
  await buildUserContext(userId);
  const response = await apiRequest<{ preferences?: RawCommunicationPreferences }>(
    API_ENDPOINTS.COMMUNICATIONS_PREFS,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inApp: updates.in_app_enabled,
        push: updates.push_enabled,
        email: updates.email_enabled,
        sms: updates.sms_enabled,
        whatsapp: updates.whatsapp_enabled,
        tripUpdates: updates.trip_updates_enabled,
        bookingRequests: updates.booking_requests_enabled,
        messages: updates.messages_enabled,
        promotions: updates.promotions_enabled,
        prayerReminders: updates.prayer_reminders_enabled,
        criticalAlerts: updates.critical_alerts_enabled,
        preferredLanguage: updates.preferred_language === 'ar'
          ? 'ar'
          : updates.preferred_language === 'en' ? 'en' : undefined,
      }),
    },
  );
  if (!response.preferences) {
    throw new Error('Communication preferences were not returned by the backend.');
  }
  return response.preferences;
}

export async function queueDirectCommunicationDeliveries(
  userId: string,
  deliveries: Array<Record<string, unknown>>,
) {
  await buildUserContext(userId);
  if (deliveries.length === 0) {return [];}

  const notificationId = deliveries.find(
    delivery => typeof delivery.notification_id === 'string',
  )?.notification_id;

  const response = await apiRequest<{
    deliveries?: RawCommunicationDelivery[];
  }>(
    API_ENDPOINTS.COMMUNICATIONS_DELIVER,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        notificationId,
        deliveries: deliveries.map(delivery => ({
          channel: delivery.channel,
          subject: delivery.subject,
          body: String(delivery.body ?? ''),
          metadata: delivery.metadata ?? null,
          idempotencyKey: delivery.idempotencyKey,
        })),
      }),
    },
  );
  return Array.isArray(response.deliveries) ? response.deliveries : [];
}

export async function getDirectCommunicationDeliveries(userId: string) {
  await buildUserContext(userId);
  const response = await apiRequest<{ deliveries?: RawCommunicationDelivery[] }>(
    API_ENDPOINTS.COMMUNICATIONS_DELIVERIES,
  );
  return Array.isArray(response.deliveries) ? response.deliveries : [];
}

