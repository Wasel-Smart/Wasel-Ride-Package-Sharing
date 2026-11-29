import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, LoaderCircle, RefreshCw, XCircle } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import {
  adminGetVerificationRun,
  adminListVerificationQueue,
  adminReviewVerificationRun,
  type AdminVerificationQueueItem,
  type AdminVerificationRunDetail,
} from '../../services/verification';

const STATUS_CLASS: Record<string, string> = {
  needs_review: 'bg-amber-500/15 text-amber-600',
  pending: 'bg-muted text-muted-foreground',
  processing: 'bg-sky-500/15 text-sky-600',
  approved: 'bg-emerald-500/15 text-emerald-600',
  rejected: 'bg-red-500/15 text-red-600',
};

export function AdminVerificationPage() {
  const [queue, setQueue] = useState<AdminVerificationQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminVerificationRunDetail | null>(null);
  const [note, setNote] = useState('');
  const [acting, setActing] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setQueue(await adminListVerificationQueue());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load the review queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const openRun = async (runId: string) => {
    setSelected(runId);
    setDetail(null);
    setNote('');
    try {
      setDetail(await adminGetVerificationRun(runId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load the run.');
    }
  };

  const review = async (decision: 'approved' | 'rejected') => {
    if (!selected) {
      return;
    }
    setActing(true);
    setError(null);
    try {
      await adminReviewVerificationRun(selected, decision, note);
      setSelected(null);
      setDetail(null);
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review failed.');
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 md:p-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Verification review</h1>
          <p className="text-sm text-muted-foreground">
            Exceptions and manual reviews for driver &amp; vehicle verification.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadQueue()} className="gap-2">
          <RefreshCw className="h-4 w-4" /> Refresh
        </Button>
      </header>

      {error ? (
        <div className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600">
          <AlertCircle className="mt-0.5 h-4 w-4" />
          <span>{error}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 animate-spin" /> Loading queue…
        </div>
      ) : null}

      {!loading && queue.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            No verification runs are waiting for review.
          </CardContent>
        </Card>
      ) : null}

      {queue.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Awaiting review ({queue.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {queue.map(item => (
              <button
                key={item.run_id}
                type="button"
                onClick={() => void openRun(item.run_id)}
                className={`flex w-full items-center justify-between rounded-md border p-3 text-left text-sm transition hover:bg-muted/50 ${
                  selected === item.run_id ? 'border-primary' : 'border-border/60'
                }`}
              >
                <div>
                  <p className="font-mono text-xs text-muted-foreground">{item.run_id.slice(0, 8)}</p>
                  <p className="text-xs text-muted-foreground">
                    Risk {item.risk_score} · {item.risk_band}
                  </p>
                </div>
                <Badge className={STATUS_CLASS[item.status] ?? ''}>{item.status}</Badge>
              </button>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {selected && detail ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Run {selected.slice(0, 8)}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2">
              {detail.checks.map(check => (
                <div key={check.type} className="rounded-md border border-border/60 p-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{check.type.replace(/_/g, ' ')}</span>
                    <Badge className={STATUS_CLASS[check.status] ?? ''}>{check.status}</Badge>
                  </div>
                  {check.failureReason ? (
                    <p className="text-xs text-red-600">{check.failureReason}</p>
                  ) : null}
                  {check.providerReference ? (
                    <p className="font-mono text-[10px] text-muted-foreground">
                      ref: {check.providerReference}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>

            {detail.signals.length > 0 ? (
              <div>
                <p className="mb-1 text-sm font-medium">Fraud signals</p>
                <ul className="list-disc pl-5 text-xs text-muted-foreground">
                  {detail.signals.map(signal => (
                    <li key={signal.code}>
                      {signal.label} (+{signal.weight})
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <textarea
              className="w-full rounded-md border border-border bg-background p-2 text-sm"
              rows={3}
              placeholder="Reviewer note (required for rejection)"
              value={note}
              onChange={e => setNote(e.target.value)}
            />

            <div className="flex items-center gap-2">
              <Button
                onClick={() => void review('approved')}
                disabled={acting}
                className="gap-2 bg-emerald-600 hover:bg-emerald-600/90"
              >
                <CheckCircle2 className="h-4 w-4" /> Approve
              </Button>
              <Button
                onClick={() => void review('rejected')}
                disabled={acting}
                variant="destructive"
                className="gap-2"
              >
                <XCircle className="h-4 w-4" /> Reject
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}