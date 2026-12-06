import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, DollarSign, RefreshCw, XCircle } from 'lucide-react';
import {
  getPayouts,
  updatePayoutStatus,
  type AdminPayout,
  type PayoutStatus,
} from '../../services/adminApi';

const STATUS_BADGE: Record<PayoutStatus, { label: string; className: string }> = {
  pending: { label: 'Pending', className: 'bg-amber-500/15 text-amber-600' },
  approved: { label: 'Approved', className: 'bg-blue-500/15 text-blue-600' },
  paid: { label: 'Paid', className: 'bg-emerald-500/15 text-emerald-600' },
  rejected: { label: 'Rejected', className: 'bg-red-500/15 text-red-600' },
};

export function AdminPayoutsPage() {
  const [payouts, setPayouts] = useState<AdminPayout[]>([]);
  const [statusFilter, setStatusFilter] = useState<PayoutStatus | ''>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadPayouts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getPayouts(statusFilter || undefined);
      setPayouts(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payouts');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadPayouts();
  }, [loadPayouts]);

  const handleAction = async (id: string, nextStatus: Exclude<PayoutStatus, 'pending'>) => {
    setBusyId(id);
    setError(null);
    try {
      const { data } = await updatePayoutStatus(id, nextStatus);
      setPayouts((prev) => prev.map((p) => (p.id === id ? data : p)));
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to mark payout as ${nextStatus}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <DollarSign className="h-6 w-6 text-emerald-600" />
            Driver Payouts
          </h1>
          <p className="text-sm text-muted-foreground">
            Review, approve, reject, and mark driver payout requests as paid.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            aria-label="Filter payouts by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as PayoutStatus | '')}
            className="rounded-lg border bg-background px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="paid">Paid</option>
            <option value="rejected">Rejected</option>
          </select>

          <button
            type="button"
            onClick={() => void loadPayouts()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-600">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Driver</th>
              <th className="px-4 py-3">Amount (JOD)</th>
              <th className="px-4 py-3">Method</th>
              <th className="px-4 py-3">Requested</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {!loading && payouts.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                  No payout requests found.
                </td>
              </tr>
            ) : (
              payouts.map((payout) => {
                const badge = STATUS_BADGE[payout.status] ?? STATUS_BADGE.pending;
                const isBusy = busyId === payout.id;
                return (
                  <tr key={payout.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3 font-medium">
                      {payout.driverName || payout.driverId}
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      {payout.amountJOD.toFixed(2)} JOD
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{payout.method}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {new Date(payout.requestedAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.className}`}>
                        <Clock className="h-3 w-3" />
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {payout.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAction(payout.id, 'approved')}
                              className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAction(payout.id, 'rejected')}
                              className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </>
                        )}
                        {payout.status === 'approved' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAction(payout.id, 'paid')}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <DollarSign className="h-3.5 w-3.5" />
                            Mark Paid
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
