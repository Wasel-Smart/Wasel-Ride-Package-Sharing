import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, UseMutationOptions, useQuery, UseQueryOptions } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';

import { offlineService } from '../services/offline';
import { colors, spacing, typography } from '../theme';
import { usePulse, FadeInView } from '../animations';
import { touch } from '../../../packages/shared/src/design-tokens';

/**
 * Offline state for components.
 *
 * Backed by `offlineService` (MMKV queue with idempotency keys, ordered sync,
 * retry limits). An earlier replacement of this file used a placeholder queue
 * that "processed" actions with a timer and then discarded them, which would
 * silently lose queued ride/package requests — do not reintroduce it.
 */
export interface OfflineState {
  isOnline: boolean;
  wasOnline: boolean;
  /** Number of actions waiting in the offline queue. */
  queueSize: number;
  /** Alias of `queueSize` (kept for components written against the other name). */
  pendingMutations: number;
  /** Number of cached payloads in local storage. */
  cacheSize: number;
  isSyncing: boolean;
  /** Alias of `isSyncing`. */
  syncInProgress: boolean;
  /** Timestamp (ms) of the last successful sync started from this hook, if any. */
  lastSync: number | null;
}

export interface UseOfflineReturn extends OfflineState {
  sync: () => Promise<void>;
  forceSync: () => Promise<void>;
  clearCache: () => Promise<void>;
  clearQueue: () => Promise<void>;
  clearOfflineQueue: () => Promise<void>;
}

export function useOffline(): UseOfflineReturn {
  const [isOnline, setIsOnline] = useState<boolean>(offlineService.isDeviceOnline());
  const [wasOnline, setWasOnline] = useState<boolean>(offlineService.isDeviceOnline());
  const [stats, setStats] = useState({ queueSize: 0, cacheSize: 0 });
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const unsubscribeNetwork = offlineService.subscribeToNetworkState((online: boolean) => {
      if (!mounted.current) return;
      setIsOnline(prev => {
        setWasOnline(prev);
        return online;
      });
    });
    const unsubscribeStats = offlineService.subscribeToStats(next => {
      if (!mounted.current) return;
      setStats({ queueSize: next.queueSize, cacheSize: next.cacheSize });
    });
    return () => {
      mounted.current = false;
      unsubscribeNetwork();
      unsubscribeStats();
    };
  }, []);

  const sync = useCallback(async () => {
    setIsSyncing(true);
    try {
      await offlineService.syncOfflineQueue();
      if (mounted.current) setLastSync(Date.now());
    } finally {
      if (mounted.current) setIsSyncing(false);
    }
  }, []);

  const clearCache = useCallback(async () => {
    await offlineService.clearCache();
  }, []);

  const clearQueue = useCallback(async () => {
    await offlineService.clearOfflineQueue();
  }, []);

  return {
    isOnline,
    wasOnline,
    queueSize: stats.queueSize,
    pendingMutations: stats.queueSize,
    cacheSize: stats.cacheSize,
    isSyncing,
    syncInProgress: isSyncing,
    lastSync,
    sync,
    forceSync: sync,
    clearCache,
    clearQueue,
    clearOfflineQueue: clearQueue,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// OFFLINE INDICATOR COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  return `${days}d ago`;
}

export const OfflineBanner = () => {
  const { isOnline, pendingMutations, syncInProgress, lastSync } = useOffline();
  const [visible, setVisible] = useState(false);
  const pulseOpacity = usePulse(0.6, 1, 1200);

  useEffect(() => {
    if (!isOnline) {
      setVisible(true);
      return undefined;
    }
    if (visible) {
      // Keep visible for a moment after coming online to show "reconnected"
      const timer = setTimeout(() => setVisible(false), 3000);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isOnline, visible]);

  if (!visible && isOnline) return null;

  return (
    <FadeInView delay={0}>
      <View style={styles.banner}>
        <View style={styles.content}>
          <Animated.View style={[styles.pulseDot, { opacity: pulseOpacity }]} />
          <Text style={styles.text}>
            {isOnline
              ? syncInProgress
                ? 'Syncing...'
                : 'Back online — syncing changes'
              : pendingMutations > 0
                ? `Offline — ${pendingMutations} pending`
                : 'Offline — changes saved locally'}
          </Text>
          {lastSync && !isOnline && (
            <Text style={styles.lastSync}>Last synced {formatRelativeTime(lastSync)}</Text>
          )}
        </View>
        <Pressable onPress={() => setVisible(false)} hitSlop={touch.hitSlop} style={styles.dismiss}>
          <Ionicons name="close" size={20} color={colors.textMuted} />
        </Pressable>
      </View>
    </FadeInView>
  );
};

const styles = StyleSheet.create({
  banner: {
    alignItems: 'center',
    backgroundColor: colors.warning + '20',
    borderBottomColor: colors.warning,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  content: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  pulseDot: {
    backgroundColor: colors.warning,
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  text: {
    color: colors.warning,
    fontSize: typography.caption.fontSize,
    fontWeight: typography.caption.fontWeight,
  },
  lastSync: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
    marginTop: spacing.xs,
  },
  dismiss: {
    padding: spacing.xs,
  },
});

// ═══════════════════════════════════════════════════════════════════════════════
// OFFLINE STATUS HOOK FOR COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════════

export function useOfflineStatus() {
  const { isOnline, pendingMutations, lastSync } = useOffline();

  return {
    isOnline,
    isOffline: !isOnline,
    pendingMutations,
    lastSync,
    hasUnsyncedChanges: pendingMutations > 0,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// NETWORK-AWARE QUERY HOOK
// ═══════════════════════════════════════════════════════════════════════════════

export function useNetworkAwareQuery<TQueryFnData = unknown>(
  key: readonly unknown[],
  queryFn: () => Promise<TQueryFnData>,
  options?: UseQueryOptions<TQueryFnData, Error>,
) {
  const { isOnline } = useOffline();

  return useQuery({
    queryKey: key,
    queryFn,
    enabled: options?.enabled !== false && isOnline,
    ...options,
    // Keep stale data visible when offline
    staleTime: isOnline ? (options?.staleTime ?? 5 * 60 * 1000) : Infinity,
    gcTime: isOnline ? (options?.gcTime ?? 10 * 60 * 1000) : 24 * 60 * 60 * 1000,
    retry: isOnline ? (options?.retry ?? 3) : 0,
    networkMode: isOnline ? 'online' : 'offlineFirst',
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// NETWORK-AWARE MUTATION HOOK
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Mutation that refuses to run while offline with a clear error, instead of
 * pretending to succeed. Actions that must survive offline (ride requests,
 * packages, bookings, ratings…) go through `offlineService.queueOfflineAction`.
 */
export function useOfflineMutation<TData = unknown, TVariables = unknown>(
  mutationFn: (variables: TVariables) => Promise<TData>,
  options?: UseMutationOptions<TData, Error, TVariables>,
) {
  const { isOnline } = useOffline();

  return useMutation<TData, Error, TVariables>({
    ...options,
    mutationFn: async (variables: TVariables) => {
      if (!isOnline) {
        throw new Error('You are offline. Queue this action with offlineService.queueOfflineAction.');
      }
      return mutationFn(variables);
    },
  });
}
