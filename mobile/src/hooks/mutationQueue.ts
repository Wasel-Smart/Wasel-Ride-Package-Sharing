import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const OFFLINE_QUEUE_KEY = '@wasel/offline-mutation-queue';

export interface QueuedMutation {
  id: string;
  mutationKey: readonly unknown[];
  variables: unknown;
  timestamp: number;
  retries: number;
}

export function useMutationQueue() {
  const [queue, setQueue] = useState<QueuedMutation[]>([]);

  useEffect(() => {
    AsyncStorage.getItem(OFFLINE_QUEUE_KEY).then(data => {
      if (data) {
        try {
          setQueue(JSON.parse(data) as QueuedMutation[]);
        } catch {
          setQueue([]);
        }
      }
    }).catch(() => undefined);
  }, []);

  const persistQueue = useCallback(async (newQueue: QueuedMutation[]): Promise<void> => {
    try {
      await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(newQueue));
    } catch {
      // Storage failure is non-fatal — the queue lives in memory until next mount.
    }
  }, []);

  const addMutation = useCallback((mutation: QueuedMutation): void => {
    setQueue(prev => {
      const newQueue = [...prev, mutation];
      void persistQueue(newQueue);
      return newQueue;
    });
  }, [persistQueue]);

  const removeMutation = useCallback((id: string): void => {
    setQueue(prev => {
      const newQueue = prev.filter(m => m.id !== id);
      void persistQueue(newQueue);
      return newQueue;
    });
  }, [persistQueue]);

  const updateMutationRetries = useCallback((id: string, retries: number): void => {
    setQueue(prev => {
      const newQueue = prev.map(m => (m.id === id ? { ...m, retries } : m));
      void persistQueue(newQueue);
      return newQueue;
    });
  }, [persistQueue]);

  const clearQueue = useCallback(async (): Promise<void> => {
    setQueue([]);
    await AsyncStorage.removeItem(OFFLINE_QUEUE_KEY);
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
