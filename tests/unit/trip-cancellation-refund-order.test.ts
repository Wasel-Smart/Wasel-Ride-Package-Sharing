import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'supabase/functions/make-server-0b1f4071/_handlers/trips.ts'),
  'utf8',
);

describe('trip cancellation refund ordering', () => {
  const start = source.indexOf('export async function handleCancelTrip');
  const end = source.indexOf('function haversineKm', start);
  const handler = source.slice(start, end);

  it('refunds paid bookings before cancelling the trip', () => {
    const refundCall = handler.indexOf('app_refund_booking_on_cancel');
    const tripCancel = handler.indexOf(".update({ trip_status: 'cancelled'");
    expect(refundCall).toBeGreaterThanOrEqual(0);
    expect(tripCancel).toBeGreaterThan(refundCall);
  });

  it('aborts cancellation when a refund fails instead of swallowing the error', () => {
    expect(handler).toContain('if (refundError)');
    expect(handler).not.toContain('catch(() => undefined)');
  });
});
