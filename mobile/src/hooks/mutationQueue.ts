import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const OFFLINE_QUEUE_KEY = '@wasel/offline-mutation-queue';

export interface QueuedMutation {
  id: string;
  mutationKey: readonly unknown[];
  variables: unknown;
  timestamp: number;
  retries: number;
}

function isQueuedMutation(value: unknown): value is QueuedMutation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    Array.isArray(candidate.mutationKey) &&
    typeof candidate.timestamp === 'number' &&
    Number.isFinite(candidate.timestamp) &&
    candidate.timestamp >= 0 &&
    typeof candidate.retries === 'number' &&
    Number.isInteger(candidate.retries) &&
    candidate.retries >= 0
  );
}

function parseStoredQueue(data: string | null): QueuedMutation[] {
  if (!data) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(data);
    return Array.isArray(parsed) ? parsed.filter(isQueuedMutation) : [];
  } catch {
    return [];
  }
}

export function useMutationQueue() {
  const [queue, setQueue] = useState<QueuedMutation[]>([]);
  // Prevent an in-flight storage hydration from resurrecting stale mutations
  // after the user has already changed or cleared the in-memory queue.
  const hasLocalChanges = useRef(false);

  useEffect(() => {
    let mounted = true;

    AsyncStorage.getItem(OFFLINE_QUEUE_KEY)
      .then(data => {
        if (mounted && !hasLocalChanges.current) {
          setQueue(parseStoredQueue(data));
        }
      })
      .catch(() => {
        if (mounted && !hasLocalChanges.current) {
          setQueue([]);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  const persistQueue = useCallback(async (newQueue: QueuedMutation[]): Promise<void> => {
    try {
      await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(newQueue));
    } catch {
      // Storage failure is non-fatal — the queue lives in memory until next mount.
    }
  }, []);

  const addMutation = useCallback((mutation: QueuedMutation): void => {
    hasLocalChanges.current = true;
    setQueue(prev => {
      const newQueue = [...prev, mutation];
      void persistQueue(newQueue);
      return newQueue;
    });
  }, [persistQueue]);

  const removeMutation = useCallback((id: string): void => {
    hasLocalChanges.current = true;
    setQueue(prev => {
      const newQueue = prev.filter(m => m.id !== id);
      void persistQueue(newQueue);
      return newQueue;
    });
  }, [persistQueue]);

  const updateMutationRetries = useCallback((id: string, retries: number): void => {
    hasLocalChanges.current = true;
    setQueue(prev => {
      const newQueue = prev.map(m => (m.id === id ? { ...m, retries } : m));
      void persistQueue(newQueue);
      return newQueue;
    });
  }, [persistQueue]);

  const clearQueue = useCallback(async (): Promise<void> => {
    hasLocalChanges.current = true;
    setQueue([]);
    try {
      await AsyncStorage.removeItem(OFFLINE_QUEUE_KEY);
    } catch {
      // Clearing the in-memory queue must still succeed when storage is unavailable.
    }
  }, []);

  return {
    queue,
    size: queue.length,
    addMutation,
    removeMutation,
    updateMutationRetries,
    clearQueue,
  };
}
