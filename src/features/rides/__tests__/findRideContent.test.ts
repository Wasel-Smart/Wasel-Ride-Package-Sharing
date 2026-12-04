import { describe, expect, it } from 'vitest';
import { getFindRideStaticCopy } from '../findRideContent';

describe('getFindRideStaticCopy', () => {
  it('formats singular and plural active booking counts in English', () => {
    const copy = getFindRideStaticCopy(false);
    expect(copy.activeBookings(1)).toBe('1 active booking in progress');
    expect(copy.activeBookings(2)).toBe('2 active bookings in progress');
    expect(copy.viewMyTrips).toBe('View in My Trips');
  });

  it('provides Arabic active booking status and navigation labels', () => {
    const copy = getFindRideStaticCopy(true);
    expect(copy.activeBookings(2)).toBe('الحجوزات النشطة قيد التنفيذ: 2');
    expect(copy.viewMyTrips).toBe('عرض في رحلاتي');
  });
});
