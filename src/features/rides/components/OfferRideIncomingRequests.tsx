import { notificationsAPI } from '../../../services/notifications.js';
import { getConnectedRides, updateConnectedRide } from '../../../services/journeyLogistics';
import { updateRideBooking, type RideBookingRecord } from '../../../services/rideLifecycle';
import { DS, r } from '../../../pages/waselServiceShared';
import { tx } from '../../../locales/tx';

type OfferRideIncomingRequestsProps = {
  incomingRequests: RideBookingRecord[];
  onStatusMessage: (message: string) => void;
};

const buttonBase = {
  height: 38,
  padding: '0 14px',
  borderRadius: '99px',
  fontWeight: 700,
  cursor: 'pointer',
} as const;

export function OfferRideIncomingRequests({
  incomingRequests,
  onStatusMessage,
}: OfferRideIncomingRequestsProps) {
  if (incomingRequests.length === 0) {return null;}

  return (
    <div
      style={{
        background: DS.card,
        borderRadius: r(18),
        border: `1px solid ${DS.border}`,
        padding: '18px 18px 14px',
        marginBottom: 18,
      }}
    >
      <div style={{ color: 'var(--foreground)', fontWeight: 800, marginBottom: 12 }}>
        {tx('offerRideIncomingRequests.incoming_booking_requests')}
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        {incomingRequests.map(request => {
          const isConfirmed = request.status === 'confirmed';
          return (
          <div
            key={request.id}
            style={{
              background: DS.card2,
              border: `1px solid ${isConfirmed ? `${DS.green}44` : DS.border}`,
              borderRadius: r(14),
              padding: '12px 14px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
                alignItems: 'center',
              }}
            >
              <div>
                <div style={{ color: 'var(--foreground)', fontWeight: 700, fontSize: '0.84rem' }}>
                  {request.from} {tx('offerRideIncomingRequests.to')}
                  {request.to}
                </div>
                <div style={{ color: DS.sub, fontSize: '0.74rem', marginTop: 4 }}>
                  {request.passengerName}{' '}
                  {isConfirmed
                    ? (tx('offerRideIncomingRequests.confirmed_label') || 'confirmed —')
                    : tx('offerRideIncomingRequests.requested')}
                  {isConfirmed ? ' ' : ''}
                  {request.seatsRequested} {tx('offerRideIncomingRequests.seat_on')}
                  {request.date} {tx('offerRideIncomingRequests.at')}
                  {request.time}.
                </div>
                {isConfirmed && (
                  <div style={{ color: DS.green, fontSize: '0.72rem', marginTop: 4, fontWeight: 700 }}>
                    {tx('offerRideIncomingRequests.complete_hint') || 'Paid and confirmed. Complete the ride after drop-off to release your earnings.'}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {isConfirmed ? (
                  <button
                    onClick={() => {
                      void (async () => {
                        try {
                          const updated = await updateRideBooking(request.id, {
                            status: 'completed',
                            paymentStatus: 'captured',
                          });
                          if (updated) {
                            notificationsAPI
                              .createNotification({
                                title: 'Ride completed — earnings credited',
                                message: `${updated.from} to ${updated.to} is completed. ${request.seatsRequested} seat(s). Your driver earnings have been credited to your wallet.`,
                                type: 'payment',
                                priority: 'high',
                                action_url: '/app/wallet',
                              })
                              .catch(() => {});
                          }
                          onStatusMessage('Ride completed. Earnings credited to your wallet.');
                        } catch (error) {
                          const message = error instanceof Error ? error.message : '';
                          const needsPayment = /settl|paid|payment/i.test(message);
                          onStatusMessage(
                            needsPayment
                              ? 'The booking payment is not settled yet, so the ride cannot be completed.'
                              : 'Could not complete the ride. Please try again.',
                          );
                          console.error('[Driver] complete booking failed:', error);
                        }
                      })();
                    }}
                    style={{
                      ...buttonBase,
                      border: 'none',
                      background: DS.gradG,
                      color: 'var(--foreground)',
                    }}
                  >
                    {tx('offerRideIncomingRequests.complete') || 'Complete ride'}
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => {
                        void (async () => {
                        const updated = await updateRideBooking(request.id, {
                          status: 'confirmed',
                          paymentStatus: 'authorized',
                        });
                        const ride = getConnectedRides().find(item => item.id === request.rideId);
                        if (ride) {
                          updateConnectedRide(ride.id, {
                            seats: Math.max(0, ride.seats - request.seatsRequested),
                          });
                        }
                        if (updated) {
                          notificationsAPI
                            .createNotification({
                              title: 'Ride request confirmed',
                              message: `${updated.from} to ${updated.to} is now confirmed for ${updated.passengerName}.`,
                              type: 'booking',
                              priority: 'high',
                              action_url: '/app/my-trips?tab=rides',
                            })
                            .catch(() => {});
                        }
                        onStatusMessage('Booking request confirmed and seats updated.');
                      })();
                      }}
                      style={{
                        ...buttonBase,
                        border: 'none',
                        background: DS.gradG,
                        color: 'var(--foreground)',
                      }}
                    >
                      {tx('offerRideIncomingRequests.accept')}
                    </button>
                    <button
                      onClick={() => {
                        void (async () => {
                        const updated = await updateRideBooking(request.id, {
                          status: 'rejected',
                          paymentStatus: 'failed',
                        });
                        if (updated) {
                          notificationsAPI
                            .createNotification({
                              title: 'Ride request declined',
                              message: `${updated.from} to ${updated.to} could not be confirmed. The rider can choose another departure.`,
                              type: 'booking',
                              priority: 'medium',
                              action_url: '/app/find-ride',
                            })
                            .catch(() => {});
                        }
                        onStatusMessage('Booking request declined.');
                      })();
                      }}
                      style={{
                        ...buttonBase,
                        border: `1px solid ${DS.border}`,
                        background: DS.card2,
                        color: 'var(--foreground)',
                      }}
                    >
                      {tx('offerRideIncomingRequests.decline')}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
          );
        })}
      </div>
    </div>
  );
}
