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

// ── Extended admin actions ───────────────────────────────────────────────────

export async function banUser(userId: string, reason: string) {
  const response = await api.patch(`/v1/admin/users/${userId}/ban`, { reason });
  return response as { data: unknown };
}

export async function unbanUser(userId: string) {
  const response = await api.patch(`/v1/admin/users/${userId}/unban`, {});
  return response as { data: unknown };
}

export async function restrictUser(userId: string, restriction: 'no_drive' | 'no_package' | 'read_only', reason: string) {
  const response = await api.patch(`/v1/admin/users/${userId}/restrict`, { restriction, reason });
  return response as { data: unknown };
}

export async function getAdminAuditLog(page = 1, limit = 20) {
  const response = await api.get(`/v1/admin/audit-log?page=${page}&limit=${limit}`);
  return response as { data: unknown[]; meta: { total: number; page: number; limit: number } };
}

// ── Package ops view ─────────────────────────────────────────────────────────

export async function getAdminPackages(status?: string, page = 1, limit = 20) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (status) { params.set('status', status); }
  const response = await api.get(`/v1/admin/packages?${params.toString()}`);
  return response as { data: unknown[]; meta: { total: number; page: number; limit: number } };
}

export async function overridePackageStatus(packageId: string, status: string, note: string) {
  const response = await api.patch(`/v1/admin/packages/${packageId}/status`, { status, note });
  return response as { data: unknown };
}

export async function triggerManualEscrowRelease(packageId: string) {
  const response = await api.post(`/v1/admin/packages/${packageId}/release-escrow`, {});
  return response as { data: unknown; escrow: { released: boolean; amount: number } };
}

// ── Financial settlement ─────────────────────────────────────────────────────

export async function getFinancialSettlement(range: AdminMetricsRange = '7d') {
  const response = await api.get(`/v1/admin/finance/settlement?range=${range}`);
  return response as {
    totalRevenue: number;
    totalPayouts: number;
    platformFee: number;
    pendingEscrow: number;
    currency: string;
  };
}

export async function exportFinancialReport(range: AdminMetricsRange = '30d') {
  const response = await api.get(`/v1/admin/finance/export?range=${range}`);
  return response as { downloadUrl: string; expiresAt: number };
}

// ── Verification admin actions ───────────────────────────────────────────────

export async function getVerificationQueue(page = 1, limit = 20) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  const response = await api.get(`/v1/admin/verifications/queue?${params.toString()}`);
  return response as { data: unknown[]; meta: { total: number; page: number; limit: number } };
}

export async function approveVerification(runId: string, note?: string) {
  const response = await api.patch(`/v1/admin/verifications/${runId}/approve`, { note: note ?? '' });
  return response as { data: unknown };
}

export async function rejectVerification(runId: string, reasons: string[], note?: string) {
  const response = await api.patch(`/v1/admin/verifications/${runId}/reject`, { reasons, note: note ?? '' });
  return response as { data: unknown };
}
