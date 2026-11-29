import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { AlertCircle, CheckCircle2, LoaderCircle, Upload } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { supabase } from '../../utils/supabase/client';
import {
  computeVerificationProgress,
  type VerificationCheck,
  type VerificationDecision,
} from '../../domain/verification';
import {
  getVerificationProgress,
  submitVerification,
  type VerificationDocumentInput,
} from '../../services/verification';
import { VerificationProgress } from './VerificationProgress';

type DocType = VerificationDocumentInput['type'];

const REQUIRED_DOCS: Array<{ type: DocType; label: string; accept: string }> = [
  { type: 'identity', label: 'National ID / Passport', accept: 'image/*,application/pdf' },
  { type: 'selfie', label: 'Live selfie', accept: 'image/*' },
  { type: 'driving_licence', label: 'Driving licence', accept: 'image/*,application/pdf' },
  { type: 'vehicle_registration', label: 'Vehicle registration', accept: 'image/*,application/pdf' },
  { type: 'insurance', label: 'Insurance document', accept: 'image/*,application/pdf' },
  { type: 'inspection', label: 'Inspection certificate', accept: 'image/*,application/pdf' },
];

interface RunState {
  runId: string;
  status: string;
  decision: VerificationDecision | null;
  riskScore: number;
  riskBand: 'low' | 'medium' | 'high';
  checks: VerificationCheck[];
  failureReasons: string[];
}

const POLL_INTERVAL_MS = 5000;

function toRunState(raw: Awaited<ReturnType<typeof getVerificationProgress>>): RunState | null {
  if (!raw) {
    return null;
  }
  return {
    runId: raw.runId,
    status: raw.status,
    decision: raw.decision,
    riskScore: raw.riskScore,
    riskBand: raw.riskBand,
    checks: raw.checks,
    failureReasons: raw.failureReasons,
  };
}

export default function VerificationPage() {
  const [run, setRun] = useState<RunState | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [licenceNumber, setLicenceNumber] = useState('');
  const [licenceCategories, setLicenceCategories] = useState('B');
  const [plateNumber, setPlateNumber] = useState('');
  const [insurancePolicy, setInsurancePolicy] = useState('');
  const filesRef = useRef<Record<string, File | null>>({});

  const refresh = useCallback(async () => {
    try {
      const next = toRunState(await getVerificationProgress());
      setRun(next);
      if (next) {
        setShowForm(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load verification status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const active = run && (run.status === 'pending' || run.status === 'processing' || run.status === 'needs_review');
  useEffect(() => {
    if (!active) {
      return;
    }
    const timer = setInterval(() => {
      void refresh();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [active, refresh]);

  const onFile = (type: DocType, file: File | null) => {
    filesRef.current[type] = file;
  };

  const uploadDocument = async (type: DocType, file: File, userId: string): Promise<string> => {
    if (!supabase) {
      throw new Error('Document storage is not configured.');
    }
    const ext = file.name.split('.').pop() ?? 'bin';
    const path = `${userId}/${crypto.randomUUID()}-${type}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from('verification-documents')
      .upload(path, file, { upsert: false, contentType: file.type || undefined });
    if (uploadError) {
      throw uploadError;
    }
    return path;
  };

  const onSubmit = async () => {
    setError(null);
    if (!supabase) {
      setError('Verification is unavailable until document storage is configured.');
      return;
    }
    if (licenceNumber.trim().length < 4) {
      setError('Enter a valid driving licence number.');
      return;
    }
    if (!plateNumber.trim()) {
      setError('Enter the vehicle plate number.');
      return;
    }
    const missing = REQUIRED_DOCS.filter(doc => !filesRef.current[doc.type]);
    if (missing.length > 0) {
      setError(`Upload: ${missing.map(d => d.label).join(', ')}.`);
      return;
    }

    setSubmitting(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) {
        throw new Error('Sign in again to submit verification.');
      }

      const documents: VerificationDocumentInput[] = [];
      for (const doc of REQUIRED_DOCS) {
        const file = filesRef.current[doc.type];
        if (!file) {
          continue;
        }
        const checksum = await crypto.subtle
          .digest('SHA-256', await file.arrayBuffer())
          .then(buf => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join(''))
          .catch(() => undefined);
        const storagePath = await uploadDocument(doc.type, file, userId);
        documents.push({ type: doc.type, storagePath, mimeType: file.type, checksum });
      }

      const result = await submitVerification({
        documents,
        licence: {
          number: licenceNumber.trim(),
          categories: licenceCategories.split(',').map(c => c.trim().toUpperCase()).filter(Boolean),
        },
        vehicle: { plateNumber: plateNumber.trim(), insurancePolicyNumber: insurancePolicy.trim() },
      });
      await refresh();
      setShowForm(false);
      void result;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const progress = run ? computeVerificationProgress(run.checks, run.decision) : null;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Driver verification</h1>
        <p className="text-sm text-muted-foreground">
          Complete identity, licence, vehicle and compliance checks. Straightforward applications are
          usually verified within 15 minutes.
        </p>
      </header>

      {error ? (
        <div className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600">
          <AlertCircle className="mt-0.5 h-4 w-4" />
          <span>{error}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 animate-spin" /> Loading verification status…
        </div>
      ) : null}

      {run && progress ? (
        <>
          <VerificationProgress progress={progress} riskBand={run.riskBand} />
          {run.status === 'approved' ? (
            <Card className="border-emerald-500/40 bg-emerald-500/10">
              <CardContent className="flex items-center gap-2 p-4 text-sm text-emerald-700">
                <CheckCircle2 className="h-5 w-5" />
                You are verified. Creating a new ride is now unlocked.
                <Button asChild size="sm" className="ml-auto">
                  <Link to="/app/offer-ride">Create a ride</Link>
                </Button>
              </CardContent>
            </Card>
          ) : null}
          {run.status === 'rejected' ? (
            <Card className="border-red-500/40 bg-red-500/10">
              <CardContent className="p-4 text-sm text-red-700">
                <p className="font-medium">Verification was not approved.</p>
                {run.failureReasons.length > 0 ? (
                  <ul className="mt-1 list-disc pl-5">
                    {run.failureReasons.map(reason => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                ) : null}
                <p className="mt-2">Correct the failed items and submit again.</p>
              </CardContent>
            </Card>
          ) : null}
          {run.status === 'needs_review' ? (
            <Card className="border-amber-500/40 bg-amber-500/10">
              <CardContent className="p-4 text-sm text-amber-700">
                Some checks need a manual review. The trust team will take a look — you will be notified
                once a decision is made.
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}

      {!run && !showForm ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Start verification</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              You will submit your identity, a live selfie, driving licence, vehicle registration,
              insurance and inspection documents.
            </p>
            <Button onClick={() => setShowForm(true)} className="gap-2">
              <Upload className="h-4 w-4" /> Begin verification
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {showForm && !run ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Submit documents</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="font-medium">Driving licence number</span>
                <input
                  className="w-full rounded-md border border-border bg-background p-2"
                  value={licenceNumber}
                  onChange={e => setLicenceNumber(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Licence categories</span>
                <input
                  className="w-full rounded-md border border-border bg-background p-2"
                  value={licenceCategories}
                  onChange={e => setLicenceCategories(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Vehicle plate number</span>
                <input
                  className="w-full rounded-md border border-border bg-background p-2"
                  value={plateNumber}
                  onChange={e => setPlateNumber(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Insurance policy number</span>
                <input
                  className="w-full rounded-md border border-border bg-background p-2"
                  value={insurancePolicy}
                  onChange={e => setInsurancePolicy(e.target.value)}
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {REQUIRED_DOCS.map(doc => (
                <label key={doc.type} className="space-y-1 text-sm">
                  <span className="font-medium">{doc.label}</span>
                  <input
                    type="file"
                    accept={doc.accept}
                    onChange={e => onFile(doc.type, e.target.files?.[0] ?? null)}
                    className="w-full text-xs"
                  />
                </label>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Button onClick={() => void onSubmit()} disabled={submitting} className="gap-2">
                {submitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Submit for verification
              </Button>
              <Button variant="ghost" onClick={() => setShowForm(false)} disabled={submitting}>
                Cancel
              </Button>
            </div>
            <Badge variant="outline">Encrypted storage · auto-retained for 1 year</Badge>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}