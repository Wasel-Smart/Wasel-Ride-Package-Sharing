import { describe, it, expect } from 'vitest';
import { packageTrackingService } from '../packageTrackingService';

describe('packageTrackingService.createPackage validation', () => {
  it('rejects when senderId is empty', async () => {
    await expect(
      packageTrackingService.createPackage({
        senderId: '   ',
        from: 'Amman',
        to: 'Irbid',
        size: 'small',
        value: 50,
        insurance: false,
      })
    ).rejects.toThrow('Sender ID is required to create a package booking.');
  });

  it('rejects when origin or destination is empty', async () => {
    await expect(
      packageTrackingService.createPackage({
        senderId: 'user-1',
        from: '',
        to: 'Irbid',
        size: 'medium',
        value: 50,
        insurance: false,
      })
    ).rejects.toThrow('Origin and destination are required to create a package booking.');
  });

  it('rejects when package value is negative', async () => {
    await expect(
      packageTrackingService.createPackage({
        senderId: 'user-1',
        from: 'Amman',
        to: 'Aqaba',
        size: 'large',
        value: -10,
        insurance: true,
      })
    ).rejects.toThrow('Package value must be a non-negative number.');
  });

  it('creates a valid insured package with tracking and verification codes', async () => {
    const pkg = await packageTrackingService.createPackage({
      senderId: 'user-1',
      from: 'Amman',
      to: 'Aqaba',
      size: 'medium',
      value: 200,
      insurance: true,
      description: 'Documents',
    });

    expect(pkg.id).toMatch(/^pkg/);
    expect(pkg.trackingCode).toBeTruthy();
    expect(pkg.pickupVerificationCode).toBeTruthy();
    expect(pkg.deliveryVerificationCode).toBeTruthy();
    expect(pkg.insuranceCost).toBe(2);
    expect(pkg.totalCost).toBe(pkg.price + 2);
  });
});
