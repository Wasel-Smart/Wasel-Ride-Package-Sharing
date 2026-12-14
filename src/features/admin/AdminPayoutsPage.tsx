import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, DollarSign, RefreshCw, XCircle } from 'lucide-react';
import {
  getWalletWithdrawals,
  transitionWalletWithdrawal,
  type AdminWalletWithdrawal,
  type WalletWithdrawalStatus,
} from '../../services/adminApi';

const STATUS_BADGE: Record<WalletWithdrawalStatus, { label: string; className: string }> = {
  pending: { label: 'Pending review', className: 'bg-amber-500/15 text-amber-600' },
  approved: { label: 'Approved', className: 'bg-blue-500/15 text-blue-600' },
  completed: { label: 'Paid', className: 'bg-emerald-500/15 text-emerald-600' },
  rejected: { label: 'Rejected and refunded', className: 'bg-red-500/15 text-red-600' },
  failed: { label: 'Payout failed and refunded', className: 'bg-red-500/15 text-red-600' },
};

const ACTION_CLASS = 'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50';

export function AdminPayoutsPage() {
  const [requests, setRequests] = useState<AdminWalletWithdrawal[]>([]);
  const [statusFilter, setStatusFilter] = useState<WalletWithdrawalStatus | ''>('pending');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getWalletWithdrawals(statusFilter || undefined);
      setRequests(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load withdrawal requests');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => { void loadRequests(); }, [loadRequests]);

  const handleAction = async (request: AdminWalletWithdrawal, nextStatus: Exclude<WalletWithdrawalStatus, 'pending'>) => {
    let note = '';
    let payoutReference = '';
    if (nextStatus === 'completed') {
      payoutReference = window.prompt('Enter the completed bank or CliQ payout reference:')?.trim() ?? '';
      if (!payoutReference) {return;}
      if (!window.confirm('Confirm the external payout was sent. This will permanently close the request.')) {return;}
    } else if (nextStatus === 'rejected' || nextStatus === 'failed') {
      note = window.prompt(request.funds_reserved
        ? 'Enter the reason. The reserved wallet funds will be refunded:'
        : 'Enter the reconciliation reason. This legacy request has no reserved funds, so no refund will be issued:')?.trim() ?? '';
      if (!note) {return;}
      if (!window.confirm('Confirm this payout will not be sent and the reserved funds should be refunded?')) {return;}
    } else if (!window.confirm(request.funds_reserved
      ? 'Approve this request for external payout? Funds are already reserved.'
      : 'This older request has no ledger reservation. Approval will reserve its amount now; continue only after verifying the current wallet balance and request history.')) {
      return;
    }

    setBusyId(request.id);
    setError(null);
    try {
      const { data } = await transitionWalletWithdrawal(request.id, nextStatus, { note, payoutReference });
      setRequests(prev => prev.map(item => item.id === request.id ? data : item));
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to mark request as ${nextStatus}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <DollarSign className="h-6 w-6 text-emerald-600" />
            Wallet Withdrawals
          </h1>
          <p className="text-sm text-muted-foreground">
            Funds are reserved when requested. Approve before paying externally; record the payout reference when it is sent. Rejections and confirmed failures refund the wallet.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            aria-label="Filter withdrawal requests by status"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as WalletWithdrawalStatus | '')}
            className="rounded-lg border bg-background px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            <option value="pending">Pending review</option>
            <option value="approved">Approved</option>
            <option value="completed">Paid</option>
            <option value="rejected">Rejected</option>
            <option value="failed">Failed</option>
          </select>
          <button
            type="button"
            onClick={() => void loadRequests()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-600">{error}</div>}

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Amount</th>
              <th className="px-4 py-3">Payout destination</th>
              <th className="px-4 py-3">Requested</th>
              <th className="px-4 py-3">Status / reference</th>
              <th className="px-4 py-3">Audit history</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {!loading && requests.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">No withdrawal requests found.</td></tr>
            ) : requests.map(request => {
              const badge = STATUS_BADGE[request.status] ?? STATUS_BADGE.pending;
              const isBusy = busyId === request.id;
              return (
                <tr key={request.id} className="hover:bg-muted/20">
                  <td className="max-w-56 break-all px-4 py-3 font-medium" title={request.user_id}>{request.user_id}</td>
                  <td className="whitespace-nowrap px-4 py-3 font-semibold">{Number(request.amount_jod).toFixed(2)} JOD</td>
                  <td className="max-w-64 break-all px-4 py-3">
                    <span className="font-medium">{request.payout_method.replaceAll('_', ' ')}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{request.bank_account}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{new Date(request.created_at).toLocaleString()}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.className}`}>
                      <Clock className="h-3 w-3" />{badge.label}
                    </span>
                    {request.payout_reference && <span className="mt-1 block text-xs text-muted-foreground">Ref: {request.payout_reference}</span>}
                    {request.operator_note && <span className="mt-1 block max-w-56 break-words text-xs text-muted-foreground">{request.operator_note}</span>}
                    {!request.funds_reserved && ['pending', 'approved'].includes(request.status) && <span className="mt-1 block max-w-56 text-xs font-semibold text-amber-600">Legacy request: funds are not reserved</span>}
                  </td>
                  <td className="max-w-64 px-4 py-3 text-xs text-muted-foreground">
                    <ul className="space-y-1">
                      {(request.events ?? []).map((event, index) => (
                        <li key={`${event.created_at}-${event.event_type}-${index}`}>
                          {new Date(event.created_at).toLocaleString()} · {event.from_status ? `${event.from_status} → ` : ''}{event.to_status}
                          {event.note ? ` · ${event.note}` : ''}
                        </li>
                      ))}
                      {(!request.events || request.events.length === 0) && <li>No lifecycle events recorded (legacy request).</li>}
                    </ul>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-2">
                      {request.status === 'pending' && <>
                        <button type="button" disabled={isBusy} onClick={() => void handleAction(request, 'approved')} className={`${ACTION_CLASS} bg-blue-600 hover:bg-blue-700`}>
                          <CheckCircle2 className="h-3.5 w-3.5" />Approve
                        </button>
                        <button type="button" disabled={isBusy} onClick={() => void handleAction(request, 'rejected')} className={`${ACTION_CLASS} bg-red-600 hover:bg-red-700`}>
                          <XCircle className="h-3.5 w-3.5" />{request.funds_reserved ? 'Reject and refund' : 'Reject legacy request'}
                        </button>
                      </>}
                      {request.status === 'approved' && request.funds_reserved && <>
                        <button type="button" disabled={isBusy} onClick={() => void handleAction(request, 'completed')} className={`${ACTION_CLASS} bg-emerald-600 hover:bg-emerald-700`}>
                          <DollarSign className="h-3.5 w-3.5" />Record paid
                        </button>
                        <button type="button" disabled={isBusy} onClick={() => void handleAction(request, 'failed')} className={`${ACTION_CLASS} bg-red-600 hover:bg-red-700`}>
                          <XCircle className="h-3.5 w-3.5" />{request.funds_reserved ? 'Payout failed and refund' : 'Close legacy request'}
                        </button>
                      </>}
                      {request.status === 'approved' && !request.funds_reserved && (
                        <>
                          <span className="max-w-48 text-left text-xs font-medium text-amber-600">This legacy request has no reserved balance; reconcile finance records before any payout.</span>
                          <button type="button" disabled={isBusy} onClick={() => void handleAction(request, 'failed')} className={`${ACTION_CLASS} bg-red-600 hover:bg-red-700`}>
                            <XCircle className="h-3.5 w-3.5" />Close without refund
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
