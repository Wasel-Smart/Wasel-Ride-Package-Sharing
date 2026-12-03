import { beforeEach, describe, expect, it } from 'vitest';
import { packageTrackingService } from '../packageTrackingService';

describe('packageTrackingService', () => {
  beforeEach(() => {
    packageTrackingService.resetRuntimeState();
  });

  it('creates non-predictable, correctly formatted hand-off codes', async () => {
    const first = await packageTrackingService.createPackage({
      senderId: 'sender-1',
      from: 'Amman',
      to: 'Aqaba',
      size: 'small',
      value: 10,
      insurance: false,
    });
    const second = await packageTrackingService.createPackage({
      senderId: 'sender-2',
      from: 'Irbid',
      to: 'Zarqa',
      size: 'medium',
      value: 20,
      insurance: true,
    });

    expect(first.trackingCode).toMatch(/^WSL-PKG-[A-Z0-9]{6}$/);
    expect(first.pickupVerificationCode).toMatch(/^\d{6}$/);
    expect(first.deliveryVerificationCode).toMatch(/^\d{6}$/);
    expect(first.pickupVerificationCode).not.toBe(first.deliveryVerificationCode);
    expect(first.trackingCode).not.toBe(second.trackingCode);
  });
  it('prices packages and records searchable sender history', async () => {
    const pkg = await packageTrackingService.createPackage({
      senderId: 'sender-1',
      from: 'Amman',
      to: 'Aqaba',
      size: 'medium',
      value: 100,
      insurance: true,
    });

    expect(pkg.price).toBe(5);
    expect(pkg.insuranceCost).toBe(1);
    expect(pkg.totalCost).toBe(6);
    expect(pkg.paymentStatus).toBe('pending');
    expect(pkg.status).toBe('created');
    expect(pkg.qrCodeUrl).toContain(encodeURIComponent(pkg.trackingCode));
    expect(packageTrackingService.getPackage(pkg.id)).toBe(pkg);
    expect(packageTrackingService.getPackageByTrackingCode(pkg.trackingCode)).toBe(pkg);
    expect(packageTrackingService.getSenderPackages('sender-1')).toEqual([pkg]);
    expect(packageTrackingService.getStatusHistory(pkg.id)).toHaveLength(1);
  });

  it('links a package to a driver and sanitizes driver-facing text', async () => {
    const pkg = await packageTrackingService.createPackage({
      senderId: 'sender-1',
      from: 'Amman',
      to: 'Irbid',
      size: 'small',
      value: 10,
      insurance: false,
    });

    await packageTrackingService.linkPackageToRide(pkg.id, {
      rideId: 'ride-1',
      driverId: 'driver-1',
      driverName: '<Driver>',
      driverPhone: '+962 "79"',
      vehicleInfo: '<Sedan>',
    });

    expect(pkg.status).toBe('matched');
    expect(pkg.lifecycleStatus).toBe('assigned');
    expect(pkg.senderCanContactDriver).toBe(true);
    expect(pkg.driverName).not.toContain('<');
    expect(pkg.vehicleInfo).not.toContain('<');
    expect(packageTrackingService.getDriverPackages('driver-1')).toEqual([pkg]);
  });

  it('rejects malformed pickup codes and records a verified pickup', async () => {
    const pkg = await packageTrackingService.createPackage({
      senderId: 'sender-1',
      from: 'Amman',
      to: 'Aqaba',
      size: 'small',
      value: 10,
      insurance: false,
    });

    await expect(packageTrackingService.verifyPickup(pkg.id, '12')).rejects.toThrow('Invalid verification code format');
    await expect(packageTrackingService.verifyPickup(pkg.id, '000000')).resolves.toBe(false);

    const spacedCode = `${pkg.pickupVerificationCode.slice(0, 3)} ${pkg.pickupVerificationCode.slice(3)}`;
    await expect(packageTrackingService.verifyPickup(pkg.id, spacedCode, '<b>proof</b>')).resolves.toBe(true);
    expect(pkg.pickupVerified).toBe(true);
    expect(pkg.status).toBe('picked_up');
    expect(pkg.lifecycleStatus).toBe('picked_up');
    expect(pkg.pickupPhoto).not.toContain('<');
    expect(packageTrackingService.getStatusHistory(pkg.id)).toHaveLength(2);
  });

  it('throttles duplicate location updates and moves picked-up packages in transit', async () => {
    const pkg = await packageTrackingService.createPackage({
      senderId: 'sender-1',
      from: 'Amman',
      to: 'Aqaba',
      size: 'small',
      value: 10,
      insurance: false,
    });
    await packageTrackingService.verifyPickup(pkg.id, pkg.pickupVerificationCode);

    const firstPoint = { lat: 31.95, lng: 35.91 };
    const duplicatePoint = { lat: 31.95, lng: 35.91 };
    await packageTrackingService.updateLocation(pkg.id, firstPoint);
    await packageTrackingService.updateLocation(pkg.id, duplicatePoint);

    expect(pkg.currentLocation).toEqual(firstPoint);
    expect(pkg.status).toBe('in_transit');
    expect(pkg.lifecycleStatus).toBe('in_transit');
    expect(packageTrackingService.getStatusHistory(pkg.id)).toHaveLength(3);
  });

  it('releases escrow only after delivery verification, photo evidence, and no dispute', async () => {
    const pkg = await packageTrackingService.createPackage({
      senderId: 'sender-1',
      from: 'Amman',
      to: 'Aqaba',
      size: 'large',
      value: 200,
      insurance: true,
    });

    const escrow = await packageTrackingService.processPayment(pkg.id, 'wallet');
    expect(escrow.amount).toBe(pkg.totalCost);
    expect(escrow.heldInEscrow).toBe(true);
    expect(escrow.releasedToDriver).toBe(false);
    expect(pkg.paymentStatus).toBe('escrowed');

    await expect(
      packageTrackingService.verifyDelivery(pkg.id, pkg.deliveryVerificationCode),
    ).resolves.toEqual({ verified: true, paymentReleased: false });
    expect(packageTrackingService.getEscrowStatus(pkg.id)?.heldInEscrow).toBe(true);

    await expect(
      packageTrackingService.verifyDelivery(pkg.id, pkg.deliveryVerificationCode, 'delivery-photo.jpg'),
    ).resolves.toEqual({ verified: true, paymentReleased: true });
    expect(pkg.status).toBe('delivered');
    expect(pkg.lifecycleStatus).toBe('delivered');
    expect(pkg.paymentStatus).toBe('released');
    expect(packageTrackingService.getEscrowStatus(pkg.id)?.releasedToDriver).toBe(true);
  });

  it('returns defensive status-history copies and resets all in-memory records', async () => {
    const pkg = await packageTrackingService.createPackage({
      senderId: 'sender-1',
      from: 'Amman',
      to: 'Aqaba',
      size: 'small',
      value: 10,
      insurance: false,
    });
    const history = packageTrackingService.getStatusHistory(pkg.id);
    history.length = 0;

    expect(packageTrackingService.getStatusHistory(pkg.id)).toHaveLength(1);
    packageTrackingService.resetRuntimeState();
    expect(packageTrackingService.getPackage(pkg.id)).toBeUndefined();
    expect(packageTrackingService.getSenderPackages('sender-1')).toEqual([]);
    expect(packageTrackingService.getStatusHistory(pkg.id)).toEqual([]);
    expect(packageTrackingService.getEscrowStatus(pkg.id)).toBeUndefined();
  });

});
