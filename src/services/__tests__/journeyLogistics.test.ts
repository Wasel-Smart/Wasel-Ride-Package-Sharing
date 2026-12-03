import { beforeEach, describe, expect, it, vi } from 'vitest';

const core = vi.hoisted(() => ({
  API_URL: '',
  createEdgeHeaders: vi.fn(() => new Headers()),
  fetchWithRetry: vi.fn(),
  getAuthDetails: vi.fn(async () => ({ token: 'token', userId: 'user-1' })),
}));
const session = vi.hoisted(() => ({ isLocalOnlySession: vi.fn(() => true) }));
const direct = vi.hoisted(() => ({
  createDirectPackage: vi.fn(),
  getDirectPackageByTrackingId: vi.fn(),
  updateDirectPackageStatus: vi.fn(),
}));
const growth = vi.hoisted(() => ({ trackGrowthEvent: vi.fn() }));
const trips = vi.hoisted(() => ({ tripsAPI: { createTrip: vi.fn() } }));
const supabaseClient = vi.hoisted(() => ({ supabase: {} }));

vi.mock('../core', () => core);
vi.mock('../../utils/localSession', () => session);
vi.mock('../directSupabase', () => direct);
vi.mock('../growthEngine', () => growth);
vi.mock('../trips', () => trips);
vi.mock('../../utils/supabase/client', () => supabaseClient);

import {
  createConnectedPackage,
  createConnectedRide,
  findRequestedRide,
  getConnectedPackages,
  getConnectedRides,
  getConnectedStats,
  getPackageByTrackingId,
  rideCanCarryPackage,
  updateConnectedRide,
  updatePackageVerification,
} from '../journeyLogistics';

const ride = {
  id: 'ride-1',
  ownerId: 'user-1',
  from: 'Amman',
  to: 'Aqaba',
  date: '2026-12-20',
  time: '09:00',
  seats: 3,
  price: 12,
  gender: 'any',
  prayer: true,
  carModel: 'Toyota Camry',
  note: 'Prayer stop',
  acceptsPackages: true,
  packageCapacity: 'medium' as const,
  packageNote: 'Small packages',
  createdAt: '2026-12-01T00:00:00.000Z',
  status: 'active' as const,
};

describe('journeyLogistics', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    core.getAuthDetails.mockResolvedValue({ token: 'token', userId: 'user-1' });
    session.isLocalOnlySession.mockReturnValue(true);
    trips.tripsAPI.createTrip.mockResolvedValue({
      id: 'server-ride-1',
      from: 'Amman',
      to: 'Aqaba',
      date: '2026-12-20',
      time: '09:00',
      seats: 2,
      price: 14,
      carModel: 'Honda Accord',
      status: 'completed',
      createdAt: '2026-12-02T00:00:00.000Z',
    });
    direct.createDirectPackage.mockResolvedValue({
      id: 'server-package-1',
      tracking_number: 'PKG-SERVER-1',
      origin_name: 'Amman',
      destination_name: 'Aqaba',
      weight_kg: 2,
      description: 'Laptop',
      status: 'pending',
      handoff_code: 'ABCD',
    });
    direct.getDirectPackageByTrackingId.mockResolvedValue(null);
    direct.updateDirectPackageStatus.mockResolvedValue(undefined);
  });

  it('applies exact corridor, package acceptance, and weight capacity rules', () => {
    expect(rideCanCarryPackage(ride, { from: 'Amman', to: 'Aqaba', weight: '3 kg' })).toBe(true);
    expect(rideCanCarryPackage(ride, { from: 'Aqaba', to: 'Amman', weight: '3 kg' })).toBe(false);
    expect(rideCanCarryPackage({ ...ride, acceptsPackages: false }, { from: 'Amman', to: 'Aqaba', weight: '1 kg' })).toBe(false);
    expect(rideCanCarryPackage({ ...ride, packageCapacity: 'small' }, { from: 'Amman', to: 'Aqaba', weight: '2 kg' })).toBe(false);
    expect(rideCanCarryPackage({ ...ride, packageCapacity: 'large' }, { from: 'Amman', to: 'Aqaba', weight: '8 kg' })).toBe(true);
  });

  it('resolves only explicitly requested rides that can carry the package', () => {
    expect(findRequestedRide([ride], ' ride-1 ', { from: 'Amman', to: 'Aqaba', weight: '2 kg' })).toEqual(ride);
    expect(findRequestedRide([ride], '', { from: 'Amman', to: 'Aqaba', weight: '2 kg' })).toBeUndefined();
    expect(findRequestedRide([ride], 'missing', { from: 'Amman', to: 'Aqaba', weight: '2 kg' })).toBeUndefined();
    expect(findRequestedRide([ride], 'ride-1', { from: 'Amman', to: 'Irbid', weight: '2 kg' })).toBeUndefined();
  });

  it('normalizes local rides, removes invalid rows, and updates seats safely', () => {
    window.localStorage.setItem('wasel-connected-rides', JSON.stringify([
      ride,
      { id: 'invalid', from: '', to: 'Aqaba' },
      { ...ride, id: 'ride-2', packageCapacity: 'unknown', seats: 0, status: 'cancelled' },
    ]));

    expect(getConnectedRides()).toMatchObject([
      { id: 'ride-1', packageCapacity: 'medium', status: 'active' },
      { id: 'ride-2', packageCapacity: 'medium', seats: 1, status: 'cancelled' },
    ]);
    expect(updateConnectedRide('missing', { seats: 2 })).toBeNull();
    expect(updateConnectedRide('ride-1', { seats: -4, status: 'cancelled' })).toMatchObject({
      id: 'ride-1',
      seats: 1,
      status: 'cancelled',
    });
  });

  it('creates a server-backed ride and stores its canonical values', async () => {
    const created = await createConnectedRide(ride);
    expect(created).toMatchObject({
      id: 'server-ride-1',
      from: 'Amman',
      to: 'Aqaba',
      seats: 2,
      price: 14,
      carModel: 'Honda Accord',
      status: 'completed',
    });
    expect(getConnectedRides()).toHaveLength(1);
    expect(growth.trackGrowthEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: 'ride_offer_created',
      serviceType: 'ride',
    }));
  });

  it('keeps a local demo ride when the trip backend is unavailable', async () => {
    trips.tripsAPI.createTrip.mockRejectedValue(new Error('offline'));
    const created = await createConnectedRide(ride);
    expect(created.id).toMatch(/^ride-/);
    expect(getConnectedRides()).toContainEqual(expect.objectContaining({ id: created.id }));
    expect(growth.trackGrowthEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: 'ride_offer_created',
      metadata: expect.objectContaining({ source: 'local' }),
    }));
  });

  it('does not report a real ride as published when an authenticated backend fails', async () => {
    session.isLocalOnlySession.mockReturnValue(false);
    trips.tripsAPI.createTrip.mockRejectedValue(new Error('backend unavailable'));
    await expect(createConnectedRide(ride)).rejects.toThrow('backend unavailable');
    expect(getConnectedRides()).toEqual([]);
  });

  it('validates package routes and attaches a user-selected compatible ride', async () => {
    await expect(createConnectedPackage({ from: ' ', to: 'Aqaba', weight: '2 kg', note: '' }))
      .rejects.toThrow('cities are required');
    await expect(createConnectedPackage({ from: 'Amman', to: 'Amman', weight: '2 kg', note: '' }))
      .rejects.toThrow('must be different');

    window.localStorage.setItem('wasel-connected-rides', JSON.stringify([ride]));
    const created = await createConnectedPackage({
      from: ' Amman ',
      to: ' Aqaba ',
      weight: '2 kg',
      note: 'Laptop',
      packageType: 'return',
      recipientName: ' Receiver ',
      recipientPhone: '+962 (79) 000-0000',
      rideId: 'ride-1',
    });

    expect(created).toMatchObject({
      from: 'Amman',
      to: 'Aqaba',
      packageType: 'return',
      recipientName: 'Receiver',
      matchedRideId: 'ride-1',
      status: 'matched',
      matchedDriver: 'Toyota Captain',
    });
    expect(direct.createDirectPackage).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-1',
      from: 'Amman',
      to: 'Aqaba',
      weightKg: 2,
      description: 'Laptop',
    }));
    expect(getConnectedPackages()).toHaveLength(1);
  });

  it('wraps package submission failures without creating a false local record', async () => {
    direct.createDirectPackage.mockRejectedValue(new Error('network down'));
    await expect(createConnectedPackage({
      from: 'Amman', to: 'Aqaba', weight: '1 kg', note: 'Docs',
    })).rejects.toThrow('Package request could not be submitted');
    expect(getConnectedPackages()).toEqual([]);
  });

  it('loads packages from local storage and normalizes tracking identifiers', async () => {
    window.localStorage.setItem('wasel-connected-packages', JSON.stringify([
      {
        id: 'package-1',
        trackingId: ' pkg-local-1 ',
        handoffCode: ' abcd ',
        from: ' Amman ',
        to: ' Aqaba ',
        weight: '2 kg',
        note: ' Docs ',
        packageType: 'return',
        status: 'matched',
        matchedRideId: 'ride-1',
        verification: { senderCodeSharedAt: '2026-12-01T00:00:00.000Z' },
        createdAt: '2026-12-01T00:00:00.000Z',
      },
      { trackingId: '', from: 'Amman', to: 'Aqaba' },
    ]));

    expect(getConnectedPackages()).toMatchObject([
      {
        trackingId: 'PKG-LOCAL-1',
        handoffCode: 'ABCD',
        from: 'Amman',
        to: 'Aqaba',
        packageType: 'return',
        matchedRideId: 'ride-1',
      },
    ]);
    expect(await getPackageByTrackingId(' pkg-local-1 ')).toMatchObject({ trackingId: 'PKG-LOCAL-1' });
    expect(await getPackageByTrackingId('')).toBeNull();
  });

  it('fetches and normalizes a package by tracking number when it is not cached', async () => {
    direct.getDirectPackageByTrackingId.mockResolvedValue({
      id: 'remote-package',
      tracking_number: 'PKG-REMOTE',
      origin_name: 'Irbid',
      destination_name: 'Zarqa',
      weight_kg: 1,
      description: 'Documents',
      status: 'in_transit',
      trip_id: 'trip-remote',
      driver_name: 'Driver One',
      receiver_name: 'Receiver',
      receiver_phone: '+962790000000',
    });

    await expect(getPackageByTrackingId('pkg-remote')).resolves.toMatchObject({
      id: 'remote-package',
      trackingId: 'PKG-REMOTE',
      from: 'Irbid',
      to: 'Zarqa',
      matchedRideId: 'trip-remote',
      status: 'in_transit',
      matchedDriver: 'Driver One',
    });
    expect(direct.getDirectPackageByTrackingId).toHaveBeenCalledWith('PKG-REMOTE');
  });

  it('returns null when the remote tracking record is missing or unavailable', async () => {
    await expect(getPackageByTrackingId('PKG-MISSING')).resolves.toBeNull();
    direct.getDirectPackageByTrackingId.mockRejectedValue(new Error('offline'));
    await expect(getPackageByTrackingId('PKG-OFFLINE')).resolves.toBeNull();
  });

  it('updates package verification through the lifecycle without accepting unknown tracking IDs', async () => {
    const pkg = await createConnectedPackage({
      from: 'Amman', to: 'Aqaba', weight: '2 kg', note: 'Documents',
    });

    expect(updatePackageVerification('unknown', 'share_code')).toBeNull();
    const shared = updatePackageVerification(pkg.trackingId, 'share_code');
    expect(shared).toMatchObject({ status: 'searching' });
    expect(shared?.verification.senderCodeSharedAt).toBeTruthy();

    const pickedUp = updatePackageVerification(pkg.trackingId, 'confirm_pickup');
    expect(pickedUp).toMatchObject({ status: 'in_transit' });
    expect(pickedUp?.verification.riderPickupConfirmedAt).toBeTruthy();

    const delivered = updatePackageVerification(pkg.trackingId, 'confirm_delivery');
    expect(delivered).toMatchObject({ status: 'delivered' });
    expect(delivered?.verification.receiverDeliveryConfirmedAt).toBeTruthy();
    expect(direct.updateDirectPackageStatus).toHaveBeenCalledWith(pkg.trackingId, 'delivered');
    expect(growth.trackGrowthEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: 'package_verification_updated',
      funnelStage: 'completed',
    }));
  });

  it('reports connected ride and package inventory accurately', async () => {
    window.localStorage.setItem('wasel-connected-rides', JSON.stringify([ride]));
    await createConnectedPackage({
      from: 'Amman', to: 'Aqaba', weight: '2 kg', note: 'Docs', rideId: 'ride-1',
    });
    expect(getConnectedStats()).toEqual({
      ridesPosted: 1,
      packagesCreated: 1,
      packageEnabledRides: 1,
      matchedPackages: 1,
    });
  });
});
