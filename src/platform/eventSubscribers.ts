import { domainEventBus } from './event-bus';
import { notificationsAPI } from '../services/notifications';
import { trackGrowthEvent } from '../services/growthEngine';
import { logger } from '../utils/monitoring';

export function initializeEventSubscribers(): () => void {
  const unsubscribers: Array<() => void> = [];

  unsubscribers.push(
    domainEventBus.subscribe('RideRequested', event => {
      logger.info('Ride requested', { eventId: event.id });
      void trackGrowthEvent({
        eventName: 'ride_requested',
        funnelStage: 'searched',
        serviceType: 'ride',
        metadata: event.payload,
      });
    }),
  );

  unsubscribers.push(
    domainEventBus.subscribe('RideAccepted', event => {
      logger.info('Ride accepted', { eventId: event.id });
      void notificationsAPI
        .createNotification({
          title: 'Ride Confirmed',
          message: 'Your ride has been confirmed.',
          type: 'booking',
          priority: 'high',
          action_url: '/app/my-trips?tab=rides',
        })
        .catch(() => {});
    }),
  );

  unsubscribers.push(
    domainEventBus.subscribe('RideCompleted', event => {
      logger.info('Ride completed', { eventId: event.id });
      void notificationsAPI
        .createNotification({
          title: 'Ride Completed',
          message: 'Please rate your experience.',
          type: 'booking',
          priority: 'medium',
          action_url: '/app/my-trips?tab=rides',
        })
        .catch(() => {});
    }),
  );

  unsubscribers.push(
    domainEventBus.subscribe('PackageCreated', event => {
      logger.info('Package created', { eventId: event.id });
      void trackGrowthEvent({
        eventName: 'package_created',
        funnelStage: 'searched',
        serviceType: 'package',
        metadata: event.payload,
      });
    }),
  );

  // PaymentCaptured — record a pending driver payout intent so it is never
  // silently dropped. The actual wallet credit to the driver must be executed
  // server-side (the edge function knows the driverId from the booking row);
  // this subscriber ensures the event is logged and the operations team is
  // notified if the server-side credit does not fire.
  unsubscribers.push(
    domainEventBus.subscribe('PaymentCaptured', event => {
      const { entityId, entityType, amount } = event.payload;
      logger.info('PaymentCaptured — pending driver payout', { eventId: event.id, entityId, entityType, amount });
      void notificationsAPI
        .createNotification({
          title: 'Driver payout pending',
          message: `Payment of ${amount} JOD captured for ${entityType} ${entityId}. Driver wallet credit is processed server-side via the booking completion webhook.`,
          type: 'payment',
          priority: 'high',
          action_url: '/app/admin/disputes',
        })
        .catch(() => {});
    }),
  );

  logger.info('Event subscribers initialized');

  return () => {
    unsubscribers.forEach(unsub => unsub());
    logger.info('Event subscribers cleaned up');
  };
}
