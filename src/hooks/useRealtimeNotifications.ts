import { useEffect, useRef } from 'react';
import { subscribeToNotifications } from '../services/realtimeHub';
import { invalidateNotificationCache } from '../services/notifications';

/**
 * Signal-only realtime sync for notifications. When a row is inserted we drop the
 * fetch cache and ask the caller to refetch through the authenticated API; the
 * payload itself is never rendered, so a mis-scoped event cannot leak content.
 */
export function useRealtimeNotificationSync(
  userId: string | null | undefined,
  onNewNotification: () => void,
) {
  const callback = useRef(onNewNotification);
  callback.current = onNewNotification;

  useEffect(() => {
    if (!userId) {return;}
    return subscribeToNotifications(userId, () => {
      invalidateNotificationCache();
      callback.current();
    });
  }, [userId]);
}
