import api, { getSessionUserId } from '../utils/api';

export interface Package {
  id: string;
  tracking_number: string;
  origin_name: string;
  destination_name: string;
  status: string;
  delivery_fee: number;
  created_at: string;
}

export interface CreatePackageInput {
  originCity: string;
  originCoords: { lat: number; lng: number };
  destinationCity: string;
  destinationCoords: { lat: number; lng: number };
  receiverName: string;
  receiverPhone: string;
  size: 'small' | 'medium' | 'large' | 'extra_large';
  weight?: number;
  description?: string;
  declaredValue?: number;
  fragile?: boolean;
}

export async function createPackage(input: CreatePackageInput) {
  const response = await api.post('/v1/packages', input);
  return response as { data: Package };
}

export async function getPackage(id: string) {
  const response = await api.get('/v1/packages/' + id);
  return response as { data: Package };
}

export async function getMyPackages() {
  const userId = await getSessionUserId();
  if (!userId) {throw new Error('Not authenticated');}
  const response = await api.get('/v1/packages/sender/' + userId);
  return response as { data: Package[] };
}

export async function updatePackageStatus(id: string, status: string, carrierId?: string) {
  const response = await api.post('/v1/packages/' + id + '/status', { status, carrierId });
  return response as { data: Package };
}

export async function assignToTrip(packageId: string, tripId: string) {
  const response = await api.post('/v1/packages/' + packageId + '/assign-to-trip', { tripId });
  return response as { data: Package };
}

// -- Carrier-side accept / reject flow --

export async function acceptPackageCarriage(packageId: string): Promise<{ data: Package }> {
  const response = await api.post('/v1/packages/' + packageId + '/carrier-accept', {});
  return response as { data: Package };
}

export async function rejectPackageCarriage(packageId: string, reason: string): Promise<{ data: Package }> {
  const response = await api.post('/v1/packages/' + packageId + '/carrier-reject', { reason });
  return response as { data: Package };
}

export async function getCarrierPackages(carrierId: string): Promise<{ data: Package[] }> {
  const response = await api.get('/v1/packages/carrier/' + carrierId);
  return response as { data: Package[] };
}

export async function verifyPickup(packageId: string, code: string): Promise<{ data: Package }> {
  const response = await api.post('/v1/packages/' + packageId + '/verify-pickup', { code });
  return response as { data: Package };
}

export async function verifyDelivery(packageId: string, code: string, photo?: string): Promise<{ data: Package; escrow: { released: boolean; amount: number } }> {
  const response = await api.post('/v1/packages/' + packageId + '/verify-delivery', { code, photo });
  return response as { data: Package; escrow: { released: boolean; amount: number } };
}

export async function reportPackageDispute(packageId: string, reason: string, details: string): Promise<{ id: string }> {
  const response = await api.post('/v1/packages/' + packageId + '/dispute', { reason, details });
  return response as { id: string };
}