import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { AlertCircle, CheckCircle2, LoaderCircle, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { supabase } from '../utils/supabase/client';

type OAuthAuthorizationRequest = {
  authorization_id: string;
  client: { name?: string | null };
  redirect_uri: string;
  scope?: string | null;
};

type Decision = 'approve' | 'deny';

function getSafeOAuthRedirect(value: string, registeredRedirectUri?: string): string | null {
  try {
    const target = new URL(value);
    if (['javascript:', 'data:', 'file:', 'blob:', 'vbscript:'].includes(target.protocol)) { return null; }
    if (target.username || target.password) { return null; }

    // Supabase Auth validates redirect URIs against the registered OAuth client.
    // For approve/deny responses, also bind the returned URL to the exact URI
    // shown on the consent screen. This supports registered native deep links.
    if (registeredRedirectUri) {
      const registered = new URL(registeredRedirectUri);
      if (
        target.protocol !== registered.protocol ||
        target.hostname !== registered.hostname ||
        target.port !== registered.port ||
        target.pathname !== registered.pathname ||
        target.username !== registered.username ||
        target.password !== registered.password
      ) { return null; }

      for (const [key, expectedValue] of registered.searchParams.entries()) {
        if (!target.searchParams.getAll(key).includes(expectedValue)) { return null; }
      }
      if (registered.hash && target.hash !== registered.hash) { return null; }
    }

    return target.toString();
  } catch {
    return null;
  }
}

const COPY = {
  en: {
    eyebrow: 'WASEL IDENTITY',
    title: 'Authorize this application?',
    intro: 'This application is requesting access to your Wasel account.',
    client: 'Application',
    redirect: 'Verified callback address',
    permissions: 'Requested permissions',
    approve: 'Approve access',
    deny: 'Deny',
    loading: 'Checking your authorization request…',
    signingIn: 'Redirecting you to sign in…',
    missing: 'No authorization request was provided. Start again from the application you want to connect.',
    notConfigured: 'Wasel authentication is not configured. Please try again later.',
    loadError: 'We could not verify this authorization request. It may have expired or already been used.',
    decisionError: 'We could not process your decision. Please restart the connection from the requesting application.',
    unsafeRedirect: 'The identity service returned an invalid callback address. The request has been stopped for your protection.',
    signedIn: 'Your Wasel account is securely connected to this consent request.',
    scopes: {
      openid: 'Confirm your Wasel account identity',
      email: 'View your email address',
      profile: 'View your basic profile information',
      phone: 'View your phone number',
    },
  },
  ar: {
    eyebrow: 'هوية واصل',
    title: 'هل تريد السماح لهذا التطبيق؟',
    intro: 'يطلب هذا التطبيق الوصول إلى حسابك في واصل.',
    client: 'التطبيق',
    redirect: 'عنوان العودة المعتمد',
    permissions: 'الصلاحيات المطلوبة',
    approve: 'الموافقة على الوصول',
    deny: 'رفض',
    loading: 'جارٍ التحقق من طلب التفويض…',
    signingIn: 'جارٍ تحويلك إلى تسجيل الدخول…',
    missing: 'لم يتم توفير طلب تفويض. ابدأ مجدداً من التطبيق الذي تريد ربطه.',
    notConfigured: 'خدمة تسجيل الدخول في واصل غير مهيأة. يرجى المحاولة لاحقاً.',
    loadError: 'تعذر التحقق من طلب التفويض. ربما انتهت صلاحيته أو تم استخدامه مسبقاً.',
    decisionError: 'تعذرت معالجة اختيارك. أعد بدء الربط من التطبيق الطالب.',
    unsafeRedirect: 'أعاد مزود الهوية عنوان عودة غير صالح. تم إيقاف الطلب لحمايتك.',
    signedIn: 'تم التحقق من حساب واصل المرتبط بطلب التفويض.',
    scopes: {
      openid: 'تأكيد هوية حسابك في واصل',
      email: 'عرض عنوان بريدك الإلكتروني',
      profile: 'عرض معلومات ملفك الشخصي الأساسية',
      phone: 'عرض رقم هاتفك',
    },
  },
} as const;

export default function OAuthConsent() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { language } = useLanguage();
  const copy = language === 'ar' ? COPY.ar : COPY.en;
  const authorizationId = searchParams.get('authorization_id')?.trim() ?? '';
  const returnTo = useMemo(() => {
    if (typeof window === 'undefined') { return '/oauth/consent'; }
    return `${window.location.pathname}${window.location.search}`;
  }, []);
  const [request, setRequest] = useState<OAuthAuthorizationRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [redirectingToSignIn, setRedirectingToSignIn] = useState(false);
  const [submitting, setSubmitting] = useState<Decision | null>(null);
  const [error, setError] = useState('');

  const scopeList = useMemo(
    () => (request?.scope ?? '').split(/\s+/).filter(Boolean),
    [request?.scope],
  );

  useEffect(() => {
    let active = true;

    const loadRequest = async () => {
      if (!authorizationId) {
        setError(copy.missing);
        setLoading(false);
        return;
      }
      if (!supabase) {
        setError(copy.notConfigured);
        setLoading(false);
        return;
      }

      try {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError) { throw userError; }
        if (!userData.user) {
          if (active) { setRedirectingToSignIn(true); }
          navigate(`/app/auth?returnTo=${encodeURIComponent(returnTo)}`, { replace: true });
          return;
        }

        const { data, error: detailsError } =
          await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
        if (detailsError || !data) { throw detailsError ?? new Error('Missing authorization details'); }

        if ('authorization_id' in data) {
          if (active) { setRequest(data as OAuthAuthorizationRequest); }
          return;
        }

        if ('redirect_url' in data && typeof data.redirect_url === 'string') {
          const destination = getSafeOAuthRedirect(data.redirect_url);
          if (!destination) { throw new Error('Unsafe OAuth redirect'); }
          window.location.replace(destination);
          return;
        }

        throw new Error('Unrecognized authorization response');
      } catch {
        if (active) { setError(copy.loadError); }
      } finally {
        if (active) { setLoading(false); }
      }
    };

    void loadRequest();
    return () => { active = false; };
  }, [authorizationId, copy.loadError, copy.missing, copy.notConfigured, navigate, returnTo]);

  const handleDecision = useCallback(async (decision: Decision) => {
    if (!authorizationId || !supabase || !request || submitting) { return; }
    setError('');
    setSubmitting(decision);
    try {
      const result = decision === 'approve'
        ? await supabase.auth.oauth.approveAuthorization(authorizationId)
        : await supabase.auth.oauth.denyAuthorization(authorizationId);
      if (result.error || !result.data?.redirect_url) {
        throw result.error ?? new Error('Missing OAuth redirect');
      }

      const destination = getSafeOAuthRedirect(result.data.redirect_url, request.redirect_uri);
      if (!destination) {
        setError(copy.unsafeRedirect);
        setSubmitting(null);
        return;
      }
      window.location.assign(destination);
    } catch {
      setError(copy.decisionError);
      setSubmitting(null);
    }
  }, [authorizationId, copy.decisionError, request, submitting]);

  const isArabic = language === 'ar';

  return (
    <main
      dir={isArabic ? 'rtl' : 'ltr'}
      className="min-h-screen flex items-center justify-center bg-background px-4 py-10 text-foreground"
    >
      <section className="w-full max-w-xl rounded-3xl border border-border bg-card p-6 shadow-2xl sm:p-9">
        <div className="mb-7 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ShieldCheck size={26} aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-bold tracking-[0.18em] text-primary">{copy.eyebrow}</p>
            <p className="text-sm text-muted-foreground">Wasel • Secure account access</p>
          </div>
        </div>

        {loading || redirectingToSignIn ? (
          <div className="flex min-h-48 flex-col items-center justify-center gap-4 text-center" role="status">
            <LoaderCircle className="animate-spin text-primary" size={32} aria-hidden="true" />
            <p className="text-sm text-muted-foreground">{redirectingToSignIn ? copy.signingIn : copy.loading}</p>
          </div>
        ) : error && !request ? (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-5" role="alert">
            <AlertCircle className="mb-3 text-destructive" size={24} aria-hidden="true" />
            <h1 className="text-lg font-bold">{copy.title}</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{error}</p>
            <button
              type="button"
              onClick={() => navigate('/app/auth', { replace: true })}
              className="mt-5 min-h-11 rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
            >
              {isArabic ? 'العودة إلى تسجيل الدخول' : 'Back to sign in'}
            </button>
          </div>
        ) : request ? (
          <>
            <div className="mb-6">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary">
                <CheckCircle2 size={17} aria-hidden="true" />
                {copy.signedIn}
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{copy.title}</h1>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">{copy.intro}</p>
            </div>

            <div className="space-y-4 rounded-2xl border border-border bg-background/60 p-4 sm:p-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{copy.client}</p>
                <p className="mt-1 break-words text-lg font-bold">{request.client?.name || 'Unknown application'}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{copy.redirect}</p>
                <code className="mt-1 block break-all text-xs leading-5 text-muted-foreground">{request.redirect_uri}</code>
              </div>
              {scopeList.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{copy.permissions}</p>
                  <ul className="space-y-2">
                    {scopeList.map(scope => (
                      <li key={scope} className="flex items-start gap-2 text-sm">
                        <CheckCircle2 className="mt-0.5 shrink-0 text-primary" size={16} aria-hidden="true" />
                        <span>{copy.scopes[scope as keyof typeof copy.scopes] ?? scope}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {error && (
              <p className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm" role="alert">
                {error}
              </p>
            )}

            <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => void handleDecision('deny')}
                disabled={submitting !== null}
                className="min-h-12 flex-1 rounded-xl border border-border px-5 text-sm font-bold transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting === 'deny' ? <LoaderCircle className="mx-auto animate-spin" size={19} /> : copy.deny}
              </button>
              <button
                type="button"
                onClick={() => void handleDecision('approve')}
                disabled={submitting !== null}
                className="min-h-12 flex-1 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting === 'approve' ? <LoaderCircle className="mx-auto animate-spin" size={19} /> : copy.approve}
              </button>
            </div>
            <p className="mt-5 text-center text-xs leading-5 text-muted-foreground">
              {isArabic
                ? 'لا توافق إلا إذا كنت تثق بالتطبيق وتفهم الصلاحيات المطلوبة.'
                : 'Only approve applications you trust and permissions you understand.'}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{copy.loadError}</p>
        )}
      </section>
    </main>
  );
}
