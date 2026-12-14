import api from '../utils/api';

export interface AdminMetrics {
  activeTrips: number;
  totalPackages: number;
  pendingDisputes: number;
  totalRevenueJOD: number;
  activeUsers: number;
}

export type AdminMetricsRange = '1d' | '7d' | '30d';

export async function getAdminMetrics(range: AdminMetricsRange = '1d') {
  const response = await api.get(`/v1/admin/dashboard/metrics?range=${range}`);
  return response as AdminMetrics;
}

export async function getActiveRides(status?: string, page = 1, limit = 20) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (status) {params.set('status', status);}
  const response = await api.get(`/v1/admin/rides/active?${params.toString()}`);
  return response as { data: unknown[]; meta: { total: number; page: number; limit: number } };
}

export async function getPendingPackages() {
  const response = await api.get('/v1/admin/packages/pending');
  return response as { data: unknown[] };
}

export async function getUsers(page = 1, limit = 20) {
  const response = await api.get(`/v1/admin/users?page=${page}&limit=${limit}`);
  return response as { data: unknown[]; meta: { total: number; page: number; limit: number } };
}

export async function setUserStatus(userId: string, status: 'active' | 'inactive') {
  const response = await api.patch(`/v1/admin/users/${userId}/status`, { status });
  return response as { data: unknown };
}

export async function getPaymentReconciliation(page = 1, limit = 20) {
  const response = await api.get(`/v1/admin/payments/reconciliation?page=${page}&limit=${limit}`);
  return response as { data: unknown[]; meta: { total: number; page: number; limit: number } };
}

export async function getDisputes(page = 1, limit = 20) {
  const response = await api.get(`/v1/admin/disputes?page=${page}&limit=${limit}`);
  return response as { data: unknown[]; meta: { total: number; page: number; limit: number } };
}

export async function resolveDispute(disputeId: string, resolution: string, action?: string) {
  const response = await api.patch(`/v1/admin/disputes/${disputeId}/resolve`, { resolution, action });
  return response as { data: unknown };
}

export async function dispatchRide(rideId: string, driverId: string) {
  const response = await api.patch(`/v1/admin/rides/${rideId}/dispatch`, { driverId });
  return response as { data: unknown };
}

export type WalletWithdrawalStatus = 'pending' | 'approved' | 'rejected' | 'completed' | 'failed';

export interface AdminWalletWithdrawal {
  id: string;
  user_id: string;
  amount_jod: number | string;
  payout_method: string;
  bank_account: string;
  status: WalletWithdrawalStatus;
  funds_reserved: boolean;
  funds_refunded: boolean;
  payout_reference?: string | null;
  operator_note?: string | null;
  created_at: string;
  reviewed_at?: string | null;
  processed_at?: string | null;
  events?: Array<{
    event_type: string;
    from_status: string | null;
    to_status: string;
    note: string | null;
    created_at: string;
    actor_user_id: string | null;
  }>;
}

export async function getWalletWithdrawals(status?: WalletWithdrawalStatus, page = 1, limit = 20) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (status) { params.set('status', status); }
  const response = await api.get(`/v1/admin/withdrawals?${params.toString()}`);
  return response as { data: AdminWalletWithdrawal[]; meta: { total: number; page: number; limit: number } };
}

export async function transitionWalletWithdrawal(
  requestId: string,
  status: Exclude<WalletWithdrawalStatus, 'pending'>,
  options: { note?: string; payoutReference?: string } = {},
) {
  const response = await api.patch(`/v1/admin/withdrawals/${requestId}/status`, { status, ...options });
  return response as { data: AdminWalletWithdrawal; replayed?: boolean };
}
