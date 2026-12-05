import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, AppStateStatus, NetInfo, NetInfoState, Platform } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useMutationQueue } from './mutationQueue';

const OFFLINE_STORAGE_KEY = '@wasel/offline-queue';
const LAST_SYNC_KEY = '@wasel/last-sync';

export interface OfflineState {
  isOnline: boolean;
  wasOnline: boolean;
  pendingMutations: number;
  lastSync: number | null;
  syncInProgress: boolean;
}

interface UseOfflineReturn extends OfflineState {
  forceSync: () => Promise<void>;
  clearOfflineQueue: () => Promise<void>;
}

export function useOffline(): UseOfflineReturn {
  const queryClient = useQueryClient();
  const { queue, addMutation, processQueue, clearQueue, size } = useMutationQueue();
  const [state, setState] = useState<OfflineState>({
    isOnline: true,
    wasOnline: true,
    pendingMutations: 0,
    lastSync: null,
    syncInProgress: false,
  });

  const syncTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isMountedRef = useRef(true);

  // Initialize from storage
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(LAST_SYNC_KEY).then(lastSync => {
      if (mounted) {
        setState(prev => ({ ...prev, lastSync: lastSync ? parseInt(lastSync, 10) : null }));
      }
    });
    AsyncStorage.getItem(OFFLINE_STORAGE_KEY).then(queueData => {
      if (mounted && queueData) {
        try {
          const parsed = JSON.parse(queueData);
          setState(prev => ({ ...prev, pendingMutations: parsed.length || 0 }));
        } catch {
          // Ignore parse errors
        }
      }
    });
    return () => { mounted = false; };
  }, []);

  // NetInfo listener
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((netInfo: NetInfoState) => {
      if (!isMountedRef.current) return;

      const isOnline = netInfo.isConnected === true && netInfo.isInternetReachable !== false;

      setState(prev => {
        const wasOnline = prev.isOnline;
        const newPending = size;

        // Trigger sync when coming back online
        if (!wasOnline && isOnline) {
          // Debounce sync to avoid rapid reconnections
          if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
          syncTimeoutRef.current = setTimeout(() => {
            if (isMountedRef.current) {
              triggerSync();
            }
          }, 1000);
        }

        return {
          ...prev,
          isOnline,
          wasOnline: wasOnline,
          pendingMutations: newPending,
        };
      });
    });

    return () => {
      unsubscribe();
      if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
    };
  }, [size]);

  // App state listener for background sync
  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active' && state.isOnline && state.pendingMutations > 0) {
        triggerSync();
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, [state.isOnline, state.pendingMutations]);

  const triggerSync = useCallback(async () => {
    if (state.syncInProgress || !state.isOnline || state.pendingMutations === 0) return;

    setState(prev => ({ ...prev, syncInProgress: true }));

    try {
      await processQueue(queryClient);
      const timestamp = Date.now();
      await AsyncStorage.setItem(LAST_SYNC_KEY, timestamp.toString());
      setState(prev => ({
        ...prev,
        syncInProgress: false,
        pendingMutations: 0,
        lastSync: timestamp,
      }));
    } catch (error) {
      console.error('[Offline] Sync failed:', error);
      setState(prev => ({ ...prev, syncInProgress: false }));
    }
  }, [state.syncInProgress, state.isOnline, state.pendingMutations, processQueue, queryClient]);

  const forceSync = useCallback(async () => {
    await triggerSync();
  }, [triggerSync]);

  const clearOfflineQueue = useCallback(async () => {
    await clearQueue();
    await AsyncStorage.removeItem(OFFLINE_STORAGE_KEY);
    setState(prev => ({ ...prev, pendingMutations: 0 }));
  }, [clearQueue]);

  return {
    ...state,
    forceSync,
    clearOfflineQueue,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// OFFLINE INDICATOR COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useOffline } from './useOffline';
import { colors, motion, radii, spacing, typography } from '../theme';
import { usePulse, FadeInView, SlideDownView } from '../animations';

export const OfflineBanner = () => {
  const { isOnline, pendingMutations, syncInProgress, lastSync } = useOffline();
  const [visible, setVisible] = useState(false);
  const pulseOpacity = usePulse(0.6, 1, 1200);

  useEffect(() => {
    if (!isOnline) {
      setVisible(true);
    } else if (visible) {
      // Keep visible for a moment after coming online to show "reconnected"
      setTimeout(() => setVisible(false), 3000);
    }
  }, [isOnline, visible]);

  if (!visible && isOnline) return null;

  return (
    <SlideDownView delay={0} distance={-60}>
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
              <Text style={styles.lastSync}>
                Last synced {formatRelativeTime(lastSync)}
              </Text>
            )}
          </View>
          <Pressable onPress={() => setVisible(false)} hitSlop={touch.hitSlop} style={styles.dismiss}>
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>
        </View>
      </FadeInView>
    </SlideDownView>
  );
};

import { touch } from '../../packages/shared/src/design-tokens';
import { useState } from 'react';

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
    fontSize: typography.overline.fontSize,
    fontWeight: typography.overline.fontWeight,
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
// ════════════════════════════════════════════════════════════════════════════════

import { useQuery, UseQueryOptions } from '@tanstack/react-query';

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
// OFFLINE-FIRST MUTATION HOOK
// ════════════════════════════════════════════════════════════════════════════════

import { useMutation, UseMutationOptions } from '@tanstack/react-query';

export function useOfflineMutation<TData = unknown, TVariables = unknown>(
  mutationFn: (variables: TVariables) => Promise<TData>,
  options?: UseMutationOptions<TData, Error, TVariables>,
) {
  const { addMutation, isOnline } = useOffline();

  return useMutation({
    mutationFn,
    onMutate: async (variables) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: options?.onMutate ? [] : [] });

      // Snapshot previous value
      const previousData = options?.onMutate ? await options.onMutate(variables) : undefined;

      // If offline, queue the mutation
      if (!isOnline) {
        const mutationId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        await addMutation({
          id: mutationId,
          mutationKey: options?.mutationKey ?? [],
          variables,
          timestamp: Date.now(),
        });
        // Return optimistic update
        return { ...previousData, __offline: true, __mutationId: mutationId };
      }

      return previousData;
    },
    onError: (error, variables, context) => {
      options?.onError?.(error, variables, context);
    },
    onSuccess: (data, variables, context) => {
      options?.onSuccess?.(data, variables, context);
    },
    onSettled: (data, error, variables, context) => {
      options?.onSettled?.(data, error, variables, context);
    },
  });
}

import { queryClient } from '../lib/queryClient';