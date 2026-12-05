import AsyncStorage from '@react-native-async-storage/async-storage';

const OFFLINE_QUEUE_KEY = '@wasel/offline-mutation-queue';

export interface QueuedMutation {
  id: string;
  mutationKey: readonly unknown[];
  variables: any;
  timestamp: number;
  retries: number;
}

export function useMutationQueue() {
  const [queue, setQueue] = useState<QueuedMutation[]>([]);

  // Load queue from storage on mount
  useEffect(() => {
    AsyncStorage.getItem(OFFLINE_QUEUE_KEY).then(data => {
      if (data) {
        try {
          setQueue(JSON.parse(data));
        } catch {
          setQueue([]);
        }
      }
    });
  }, []);

  const persistQueue = useCallback(async (newQueue: QueuedMutation[]) => {
    try {
      await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(newQueue));
    } catch (error) {
      console.error('[MutationQueue] Failed to persist:', error);
    }
  }, []);

  const addMutation = useCallback(async (mutation: QueuedMutation) => {
    setQueue(prev => {
      const newQueue = [...prev, mutation];
      persistQueue(newQueue);
      return newQueue;
    });
  }, [persistQueue]);

  const removeMutation = useCallback(async (id: string) => {
    setQueue(prev => {
      const newQueue = prev.filter(m => m.id !== id);
      persistQueue(newQueue);
      return newQueue;
    });
  }, [persistQueue]);

  const updateMutationRetries = useCallback(async (id: string, retries: number) => {
    setQueue(prev => {
      const newQueue = prev.map(m => (m.id === id ? { ...m, retries } : m));
      persistQueue(newQueue);
      return newQueue;
    });
  }, [persistQueue]);

  const clearQueue = useCallback(async () => {
    setQueue([]);
    await AsyncStorage.removeItem(OFFLINE_QUEUE_KEY);
  }, []);

  const processQueue = useCallback(async (queryClient: any) => {
    const mutations = [...queue].sort((a, b) => a.timestamp - b.timestamp);

    for (const mutation of mutations) {
      try {
        // Here you would execute the actual mutation based on mutationKey
        // This is a simplified version - in production you'd map mutationKey to actual functions
        console.log('[MutationQueue] Processing:', mutation.id, mutation.mutationKey);

        // Simulate API call
        await new Promise(resolve => setTimeout(resolve, 500));

        // Remove from queue on success
        await removeMutation(mutation.id);
      } catch (error) {
        const retries = mutation.retries + 1;
        if (retries >= 3) {
          // Max retries exceeded - keep in queue but mark as failed
          console.error('[MutationQueue] Max retries exceeded:', mutation.id);
        } else {
          await updateMutationRetries(mutation.id, retries);
        }
        // Stop processing on first failure to maintain order
        break;
      }
    }
  }, [queue, removeMutation, updateMutationRetries]);

  return {
    queue,
    size: queue.length,
    addMutation,
    removeMutation,
    processQueue,
    clearQueue,
  };
}

import { useCallback, useEffect, useState } from 'react';