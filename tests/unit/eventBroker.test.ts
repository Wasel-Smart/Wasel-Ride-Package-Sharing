import { describe, expect, it, vi } from 'vitest';
import { InMemoryEventBroker, type BrokerMessage } from '../../src/platform/event-broker';

function message(topic = 'trips.created', id = 'event-1'): BrokerMessage {
  return {
    id,
    topic,
    payload: { tripId: 'trip-1' },
    producer: 'test-suite',
    traceId: 'trace-1',
    occurredAt: '2026-12-03T10:00:00.000Z',
    attempts: 0,
  };
}

describe('InMemoryEventBroker', () => {
  it('delivers a message to topic subscribers and global subscribers', () => {
    const broker = new InMemoryEventBroker();
    const topicHandler = vi.fn();
    const globalHandler = vi.fn();
    broker.subscribe('trips.created', topicHandler);
    broker.subscribeAll(globalHandler);

    broker.publish(message());

    expect(topicHandler).toHaveBeenCalledOnce();
    expect(topicHandler).toHaveBeenCalledWith(message());
    expect(globalHandler).toHaveBeenCalledOnce();
    expect(globalHandler).toHaveBeenCalledWith(message());
    expect(broker.getHealth().processedEvents).toBe(1);
  });

  it('does not deliver a topic message to unrelated subscribers', () => {
    const broker = new InMemoryEventBroker();
    const handler = vi.fn();
    broker.subscribe('bookings.created', handler);

    broker.publish(message('trips.created'));

    expect(handler).not.toHaveBeenCalled();
    expect(broker.getHealth().processedEvents).toBe(1);
  });

  it('supports removing a topic subscriber without affecting other listeners', () => {
    const broker = new InMemoryEventBroker();
    const first = vi.fn();
    const second = vi.fn();
    const unsubscribe = broker.subscribe('trips.created', first);
    broker.subscribe('trips.created', second);

    unsubscribe();
    broker.publish(message());

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it('supports removing a global subscriber', () => {
    const broker = new InMemoryEventBroker();
    const handler = vi.fn();
    const unsubscribe = broker.subscribeAll(handler);

    unsubscribe();
    broker.publish(message());

    expect(handler).not.toHaveBeenCalled();
  });

  it('reports a stable healthy in-memory transport and lifecycle methods are safe', async () => {
    const broker = new InMemoryEventBroker();

    await expect(broker.start()).resolves.toBeUndefined();
    await expect(broker.stop()).resolves.toBeUndefined();

    expect(broker.getHealth()).toEqual({
      state: 'healthy',
      transport: 'none',
      pendingEvents: 0,
      processedEvents: 0,
      failedEvents: 0,
      lastEventAt: null,
      reconnectAttempts: 0,
    });
  });

  it('isolates duplicate subscriptions because handlers are stored in a set', () => {
    const broker = new InMemoryEventBroker();
    const handler = vi.fn();
    broker.subscribe('trips.created', handler);
    broker.subscribe('trips.created', handler);

    broker.publish(message());

    expect(handler).toHaveBeenCalledOnce();
  });
});
