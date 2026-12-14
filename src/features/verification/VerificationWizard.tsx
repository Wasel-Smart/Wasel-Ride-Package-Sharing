import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  LoaderCircle,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Progress } from '../../components/ui/progress';
import { supabase } from '../../utils/supabase/client';
import { computeVerificationProgress, type VerificationCheck, type VerificationDecision } from '../../domain/verification';
import {
  getVerificationProgress,
  submitVerification,
  type VerificationDocumentInput,
} from '../../services/verification';
import { DocumentUpload } from '../../components/verification/DocumentUpload';
import { OTPInput } from '../../components/verification/OTPInput';
import { Confetti } from '../../components/verification/Confetti';
import { useLanguage } from '../../contexts/LanguageContext';
import { confirmTrustPhoneVerification, startTrustPhoneVerification } from '../../services/trustCenter';

type DocType = VerificationDocumentInput['type'];

interface DocumentRequirement {
  type: DocType;
  label: string;
  description: string;
  accept: string;
  icon: React.ReactNode;
  why: string;
  captureMode: 'camera' | 'upload' | 'both';
  required: boolean;
}

const DOCUMENT_REQUIREMENTS: DocumentRequirement[] = [
  {
    type: 'identity',
    label: 'National ID / Passport',
    description: 'Front and back of your government-issued ID',
    accept: 'image/jpeg,image/png,image/webp,application/pdf',
    icon: <FileText className="h-5 w-5" />,
    why: 'We verify your legal identity to keep the platform safe for everyone.',
    captureMode: 'both',
    required: true,
  },
  {
    type: 'selfie',
    label: 'Live Selfie',
    description: 'A clear photo of your face for biometric matching',
    accept: 'image/jpeg,image/png,image/webp',
    icon: <Camera className="h-5 w-5" />,
    why: 'We match your selfie to your ID photo to confirm it\'s really you.',
    captureMode: 'camera',
    required: true,
  },
  {
    type: 'driving_licence',
    label: 'Driving Licence',
    description: 'Valid driving licence (front and back)',
    accept: 'image/*,application/pdf',
    icon: <FileText className="h-5 w-5" />,
    why: 'Required to confirm you\'re legally permitted to drive.',
    captureMode: 'both',
    required: true,
  },
  {
    type: 'vehicle_registration',
    label: 'Vehicle Registration',
    description: 'Current vehicle registration document',
    accept: 'image/*,application/pdf',
    icon: <FileText className="h-5 w-5" />,
    why: 'Confirms the vehicle is registered to you and road-legal.',
    captureMode: 'both',
    required: true,
  },
  {
    type: 'insurance',
    label: 'Insurance Document',
    description: 'Valid insurance policy for the vehicle',
    accept: 'image/*,application/pdf',
    icon: <FileText className="h-5 w-5" />,
    why: 'Ensures passengers and you are covered in case of incidents.',
    captureMode: 'both',
    required: true,
  },
  {
    type: 'inspection',
    label: 'Inspection Certificate',
    description: 'Latest vehicle safety inspection',
    accept: 'image/*,application/pdf',
    icon: <FileText className="h-5 w-5" />,
    why: 'Confirms your vehicle meets safety standards for carrying passengers.',
    captureMode: 'both',
    required: true,
  },
];

type WizardStep =
  | 'welcome'
  | 'contact'
  | 'documents'
  | 'vehicle'
  | 'review'
  | 'processing'
  | 'complete';

interface RunState {
  runId: string;
  status: string;
  decision: VerificationDecision | null;
  riskScore: number;
  riskBand: 'low' | 'medium' | 'high';
  checks: VerificationCheck[];
  failureReasons: string[];
}

const STORAGE_KEY = 'wasel_verification_wizard_state';

interface PersistedState {
  step: WizardStep;
  phoneNumber: string;
  phoneVerified: boolean;
  licenceNumber: string;
  licenceCategories: string;
  plateNumber: string;
  insurancePolicy: string;
  documents: Record<string, File | null>;
  completedAt: string | null;
}

const INITIAL_STATE: PersistedState = {
  step: 'welcome',
  phoneNumber: '',
  phoneVerified: false,
  licenceNumber: '',
  licenceCategories: 'B',
  plateNumber: '',
  insurancePolicy: '',
  documents: {},
  completedAt: null,
};

function loadPersistedState(): PersistedState {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as { step?: unknown };
      const steps: WizardStep[] = ['welcome', 'contact', 'documents', 'vehicle', 'review', 'processing', 'complete'];
      const requestedStep = steps.includes(parsed.step as WizardStep) ? parsed.step as WizardStep : INITIAL_STATE.step;
      // Only restore early steps. Later steps depend on files and identity data
      // that are intentionally kept out of browser storage.
      const step: WizardStep = requestedStep === 'contact' ? 'contact' : 'welcome';
      return { ...INITIAL_STATE, step };
    }
  } catch {
    // Continue with a blank, in-memory verification state when storage is blocked.
  }
  return INITIAL_STATE;
}

function savePersistedState(state: PersistedState) {
  try {
    // Identity, vehicle, insurance and contact information stay in memory only.
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ step: state.step }));
  } catch {
    // Verification can still proceed without saving the last safe step.
  }
}

function clearPersistedState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Removing stale progress is best-effort when browser storage is unavailable.
  }
}

interface VerificationWizardProps {
  onComplete?: () => void;
  initialStep?: WizardStep;
}

export function VerificationWizard({ onComplete, initialStep }: VerificationWizardProps) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const isRtl = language === 'ar';

  const [persisted, setPersisted] = useState<PersistedState>(() => {
    const loaded = loadPersistedState();
    if (initialStep && initialStep !== 'welcome') {
      return { ...loaded, step: initialStep };
    }
    return loaded;
  });
  const [run, setRun] = useState<RunState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showConfetti, setShowConfetti] = useState(false);
  const [phoneCodeSent, setPhoneCodeSent] = useState(false);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const completionNotified = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const response = await getVerificationProgress();
      if (response) {
        setRun({
          runId: response.runId,
          status: response.status,
          decision: response.decision,
          riskScore: response.riskScore,
          riskBand: response.riskBand,
          checks: response.checks,
          failureReasons: response.failureReasons,
        });
        if (response.status === 'pending' || response.status === 'processing' || response.status === 'needs_review') {
          setPersisted(prev => ({ ...prev, step: 'processing' }));
        }
        if (response.status === 'approved') {
          setPersisted(prev => ({ ...prev, step: 'complete', completedAt: new Date().toISOString() }));
          setShowConfetti(true);
          setTimeout(() => setShowConfetti(false), 5000);
          if (!completionNotified.current) {
            completionNotified.current = true;
            onComplete?.();
          }
        }
      } else {
        setRun(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load verification status.');
    } finally {
      setLoading(false);
    }
  }, [onComplete]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const active = run && (run.status === 'pending' || run.status === 'processing' || run.status === 'needs_review');
  useEffect(() => {
    if (!active) {return;}
    const timer = setInterval(() => void refresh(), 5000);
    return () => clearInterval(timer);
  }, [active, refresh]);

  const updateState = useCallback((updates: Partial<PersistedState>) => {
    setPersisted(prev => {
      const next = { ...prev, ...updates };
      savePersistedState(next);
      return next;
    });
  }, []);

  const uploadDocument = async (type: DocType, file: File, userId: string): Promise<string> => {
    if (!supabase) {throw new Error('Document storage is not configured.');}
    const mimeType = file.type.toLowerCase();
    const extensionByMime: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'application/pdf': 'pdf',
    };
    const ext = extensionByMime[mimeType];
    const allowedType = type === 'selfie' ? mimeType.startsWith('image/') : Boolean(ext);
    if (!ext || !allowedType) {
      throw new Error('Upload a JPG, PNG, WebP image, or PDF document. Selfies must be images.');
    }
    if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
      throw new Error('Each verification document must be between 1 byte and 10 MB.');
    }
    const path = `${userId}/${crypto.randomUUID()}-${type}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from('verification-documents')
      .upload(path, file, { upsert: false, contentType: mimeType });
    if (uploadError) {throw uploadError;}
    return path;
  };

  const handleSubmit = async () => {
    setError(null);
    if (!supabase) {
      setError('Verification is unavailable until document storage is configured.');
      return;
    }
    if (persisted.licenceNumber.trim().length < 4) {
      setError(t('verification.enterValidLicence'));
      return;
    }
    if (!persisted.plateNumber.trim()) {
      setError(t('verification.enterPlateNumber'));
      return;
    }

    const missing = DOCUMENT_REQUIREMENTS.filter(d => d.required && !persisted.documents[d.type]);
    if (missing.length > 0) {
      setError(t('verification.uploadMissing', { docs: missing.map(d => d.label).join(', ') }));
      return;
    }

    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) {throw new Error(t('verification.signInAgain'));}

      const documents: VerificationDocumentInput[] = [];
      for (const doc of DOCUMENT_REQUIREMENTS) {
        const file = persisted.documents[doc.type];
        if (!file) {continue;}
        const checksum = await crypto.subtle
          .digest('SHA-256', await file.arrayBuffer())
          .then(buf => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join(''))
          .catch(() => undefined);
        const storagePath = await uploadDocument(doc.type, file, userId);
        documents.push({ type: doc.type, storagePath, mimeType: file.type, checksum });
      }

      await submitVerification({
        documents,
        licence: {
          number: persisted.licenceNumber.trim(),
          categories: persisted.licenceCategories.split(',').map(c => c.trim().toUpperCase()).filter(Boolean),
        },
        vehicle: { plateNumber: persisted.plateNumber.trim(), insurancePolicyNumber: persisted.insurancePolicy.trim() },
      });
      await refresh();
      updateState({ step: 'processing' });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('verification.submissionFailed'));
    }
  };

  const progress = run ? computeVerificationProgress(run.checks, run.decision) : null;
  const canGoNext = () => {
    switch (persisted.step) {
      case 'welcome': return true;
      case 'contact': return persisted.phoneVerified;
      case 'documents': return DOCUMENT_REQUIREMENTS.every(d => !d.required || persisted.documents[d.type]);
      case 'vehicle': return persisted.licenceNumber.trim().length >= 4 && persisted.plateNumber.trim().length > 0;
      case 'review': return true;
      default: return false;
    }
  };

  const renderStep = () => {
    switch (persisted.step) {
      case 'welcome': return renderWelcome();
      case 'contact': return renderContact();
      case 'documents': return renderDocuments();
      case 'vehicle': return renderVehicle();
      case 'review': return renderReview();
      case 'processing': return renderProcessing();
      case 'complete': return renderComplete();
    }
  };

  const renderWelcome = () => (
    <Card className="text-center">
      <CardContent className="py-12 px-6 space-y-6">
        <div className="mx-auto w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center">
          <ShieldCheck className="h-10 w-10 text-primary" />
        </div>
        <div>
          <h2 className="text-2xl font-semibold">{t('verification.welcomeTitle')}</h2>
          <p className="mt-2 text-muted-foreground">{t('verification.welcomeDescription')}</p>
        </div>
        <ul className="text-left space-y-3 text-sm" role="list">
          {[
            'verification.benefitIdentity',
            'verification.benefitSafety',
            'verification.benefitTrust',
            'verification.benefitSpeed',
          ].map(key => (
            <li key={key} className="flex items-start gap-2 text-muted-foreground">
              <CheckCircle2 className="h-5 w-5 text-emerald-500 flex-shrink-0 mt-0.5" />
              <span>{t(key)}</span>
            </li>
          ))}
        </ul>
        <div className="flex gap-3 justify-center">
          <Button onClick={() => updateState({ step: 'contact' })} size="lg" className="gap-2 min-w-[200px]">
            <ArrowRight className="h-4 w-4" /> {t('verification.getStarted')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t('verification.estimatedTime')}</p>
      </CardContent>
    </Card>
  );

  const renderContact = () => (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('verification.contactTitle')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('verification.contactDescription')}</p>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-4">
          <label className="block text-sm font-medium">{t('verification.phoneNumber')}</label>
          <div className="relative">
            <input
              type="tel"
              value={persisted.phoneNumber}
              onChange={e => {
                setPhoneCodeSent(false);
                updateState({ phoneNumber: e.target.value, phoneVerified: false });
              }}
              placeholder="+962 7X XXX XXXX"
              className="w-full rounded-md border border-border bg-background p-3 pl-10 text-base"
              dir="ltr"
            />
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">+962</span>
          </div>
        </div>

        {!persisted.phoneVerified ? (
          <div className="space-y-4">
            <Button
              onClick={async () => {
                if (!persisted.phoneNumber.trim()) {
                  setError(t('verification.enterPhoneFirst'));
                  return;
                }
                try {
                  setError(null);
                  setPhoneBusy(true);
                  const response = await startTrustPhoneVerification({ phoneNumber: persisted.phoneNumber });
                  updateState({ phoneNumber: response.phoneNumber, phoneVerified: false });
                  setPhoneCodeSent(true);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Failed to send code');
                } finally {
                  setPhoneBusy(false);
                }
              }}
              className="w-full gap-2"
              disabled={!persisted.phoneNumber.trim() || phoneBusy}
            >
              {phoneBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
              {t('verification.sendCode')}
            </Button>
            <OTPInput
              length={6}
              onComplete={async code => {
                try {
                  setError(null);
                  setPhoneBusy(true);
                  await confirmTrustPhoneVerification({ code });
                  updateState({ phoneVerified: true });
                  setPhoneCodeSent(false);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Invalid code');
                } finally {
                  setPhoneBusy(false);
                }
              }}
              autoFocus
              disabled={!phoneCodeSent || phoneBusy}
              onResend={async () => {
                try {
                  setError(null);
                  setPhoneBusy(true);
                  const response = await startTrustPhoneVerification({ phoneNumber: persisted.phoneNumber });
                  updateState({ phoneNumber: response.phoneNumber, phoneVerified: false });
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Failed to resend code');
                } finally {
                  setPhoneBusy(false);
                }
              }}
            />
            <p className="text-xs text-muted-foreground text-center">
              {t('verification.codeSentTo', { phone: persisted.phoneNumber })}
            </p>
          </div>
        ) : (
          <div className="text-center py-4">
            <div className="mx-auto w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center mb-3">
              <CheckCircle2 className="h-6 w-6 text-emerald-600" />
            </div>
            <p className="text-sm font-medium text-emerald-700">{t('verification.phoneVerified')}</p>
            <p className="text-xs text-muted-foreground mt-1">{persisted.phoneNumber}</p>
            <Button variant="ghost" size="sm" onClick={() => updateState({ phoneVerified: false })} className="mt-2">
              {t('verification.changeNumber')}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );

  const renderDocuments = () => (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('verification.documentsTitle')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('verification.documentsDescription')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {DOCUMENT_REQUIREMENTS.map(doc => (
            <DocumentUpload
              key={doc.type}
              requirement={doc}
              file={persisted.documents[doc.type] || null}
              onChange={file => updateState({ documents: { ...persisted.documents, [doc.type]: file } })}
              disabled={run?.status === 'processing'}
            />
          ))}
        </div>
        <p className="text-xs text-muted-foreground text-center">
          {t('verification.encryptedStorage')}
        </p>
      </CardContent>
    </Card>
  );

  const renderVehicle = () => (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('verification.vehicleTitle')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('verification.vehicleDescription')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">{t('verification.licenceNumber')}</span>
            <input
              className="w-full rounded-md border border-border bg-background p-2"
              value={persisted.licenceNumber}
              onChange={e => updateState({ licenceNumber: e.target.value })}
              placeholder={t('verification.licenceNumberPlaceholder')}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">{t('verification.licenceCategories')}</span>
            <input
              className="w-full rounded-md border border-border bg-background p-2"
              value={persisted.licenceCategories}
              onChange={e => updateState({ licenceCategories: e.target.value })}
              placeholder="B, C, D"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">{t('verification.plateNumber')}</span>
            <input
              className="w-full rounded-md border border-border bg-background p-2"
              value={persisted.plateNumber}
              onChange={e => updateState({ plateNumber: e.target.value })}
              placeholder={t('verification.plateNumberPlaceholder')}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">{t('verification.insurancePolicy')}</span>
            <input
              className="w-full rounded-md border border-border bg-background p-2"
              value={persisted.insurancePolicy}
              onChange={e => updateState({ insurancePolicy: e.target.value })}
              placeholder={t('verification.insurancePolicyPlaceholder')}
            />
          </label>
        </div>
      </CardContent>
    </Card>
  );

  const renderReview = () => (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('verification.reviewTitle')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('verification.reviewDescription')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-3">
          <div className="rounded-md border border-border p-3 text-sm">
            <p className="font-medium">{t('verification.contactInfo')}</p>
            <p className="text-muted-foreground font-mono text-xs">{persisted.phoneNumber}</p>
          </div>
          <div className="rounded-md border border-border p-3 text-sm">
            <p className="font-medium">{t('verification.licenceInfo')}</p>
            <p className="text-muted-foreground font-mono text-xs">{persisted.licenceNumber} ({persisted.licenceCategories})</p>
          </div>
          <div className="rounded-md border border-border p-3 text-sm">
            <p className="font-medium">{t('verification.vehicleInfo')}</p>
            <p className="text-muted-foreground font-mono text-xs">{persisted.plateNumber}</p>
          </div>
          <div className="rounded-md border border-border p-3 text-sm">
            <p className="font-medium">{t('verification.documentsSubmitted')}</p>
            <p className="text-muted-foreground text-xs">
              {Object.keys(persisted.documents).filter(k => persisted.documents[k]).length} / {DOCUMENT_REQUIREMENTS.length}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <AlertCircle className="h-3 w-3" />
          <span>{t('verification.reviewNotice')}</span>
        </div>
        <Button onClick={handleSubmit} disabled={!canGoNext()} className="w-full gap-2" size="lg">
          <Upload className="h-4 w-4" /> {t('verification.submitForReview')}
        </Button>
      </CardContent>
    </Card>
  );

  const renderProcessing = () => (
    <Card className="text-center">
      <CardContent className="py-12 px-6 space-y-6">
        <LoaderCircle className="mx-auto h-12 w-12 animate-spin text-primary" />
        <div>
          <h2 className="text-xl font-semibold">{t('verification.processingTitle')}</h2>
          <p className="mt-2 text-muted-foreground">{t('verification.processingDescription')}</p>
        </div>
        {progress && (
          <div className="space-y-2">
            <Progress value={progress.percent} className="h-3" />
            <p className="text-sm text-muted-foreground">
              {t('verification.checksComplete', { completed: progress.completed, total: progress.total })}
            </p>
            {progress.etaMinutes > 0 && (
              <p className="text-xs text-muted-foreground">
                {t('verification.etaMinutes', { minutes: progress.etaMinutes })}
              </p>
            )}
          </div>
        )}
        <ul className="text-left space-y-2 text-sm" role="list">
          {progress?.steps.map(step => (
            <li key={step.id} className="flex items-center gap-2">
              {step.status === 'passed' && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
              {step.status === 'processing' && <LoaderCircle className="h-4 w-4 animate-spin text-primary" />}
              {step.status === 'pending' && <span className="h-4 w-4 rounded-full border border-border" />}
              <span className="capitalize">{step.label}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );

  const renderComplete = () => (
    <Card className="border-emerald-500/40 bg-emerald-500/10 text-center">
      <CardContent className="py-12 px-6 space-y-6">
        <Confetti />
        <div className="mx-auto w-20 h-20 rounded-full bg-emerald-100 flex items-center justify-center">
          <CheckCircle2 className="h-10 w-10 text-emerald-600" />
        </div>
        <div>
          <h2 className="text-2xl font-semibold text-emerald-700">{t('verification.completeTitle')}</h2>
          <p className="mt-2 text-emerald-600">{t('verification.completeDescription')}</p>
        </div>
        <div className="flex gap-3 justify-center">
          <Button asChild size="lg" className="gap-2 min-w-[200px]">
            <Link to="/app/offer-ride">{t('verification.createRide')}</Link>
          </Button>
          <Button variant="outline" size="lg" onClick={() => navigate('/app/trust')} className="min-w-[200px]">
            {t('verification.viewTrustCenter')}
          </Button>
        </div>
        <Button variant="ghost" onClick={() => { clearPersistedState(); updateState(INITIAL_STATE); }} className="text-xs">
          {t('verification.startNew')}
        </Button>
      </CardContent>
    </Card>
  );

  const stepOrder: WizardStep[] = ['welcome', 'contact', 'documents', 'vehicle', 'review', 'processing', 'complete'];
  const currentIndex = stepOrder.indexOf(persisted.step);
  const isFirst = currentIndex === 0;
  const isLast = currentIndex === stepOrder.length - 1;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6" role="main" aria-label={t('verification.ariaLabel')}>
      {showConfetti && <Confetti />}
      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4" />
          <span>{error}</span>
          <Button variant="ghost" size="icon" onClick={() => setError(null)} className="ml-auto">
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground justify-center py-8">
          <LoaderCircle className="h-4 w-4 animate-spin" /> {t('verification.loading')}
        </div>
      ) : (
        <>
          {run && run.status === 'approved' && persisted.step !== 'complete' && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="complete-title">
              <div className="bg-card rounded-2xl p-8 max-w-md w-full text-center space-y-4">
                <Confetti />
                <CheckCircle2 className="mx-auto h-16 w-16 text-emerald-500" />
                <h2 id="complete-title" className="text-2xl font-semibold">{t('verification.completeTitle')}</h2>
                <p className="text-muted-foreground">{t('verification.completeDescription')}</p>
                <Button asChild size="lg" className="w-full gap-2" onClick={() => { updateState({ step: 'complete' }); }}>
                  <Link to="/app/offer-ride">{t('verification.createRide')}</Link>
                </Button>
              </div>
            </div>
          )}

          <div className="space-y-6" style={{ minHeight: 400 }}>
            {renderStep()}
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-border/50">
            <Button
              variant="outline"
              onClick={() => updateState({ step: stepOrder[currentIndex - 1] })}
              disabled={isFirst || persisted.step === 'processing' || persisted.step === 'complete'}
              className="gap-2"
              aria-label={t('verification.previousStep')}
            >
              <ChevronLeft className="h-4 w-4" />
              <span>{t('verification.back')}</span>
            </Button>

            <div className="flex items-center gap-2 text-xs text-muted-foreground" aria-hidden="true">
              {stepOrder.map((s, i) => (
                <span key={s} className={`px-2 py-1 rounded transition-colors ${i === currentIndex ? 'bg-primary text-primary-foreground font-medium' : 'text-muted-foreground'}`}>
                  {i + 1}
                </span>
              ))}
            </div>

            <Button
              onClick={() => {
                if (persisted.step === 'review') {
                  handleSubmit();
                } else if (!isLast) {
                  updateState({ step: stepOrder[currentIndex + 1] });
                }
              }}
              disabled={!canGoNext() || persisted.step === 'processing' || persisted.step === 'complete'}
              className="gap-2 ml-auto"
              aria-label={t('verification.nextStep')}
            >
              {persisted.step === 'review' ? (
                <>
                  <Upload className="h-4 w-4" />
                  {t('verification.submitForReview')}
                </>
              ) : (
                <>
                  <span>{t('verification.next')}</span>
                  <ChevronRight className="h-4 w-4" />
                </>
              )}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

export default VerificationWizard;
