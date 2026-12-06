export interface QueuedMutation {
  id: string;
  url: string;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: string;
  headers?: Record<string, string>;
  queuedAt: number;
}

const STORAGE_KEY = 'wasel_offline_mutation_queue';

export function getQueuedMutations(): QueuedMutation[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as QueuedMutation[]) : [];
  } catch {
    return [];
  }
}

export function enqueueMutation(mutation: Omit<QueuedMutation, 'id' | 'queuedAt'>): QueuedMutation {
  const entry: QueuedMutation = {
    ...mutation,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    queuedAt: Date.now(),
  };
  const queue = getQueuedMutations();
  queue.push(entry);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // Storage quota exceeded — ignore
  }
  return entry;
}

export async function flushOfflineMutations(): Promise<{ flushed: number; remaining: number }> {
  const queue = getQueuedMutations();
  if (queue.length === 0) {return { flushed: 0, remaining: 0 };}

  const remaining: QueuedMutation[] = [];
  let flushed = 0;

  for (const item of queue) {
    try {
      const res = await fetch(item.url, {
        method: item.method,
        headers: {
          'Content-Type': 'application/json',
          ...(item.headers ?? {}),
        },
        body: item.body,
      });
      if (res.ok || (res.status >= 400 && res.status < 500)) {
        flushed += 1;
      } else {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
  } catch {
    // Ignore storage errors
  }

  return { flushed, remaining: remaining.length };
}

export function initOfflineQueueSync(): () => void {
  const onOnline = () => {
    void flushOfflineMutations();
  };
  const onSwMessage = (event: MessageEvent) => {
    if (event.data?.type === 'BACKGROUND_SYNC') {
      void flushOfflineMutations();
    }
  };

  window.addEventListener('online', onOnline);
  navigator.serviceWorker?.addEventListener('message', onSwMessage);

  return () => {
    window.removeEventListener('online', onOnline);
    navigator.serviceWorker?.removeEventListener('message', onSwMessage);
  };
}
