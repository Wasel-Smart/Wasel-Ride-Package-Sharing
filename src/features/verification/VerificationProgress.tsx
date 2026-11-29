import { CheckCircle2, Clock, ShieldAlert, ShieldQuestion, XCircle } from 'lucide-react';
import { Badge } from '../../components/ui/badge';
import { Progress } from '../../components/ui/progress';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import type { VerificationProgress, VerificationCheckStatus } from '../../domain/verification';

const STATUS_META: Record<
  VerificationCheckStatus,
  { label: string; className: string; Icon: typeof Clock }
> = {
  passed: { label: 'Passed', className: 'bg-emerald-500/15 text-emerald-600', Icon: CheckCircle2 },
  failed: { label: 'Failed', className: 'bg-red-500/15 text-red-600', Icon: XCircle },
  expired: { label: 'Expired', className: 'bg-red-500/15 text-red-600', Icon: XCircle },
  escalated: { label: 'In review', className: 'bg-amber-500/15 text-amber-600', Icon: ShieldQuestion },
  unavailable: { label: 'In review', className: 'bg-amber-500/15 text-amber-600', Icon: ShieldQuestion },
  processing: { label: 'Checking', className: 'bg-sky-500/15 text-sky-600', Icon: Clock },
  pending: { label: 'Pending', className: 'bg-muted text-muted-foreground', Icon: Clock },
};

export interface VerificationProgressProps {
  progress: VerificationProgress;
  riskBand: 'low' | 'medium' | 'high';
}

export function VerificationProgress({ progress, riskBand }: VerificationProgressProps) {
  const riskLabel =
    riskBand === 'high' ? 'High risk' : riskBand === 'medium' ? 'Medium risk' : 'Low risk';

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">Verification progress</CardTitle>
        <Badge variant="outline" className="gap-1">
          <ShieldAlert className="h-3 w-3" />
          {riskLabel}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {progress.completed} of {progress.total} checks complete
            </span>
            <span>{progress.percent}%</span>
          </div>
          <Progress value={progress.percent} />
          {progress.etaMinutes > 0 && progress.percent < 100 ? (
            <p className="text-xs text-muted-foreground">
              About {progress.etaMinutes} minute(s) remaining for a straightforward application.
            </p>
          ) : null}
        </div>

        <ul className="space-y-2">
          {progress.steps.map(step => {
            const meta = STATUS_META[step.status];
            const Icon = meta.Icon;
            return (
              <li
                key={step.id}
                className="flex items-start justify-between gap-3 rounded-md border border-border/60 p-3"
              >
                <div className="flex items-start gap-2">
                  <Icon className="mt-0.5 h-4 w-4 text-muted-foreground" />
                  <div>
                    <p className="text-sm font-medium">{step.label}</p>
                    {step.failureReason ? (
                      <p className="text-xs text-red-600">{step.failureReason}</p>
                    ) : null}
                  </div>
                </div>
                <Badge className={meta.className}>{meta.label}</Badge>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}