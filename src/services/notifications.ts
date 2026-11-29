import { API_URL, fetchWithRetry, getAuthDetails } from './core';
import {
  buildDeliveryPlan,
  getCommunicationCapabilities,
  getCommunicationPreferences,
  queueCommunicationDeliveries,
  type CommunicationChannel,
  type DeliveryQueueRequest,
} from './communicationPreferences';
import {
  createDirectNotification,
  getDirectNotifications,
  markDirectNotificationAsRead,
} from './directSupabase';
import { dispatchNotification } from '../platform/async-runtime';

const LOCAL_NOTIFICATION_KEY = 'wasel-local-notifications';

// In-memory cache for notifications to reduce database I/O
type NotificationCacheEntry = {
  data: StoredNotification[];
  timestamp: number;
};
const notificationCache = new Map<string, NotificationCacheEntry>();
const NOTIFICATION_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

type StoredNotification = {
  id: string;
  title: string;
  message: string;
  type: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  action_url?: string;
  user_id: string;
  is_read?: boolean;
  read?: boolean;
  created_at: string;
  source?: 'local' | 'server';
};

type NotificationCreateInput = {
  title: string;
  message: string;
  type: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  action_url?: string;
  channels?: CommunicationChannel[];
  contact?: {
    email?: string | null;
    phone?: string | null;
  };
};

type NotificationCreateResult = {
  success: boolean;
  source: 'local' | 'server';
  deliveriesQueued?: number;
  deliverySource?: 'none' | 'local' | 'server';
  channels?: CommunicationChannel[];
};

function canUseEdgeApi(): boolean {
  return Boolean(API_URL);
}

function readLocalNotifications(): StoredNotification[] {
  if (typeof window === 'undefined') {return [];}

  try {
    const raw = window.localStorage.getItem(LOCAL_NOTIFICATION_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalNotifications(items: StoredNotification[]): void {
  if (typeof window === 'undefined') {return;}
  window.localStorage.setItem(LOCAL_NOTIFICATION_KEY, JSON.stringify(items.slice(0, 100)));
}

function normalizeNotification(item: StoredNotification): StoredNotification {
  return {
    ...item,
    read: typeof item.read === 'boolean' ? item.read : Boolean(item.is_read),
    is_read: typeof item.is_read === 'boolean' ? item.is_read : Boolean(item.read),
    priority: item.priority ?? 'medium',
  };
}

function sortNotifications(items: StoredNotification[]): StoredNotification[] {
  return [...items].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

function mergeNotifications(
  localNotifications: StoredNotification[],
  serverNotifications: StoredNotification[],
): StoredNotification[] {
  const merged = new Map<string, StoredNotification>();

  for (const item of [...serverNotifications, ...localNotifications]) {
    const normalized = normalizeNotification(item);
    const existing = merged.get(normalized.id);

    if (!existing) {
      merged.set(normalized.id, normalized);
      continue;
    }

    merged.set(normalized.id, {
      ...existing,
      ...normalized,
      read: existing.read || normalized.read,
      is_read: existing.is_read || normalized.is_read,
    });
  }

  return sortNotifications(Array.from(merged.values()));
}

function markLocalNotificationAsRead(notificationId: string): void {
  const localNotifications = readLocalNotifications();
  writeLocalNotifications(
    localNotifications.map(item =>
      item.id === notificationId ? { ...item, is_read: true, read: true } : item,
    ),
  );
}

async function queueSecondaryDeliveries(args: {
  userId?: string | null;
  notificationId?: string;
  type: string;
  title: string;
  message: string;
  explicitChannels?: CommunicationChannel[];
  contact?: {
    email?: string | null;
    phone?: string | null;
  };
}): Promise<Pick<NotificationCreateResult, 'deliveriesQueued' | 'deliverySource' | 'channels'>> {
  const preferences = await getCommunicationPreferences(args.userId);
  const capabilities = getCommunicationCapabilities(args.contact);
  const channels = buildDeliveryPlan({
    type: args.type,
    preferences,
    capabilities,
    explicitChannels: args.explicitChannels,
  }).filter(
    (channel): channel is DeliveryQueueRequest['channel'] =>
      channel !== 'in_app' && channel !== 'push',
  );

  if (channels.length === 0) {
    return { deliveriesQueued: 0, deliverySource: 'none', channels: [] };
  }

  const requests: DeliveryQueueRequest[] = [];

  for (const channel of channels) {
    if (channel === 'email' && args.contact?.email) {
      requests.push({
        channel,
        destination: args.contact.email,
        subject: args.title,
        body: args.message,
        notificationId: args.notificationId,
        metadata: { type: args.type },
      });
      continue;
    }

    if ((channel === 'sms' || channel === 'whatsapp') && args.contact?.phone) {
      requests.push({
        channel,
        destination: args.contact.phone,
        subject: args.title,
        body: args.message,
        notificationId: args.notificationId,
        metadata: { type: args.type },
      });
    }
  }

  if (requests.length === 0) {
    return { deliveriesQueued: 0, deliverySource: 'none', channels: [] };
  }

  const result = await queueCommunicationDeliveries({
    userId: args.userId,
    notificationId: args.notificationId,
    requests,
  });

  return {
    deliveriesQueued: result.queued,
    deliverySource: result.source,
    channels,
  };
}

function dispatchAsyncNotification(data: NotificationCreateInput, userId?: string | null) {
  const targetUserId = userId ?? data.contact?.email;
  if (!targetUserId) {return;}
  try {
    dispatchNotification({
      userId: targetUserId,
      title: data.title,
      message: data.message,
      type: data.type,
      priority: data.priority,
      actionUrl: data.action_url,
    });
  } catch {
    // Non-fatal: notification-worker may not be running in this session.
  }
}

export const notificationsAPI = {
  async getNotifications() {
    const localNotifications = readLocalNotifications();
    let token: string | null;
    let userId: string | null;

    try {
      const auth = await getAuthDetails();
      token = auth.token;
      userId = auth.userId;
    } catch {
      return { notifications: sortNotifications(localNotifications.map(normalizeNotification)) };
    }

    if (!token || !userId) {
      return { notifications: sortNotifications(localNotifications.map(normalizeNotification)) };
    }

    // Check cache for server notifications
    const cachedEntry = notificationCache.get(userId);
    const now = Date.now();
    if (cachedEntry && now - cachedEntry.timestamp < NOTIFICATION_CACHE_TTL) {
      return {
        notifications: mergeNotifications(localNotifications, cachedEntry.data),
      };
    }

    if (!canUseEdgeApi()) {
      try {
        const serverNotifications = await getDirectNotifications(userId);
        notificationCache.set(userId, {
          data: serverNotifications as StoredNotification[],
          timestamp: Date.now(),
        });
        return {
          notifications: mergeNotifications(
            localNotifications,
            serverNotifications as StoredNotification[],
          ),
        };
      } catch {
        return { notifications: sortNotifications(localNotifications.map(normalizeNotification)) };
      }
    }

    try {
      const response = await fetchWithRetry(`${API_URL}/notifications`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        throw new Error('Failed to fetch notifications');
      }

      const data = await response.json();
      const serverNotifications = Array.isArray(data?.notifications) ? data.notifications : [];
      notificationCache.set(userId, { data: serverNotifications, timestamp: Date.now() });
      return {
        notifications: mergeNotifications(localNotifications, serverNotifications),
      };
    } catch {
      try {
        const serverNotifications = await getDirectNotifications(userId);
        return {
          notifications: mergeNotifications(
            localNotifications,
            serverNotifications as StoredNotification[],
          ),
        };
      } catch {
        return { notifications: sortNotifications(localNotifications.map(normalizeNotification)) };
      }
    }
  },

  async markAsRead(notificationId: string) {
    markLocalNotificationAsRead(notificationId);

    let token: string | null;
    let userId: string | null;
    try {
      const auth = await getAuthDetails();
      token = auth.token;
      userId = auth.userId;
    } catch {
      return { success: true, source: 'local' };
    }

    if (!token || !userId) {return { success: true, source: 'local' };}

    if (!canUseEdgeApi()) {
      try {
        await markDirectNotificationAsRead(notificationId, userId);
        return { success: true, source: 'server' };
      } catch {
        return { success: false, source: 'server' };
      }
    }

    try {
      const response = await fetchWithRetry(`${API_URL}/notifications/${notificationId}/read`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {return { success: false, source: 'server' };}
      return await response.json();
    } catch {
      try {
        await markDirectNotificationAsRead(notificationId, userId);
        return { success: true, source: 'server' };
      } catch {
        return { success: false, source: 'server' };
      }
    }
  },

  async createNotification(data: NotificationCreateInput): Promise<NotificationCreateResult> {
    const localNotifications = readLocalNotifications();
    let token: string | null;
    let userId: string | null;

    try {
      const auth = await getAuthDetails();
      token = auth.token;
      userId = auth.userId;
    } catch {
      writeLocalNotifications(
        sortNotifications([
          {
            id: `local-${Date.now()}`,
            title: data.title,
            message: data.message,
            type: data.type,
            priority: data.priority ?? 'medium',
            action_url: data.action_url,
            user_id: 'local',
            is_read: false,
            read: false,
            created_at: new Date().toISOString(),
            source: 'local',
          },
          ...localNotifications,
        ]),
      );
      // Auth lookup failed, so there is no user to attribute the notification to.
      dispatchAsyncNotification(data, null);
      return {
        success: true,
        source: 'local',
        deliveriesQueued: 0,
        deliverySource: 'none',
        channels: ['in_app'],
      };
    }

    const localDraft: StoredNotification = {
      id: `local-${Date.now()}`,
      title: data.title,
      message: data.message,
      type: data.type,
      priority: data.priority ?? 'medium',
      action_url: data.action_url,
      user_id: userId ?? 'local',
      is_read: false,
      read: false,
      created_at: new Date().toISOString(),
      source: 'local',
    };

    if (!token || !userId) {
      writeLocalNotifications(sortNotifications([localDraft, ...localNotifications]));
      const deliveryResult = await queueSecondaryDeliveries({
        type: data.type,
        title: data.title,
        message: data.message,
        explicitChannels: data.channels,
        contact: data.contact,
      });
      dispatchAsyncNotification(data, userId);
      return { success: true, source: 'local', ...deliveryResult };
    }

    if (!canUseEdgeApi()) {
      try {
        const created = await createDirectNotification({
          userId,
          title: data.title,
          message: data.message,
          type: data.type,
          priority: data.priority,
          action_url: data.action_url,
        });

        const notificationId = String(created?.id ?? localDraft.id);
        writeLocalNotifications(
          sortNotifications([
            {
              ...localDraft,
              id: notificationId,
              source: 'server',
            },
            ...localNotifications,
          ]),
        );

        const deliveryResult = await queueSecondaryDeliveries({
          userId,
          notificationId,
          type: data.type,
          title: data.title,
          message: data.message,
          explicitChannels: data.channels,
          contact: data.contact,
        });
        dispatchAsyncNotification(data, userId);
        return { success: true, source: 'server', ...deliveryResult };
      } catch {
        writeLocalNotifications(sortNotifications([localDraft, ...localNotifications]));
        const deliveryResult = await queueSecondaryDeliveries({
          userId,
          notificationId: localDraft.id,
          type: data.type,
          title: data.title,
          message: data.message,
          explicitChannels: data.channels,
          contact: data.contact,
        });
        dispatchAsyncNotification(data, userId);
        return { success: false, source: 'local', ...deliveryResult };
      }
    }

    try {
      const response = await fetchWithRetry(`${API_URL}/notifications/send-push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ userId, ...data, body: data.message }),
      });

      if (!response.ok) {
        writeLocalNotifications(sortNotifications([localDraft, ...localNotifications]));
        const deliveryResult = await queueSecondaryDeliveries({
          userId,
          notificationId: localDraft.id,
          type: data.type,
          title: data.title,
          message: data.message,
          explicitChannels: data.channels,
          contact: data.contact,
        });
        dispatchAsyncNotification(data, userId);
        return { success: false, source: 'local', ...deliveryResult };
      }

      const server = await response.json().catch(() => ({}));
      const notificationId = String(server?.notification?.id ?? localDraft.id);
      writeLocalNotifications(
        sortNotifications([
          {
            ...localDraft,
            id: notificationId,
            source: 'server',
          },
          ...localNotifications,
        ]),
      );

      const deliveryResult = await queueSecondaryDeliveries({
        userId,
        notificationId,
        type: data.type,
        title: data.title,
        message: data.message,
        explicitChannels: data.channels,
        contact: data.contact,
      });
      dispatchAsyncNotification(data, userId);
      return { success: true, source: 'server', ...deliveryResult };
    } catch {
      try {
        const created = await createDirectNotification({
          userId,
          title: data.title,
          message: data.message,
          type: data.type,
          priority: data.priority,
          action_url: data.action_url,
        });

        const notificationId = String(created?.id ?? localDraft.id);
        writeLocalNotifications(
          sortNotifications([
            {
              ...localDraft,
              id: notificationId,
              source: 'server',
            },
            ...localNotifications,
          ]),
        );

        const deliveryResult = await queueSecondaryDeliveries({
          userId,
          notificationId,
          type: data.type,
          title: data.title,
          message: data.message,
          explicitChannels: data.channels,
          contact: data.contact,
        });
        dispatchAsyncNotification(data, userId);
        return { success: true, source: 'server', ...deliveryResult };
      } catch {
        writeLocalNotifications(sortNotifications([localDraft, ...localNotifications]));
        const deliveryResult = await queueSecondaryDeliveries({
          userId,
          notificationId: localDraft.id,
          type: data.type,
          title: data.title,
          message: data.message,
          explicitChannels: data.channels,
          contact: data.contact,
        });
        dispatchAsyncNotification(data, userId);
        return { success: false, source: 'local', ...deliveryResult };
      }
    }
  },
};

// ── Push notification permission ──────────────────────────────────────────

/**
 * Requests browser push notification permission.
 * Returns 'granted', 'denied', or 'default' (not yet asked).
 * Safe to call multiple times — only shows the browser prompt when 'default'.
 */
export async function requestPushPermission(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) { return 'denied'; }
  if (Notification.permission !== 'default') { return Notification.permission; }
  return Notification.requestPermission();
}

export function getPushPermissionStatus(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) { return 'unsupported'; }
  return Notification.permission;
}

// ── Per-topic notification opt-out ────────────────────────────────────────

export type NotificationTopic =
  | 'ride_updates'
  | 'package_updates'
  | 'bus_updates'
  | 'payment'
  | 'promotions'
  | 'system';

const NOTIFICATION_PREFS_KEY = 'wasel-notification-prefs';

export type NotificationPreferences = Record<NotificationTopic, boolean>;

const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  ride_updates:    true,
  package_updates: true,
  bus_updates:     true,
  payment:         true,
  promotions:      true,
  system:          true,
};

export function getNotificationPreferences(): NotificationPreferences {
  if (typeof window === 'undefined') { return { ...DEFAULT_NOTIFICATION_PREFS }; }
  try {
    const raw = window.localStorage.getItem(NOTIFICATION_PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') { return { ...DEFAULT_NOTIFICATION_PREFS }; }
    return { ...DEFAULT_NOTIFICATION_PREFS, ...parsed };
  } catch { return { ...DEFAULT_NOTIFICATION_PREFS }; }
}

export function setNotificationPreference(topic: NotificationTopic, enabled: boolean): void {
  if (typeof window === 'undefined') { return; }
  const prefs = getNotificationPreferences();
  prefs[topic] = enabled;
  window.localStorage.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(prefs));
}

export function isNotificationTopicEnabled(topic: NotificationTopic): boolean {
  return getNotificationPreferences()[topic] ?? true;
}

// ── Notification batching ────────────────────────────────────────────────

interface BatchedNotification {
  userId: string;
  items: Array<{ type: string; title: string; message: string }>;
  scheduledAt: number;
}

const BATCH_WINDOW_MS = 5_000; // 5 s — coalesce rapid-fire notifications
const notificationBatches = new Map<string, BatchedNotification>();
const batchTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Queue a notification for batched delivery. Coalesces within a 5 s window. */
export function queueBatchedNotification(
  userId: string,
  type: string,
  title: string,
  message: string,
  onFlush: (batch: BatchedNotification) => void,
): void {
  const existing = notificationBatches.get(userId) ?? { userId, items: [], scheduledAt: Date.now() };
  existing.items.push({ type, title, message });
  notificationBatches.set(userId, existing);

  // Reset flush timer on each new item
  const existingTimer = batchTimers.get(userId);
  if (existingTimer) { clearTimeout(existingTimer); }

  batchTimers.set(userId, setTimeout(() => {
    const batch = notificationBatches.get(userId);
    if (batch) {
      notificationBatches.delete(userId);
      batchTimers.delete(userId);
      onFlush(batch);
    }
  }, BATCH_WINDOW_MS));
}

/** Flush any pending batch immediately (call on page unload). */
export function flushNotificationBatch(userId: string, onFlush: (batch: BatchedNotification) => void): void {
  const timer = batchTimers.get(userId);
  if (timer) { clearTimeout(timer); batchTimers.delete(userId); }
  const batch = notificationBatches.get(userId);
  if (batch) { notificationBatches.delete(userId); onFlush(batch); }
}
