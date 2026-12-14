import { createElement } from 'react';
import { act, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useMutationQueue, type QueuedMutation } from './mutationQueue';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const storage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;
const QUEUE_KEY = '@wasel/offline-mutation-queue';

function renderMutationQueue() {
  let current: ReturnType<typeof useMutationQueue> | null = null;

  function Harness() {
    current = useMutationQueue();
    return null;
  }

  render(createElement(Harness));
  return {
    result: {
      get current() {
        if (!current) {
          throw new Error('Mutation queue hook did not render.');
        }
        return current;
      },
    },
  };
}

const makeMutation = (id: string, retries = 0): QueuedMutation => ({
  id,
  mutationKey: ['test', id],
  variables: { field: id },
  timestamp: 1_000_000,
  retries,
});

describe('useMutationQueue', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    storage.getItem.mockResolvedValue(null);
    storage.setItem.mockResolvedValue(undefined);
    storage.removeItem.mockResolvedValue(undefined);
  });

  it('loads a valid persisted queue on mount', async () => {
    const stored = [makeMutation('m1'), makeMutation('m2', 2)];
    storage.getItem.mockResolvedValue(JSON.stringify(stored));

    const { result } = renderMutationQueue();

    await waitFor(() => expect(result.current.queue).toEqual(stored));
    expect(storage.getItem).toHaveBeenCalledWith(QUEUE_KEY);
    expect(result.current.size).toBe(2);
  });

  it('starts empty when storage has no queue', async () => {
    const { result } = renderMutationQueue();

    await waitFor(() => expect(storage.getItem).toHaveBeenCalledWith(QUEUE_KEY));
    expect(result.current.queue).toEqual([]);
    expect(result.current.size).toBe(0);
  });

  it('recovers from corrupt JSON', async () => {
    storage.getItem.mockResolvedValue('not-json{{{');

    const { result } = renderMutationQueue();

    await waitFor(() => expect(storage.getItem).toHaveBeenCalledWith(QUEUE_KEY));
    expect(result.current.queue).toEqual([]);
  });

  it('rejects a non-array stored payload', async () => {
    storage.getItem.mockResolvedValue(JSON.stringify({ id: 'not-a-queue' }));

    const { result } = renderMutationQueue();

    await waitFor(() => expect(storage.getItem).toHaveBeenCalledWith(QUEUE_KEY));
    expect(result.current.queue).toEqual([]);
  });

  it('filters invalid entries from a stored queue', async () => {
    const valid = makeMutation('valid');
    storage.getItem.mockResolvedValue(JSON.stringify([
      valid,
      { ...makeMutation('bad-id'), id: '' },
      { ...makeMutation('bad-key'), mutationKey: 'not-an-array' },
      { ...makeMutation('bad-time'), timestamp: Number.NaN },
      { ...makeMutation('bad-retries'), retries: -1 },
      null,
    ]));

    const { result } = renderMutationQueue();

    await waitFor(() => expect(result.current.queue).toEqual([valid]));
  });

  it('starts empty when AsyncStorage read fails', async () => {
    storage.getItem.mockRejectedValue(new Error('storage unavailable'));

    const { result } = renderMutationQueue();

    await waitFor(() => expect(storage.getItem).toHaveBeenCalledWith(QUEUE_KEY));
    expect(result.current.queue).toEqual([]);
  });

  it('adds and persists a mutation in insertion order', async () => {
    const { result } = renderMutationQueue();
    const first = makeMutation('first');
    const second = makeMutation('second');

    await waitFor(() => expect(storage.getItem).toHaveBeenCalled());
    await act(async () => {
      result.current.addMutation(first);
      result.current.addMutation(second);
    });

    await waitFor(() => expect(result.current.queue).toEqual([first, second]));
    await waitFor(() => expect(storage.setItem).toHaveBeenLastCalledWith(
      QUEUE_KEY,
      JSON.stringify([first, second]),
    ));
  });

  it('removes only the matching mutation and persists the result', async () => {
    storage.getItem.mockResolvedValue(JSON.stringify([makeMutation('keep'), makeMutation('remove')]));
    const { result } = renderMutationQueue();

    await waitFor(() => expect(result.current.queue).toHaveLength(2));
    await act(async () => result.current.removeMutation('remove'));

    await waitFor(() => expect(result.current.queue.map(item => item.id)).toEqual(['keep']));
    await waitFor(() => expect(storage.setItem).toHaveBeenLastCalledWith(
      QUEUE_KEY,
      JSON.stringify([makeMutation('keep')]),
    ));
  });

  it('leaves the queue unchanged when removing an unknown id', async () => {
    const stored = [makeMutation('keep')];
    storage.getItem.mockResolvedValue(JSON.stringify(stored));
    const { result } = renderMutationQueue();

    await waitFor(() => expect(result.current.queue).toEqual(stored));
    await act(async () => result.current.removeMutation('missing'));

    expect(result.current.queue).toEqual(stored);
  });

  it('updates retries only for the matching mutation', async () => {
    const stored = [makeMutation('first'), makeMutation('second')];
    storage.getItem.mockResolvedValue(JSON.stringify(stored));
    const { result } = renderMutationQueue();

    await waitFor(() => expect(result.current.queue).toEqual(stored));
    await act(async () => result.current.updateMutationRetries('first', 3));

    const updated = [makeMutation('first', 3), makeMutation('second')];
    await waitFor(() => expect(result.current.queue).toEqual(updated));
    await waitFor(() => expect(storage.setItem).toHaveBeenLastCalledWith(QUEUE_KEY, JSON.stringify(updated)));
  });

  it('clears memory and persistent storage', async () => {
    storage.getItem.mockResolvedValue(JSON.stringify([makeMutation('first')]));
    const { result } = renderMutationQueue();

    await waitFor(() => expect(result.current.queue).toHaveLength(1));
    await act(async () => result.current.clearQueue());

    expect(result.current.queue).toEqual([]);
    expect(result.current.size).toBe(0);
    expect(storage.removeItem).toHaveBeenCalledWith(QUEUE_KEY);
  });

  it('keeps in-memory mutations when persistence writes fail', async () => {
    storage.setItem.mockRejectedValue(new Error('quota exceeded'));
    const { result } = renderMutationQueue();

    await waitFor(() => expect(storage.getItem).toHaveBeenCalled());
    await act(async () => result.current.addMutation(makeMutation('memory-only')));

    expect(result.current.queue.map(item => item.id)).toEqual(['memory-only']);
  });

  it('keeps the in-memory queue cleared when storage removal fails', async () => {
    storage.getItem.mockResolvedValue(JSON.stringify([makeMutation('first')]));
    storage.removeItem.mockRejectedValue(new Error('storage unavailable'));
    const { result } = renderMutationQueue();

    await waitFor(() => expect(result.current.queue).toHaveLength(1));
    await act(async () => {
      await result.current.clearQueue();
    });
    await waitFor(() => expect(result.current.queue).toEqual([]));
  });
});
