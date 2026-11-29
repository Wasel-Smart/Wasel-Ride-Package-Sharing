import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  FileCheck,
  Headphones,
  MailCheck,
  Package,
  Shield,
  Wallet,
} from 'lucide-react';
import { WaselButton } from '../../components/wasel-ui/WaselButton';
import { WaselDialog, WaselInput, WaselLogo } from '../../components/wasel-ui';
import { ProtectedPagePreview } from '../../components/system/ProtectedPagePreview';
import {
  MetricCard,
  PageHero,
  PageShell,
  SectionCard,
  StatusBadge,
} from '../../components/wasel-ui/WaselPagePrimitives';
import {
  FailureNotice,
  ReviewTimeline,
  StepCard,
  TrustActionRow,
  TrustOnboarding,
  TrustScoreDisplay,
  TrustScoreExplanation,
  TrustSkeleton,
  VerificationSteps,
  stateAccent,
} from './components';
import { useAuth } from '../../contexts/AuthContext';
import { deriveAccountTrustScoreFactors } from '../../domain/trust/score';
import { useLanguage } from '../../contexts/LanguageContext';
import { useLocalAuth } from '../../contexts/LocalAuth';
import { useIframeSafeNavigate } from '../../hooks/useIframeSafeNavigate';
import {
  confirmTrustPhoneVerification,
  enableTrustDriverMode,
  fetchReviewHistory,
  getTrustCenterStatus,
  resendTrustEmailConfirmation,
  startTrustPhoneVerification,
  submitTrustDriverDocuments,
} from '../../services/trustCenter';
import {
  buildFallbackTrustCenterStatus,
  type ReviewHistoryItem,
  type TrustCenterStatus,
  type TrustStepId,
  type TrustStepState,
} from '../../services/trustCenterModel';
import { evaluateTrustCapability } from '../../services/trustRules';
import { getDriverReadinessSummary } from '../../services/driverOnboarding';
import { C, F, R, SH, SPACE, TYPE, GRAD_AURORA } from '../../utils/wasel-ds';

function toErrorMessage ( error: unknown ): string {
  if ( error instanceof Error ) { return error.message; }
  return 'Trust Center request failed.';
}

function isNewUser ( status: TrustCenterStatus | null ): boolean {
  if ( !status ) { return false; }
  return status.completedSteps === 0 && status.nextStepId !== null;
}

function applyOptimisticStepUpdate (
  status: TrustCenterStatus,
  stepId: TrustStepId,
  newState: TrustStepState,
): TrustCenterStatus {
  const next = { ...status, steps: { ...status.steps } } as TrustCenterStatus;
  const stepKey = stepId as keyof TrustCenterStatus[ 'steps' ];
  if ( stepKey in next.steps ) {
    next.steps = {
      ...next.steps,
      [ stepKey ]: {
        ...next.steps[ stepKey ],
        state: newState,
      },
    };
  }
  const allSteps = Object.values( next.steps );
  next.completedSteps = allSteps.filter( ( s ) => s.state === 'completed' ).length;
  next.totalSteps = allSteps.length;
  next.nextStepId = ( () => {
    const ordered = [ next.steps.email, next.steps.phone, next.steps.driverDocuments, next.steps.walletStanding ];
    return ordered.find( ( s ) => s.state !== 'completed' )?.id ?? null;
  } )();
  next.blockedSteps = allSteps.filter( ( s ) => s.state === 'failed' ).map( ( s ) => s.id );
  return next;
}

function getStepBadge ( state: TrustStepState, t: ( key: string ) => string ) {
  switch ( state ) {
    case 'completed':
      return { label: t( 'trustCenterExpanded.completed' ), accent: C.green };
    case 'in_progress':
      return { label: t( 'trustCenterExpanded.inProgress' ), accent: 'var(--primary)' };
    case 'failed':
      return { label: t( 'trustCenterExpanded.failed' ), accent: 'var(--destructive)' };
    default:
      return { label: t( 'trustCenterExpanded.notStarted' ), accent: C.gold };
  }
}

function formatTimestamp ( value?: string | null ): string | null {
  if ( !value ) { return null; }
  const date = new Date( value );
  if ( Number.isNaN( date.getTime() ) ) { return null; }
  return date.toLocaleString();
}

function getTrustStepTitle ( stepId: string | null, t: ( key: string ) => string ): string {
  switch ( stepId ) {
    case 'email':
      return t( 'trustCenterExpanded.email' );
    case 'phone':
      return t( 'trustCenterExpanded.phone' );
    case 'driver_documents':
      return t( 'trustCenterExpanded.driverDocuments' );
    case 'wallet_standing':
      return t( 'trustCenterExpanded.walletStanding' );
    default:
      return t( 'trustCenterExpanded.ready' );
  }
}

function getNextTrustStepDetail (
  status: TrustCenterStatus | null,
  t: ( key: string ) => string,
): string {
  if ( !status?.nextStepId ) {
    return t( 'trustCenterExpanded.allCapabilitiesReady' );
  }

  switch ( status.nextStepId ) {
    case 'email':
      return status.steps.email.detail;
    case 'phone':
      return status.steps.phone.detail;
    case 'driver_documents':
      return status.steps.driverDocuments.detail;
    case 'wallet_standing':
      return status.steps.walletStanding.detail;
    default:
      return t( 'trustCenterExpanded.reviewFlowBelow' );
  }
}

export default function TrustCenterPage () {
  const { language, t } = useLanguage();
  const { refreshProfile } = useAuth();
  const { user, updateUser } = useLocalAuth();
  const nav = useIframeSafeNavigate();
  const ar = language === 'ar';
  const workflowRef = useRef<HTMLDivElement | null>( null );
  const contactRef = useRef<HTMLDivElement | null>( null );
  const documentsRef = useRef<HTMLDivElement | null>( null );
  const walletRef = useRef<HTMLDivElement | null>( null );

  const [ trustStatus, setTrustStatus ] = useState<TrustCenterStatus | null>( null );
  const [ statusLoading, setStatusLoading ] = useState( false );
  const [ initialLoading, setInitialLoading ] = useState( true );
  const [ actionKey, setActionKey ] = useState<string | null>( null );
  const [ phoneInput, setPhoneInput ] = useState( user?.phone ?? '' );
  const [ phoneCode, setPhoneCode ] = useState( '' );
  const [ licenseNumber, setLicenseNumber ] = useState( '' );
  const [ driverDocumentReference, setDriverDocumentReference ] = useState( '' );
  const [ confirmState, setConfirmState ] = useState<{
    open: boolean;
    title: string;
    description: string;
    onConfirm: () => void;
  }>( { open: false, title: '', description: '', onConfirm: () => { } } );
  const [ validationErrors, setValidationErrors ] = useState<Record<string, string | null>>( {} );
  const [ reviewHistory, setReviewHistory ] = useState<ReviewHistoryItem[]>( [] );
  const [ onboardingDismissed, setOnboardingDismissed ] = useState( false );
  const [ pendingSync, setPendingSync ] = useState( false );
  const [ driverActionError, setDriverActionError ] = useState<string | null>( null );
  const [ statusLoadError, setStatusLoadError ] = useState<string | null>( null );
  const previousStatusRef = useRef<TrustCenterStatus | null>( null );

  const fallbackStatus = useMemo(
    () => ( user ? buildFallbackTrustCenterStatus( user ) : null ),
    [ user ],
  );
  const effectiveStatus = trustStatus ?? ( user?.backendMode === 'demo' ? fallbackStatus : null );

  useEffect( () => {
    setPhoneInput( user?.phone ?? '' );
  }, [ user?.phone ] );

  useEffect( () => {
    if ( !effectiveStatus ) { return; }

    const existingLicense = effectiveStatus.steps.driverDocuments.meta?.licenseNumber;

    if ( existingLicense && !licenseNumber ) { setLicenseNumber( existingLicense ); }
  }, [ effectiveStatus, licenseNumber ] );

  useEffect( () => {
    const refreshProfileOnReturn = () => {
      if ( document.visibilityState === 'hidden' ) { return; }
      void refreshProfile().catch( () => {
        // Keep the server-side trust decision authoritative when offline.
      } );
    };
    window.addEventListener( 'focus', refreshProfileOnReturn );
    document.addEventListener( 'visibilitychange', refreshProfileOnReturn );
    return () => {
      window.removeEventListener( 'focus', refreshProfileOnReturn );
      document.removeEventListener( 'visibilitychange', refreshProfileOnReturn );
    };
  }, [ refreshProfile ] );

  const reloadTrustStatus = useCallback( async ( silent = false ) => {
    if ( !user ) { return; }
    if ( !silent ) { setStatusLoading( true ); }

    try {
      const nextStatus = await getTrustCenterStatus( user );
      setTrustStatus( nextStatus );
      previousStatusRef.current = nextStatus;
      setStatusLoadError( null );
    } catch ( error ) {
      if ( user.backendMode === 'demo' ) {
        const fallback = buildFallbackTrustCenterStatus( user );
        setTrustStatus( fallback );
        previousStatusRef.current = fallback;
      } else {
        setTrustStatus( null );
        previousStatusRef.current = null;
        setStatusLoadError( toErrorMessage( error ) );
      }
      if ( !silent ) {
        console.warn( '[Trust Center] Live status could not be loaded:', error );
      }
    } finally {
      if ( !silent ) { setStatusLoading( false ); }
      if ( silent ) { setInitialLoading( false ); }
    }
  }, [ user ] );

  const loadReviewHistory = useCallback( async () => {
    try {
      const items = await fetchReviewHistory();
      setReviewHistory( items );
    } catch {
      setReviewHistory( [] );
    }
  }, [] );

  const emailBadge = useMemo(
    () => getStepBadge( effectiveStatus?.steps.email.state ?? 'not_started', t ),
    [ t, effectiveStatus?.steps.email.state ],
  );
  const phoneBadge = useMemo(
    () => getStepBadge( effectiveStatus?.steps.phone.state ?? 'not_started', t ),
    [ t, effectiveStatus?.steps.phone.state ],
  );

  useEffect( () => {
    if ( !user ) {
      setTrustStatus( null );
      setInitialLoading( false );
      setReviewHistory( [] );
      return;
    }
    setInitialLoading( true );
    void reloadTrustStatus( true );
    void loadReviewHistory();
  }, [
    user?.id,
    user?.email,
    user?.phone,
    user?.emailVerified,
    user?.phoneVerified,
    user?.verificationLevel,
    user?.walletStatus,
    user?.role,
  ] );

  if ( !user ) {
    return <ProtectedPagePreview pathname="/app/trust" />;
  }

  const capabilityRows = [
    {
      title: t( 'trustCenterExpanded.postRides' ),
      icon: <BadgeCheck size={ 18 } />,
      gate: evaluateTrustCapability( user, 'offer_ride' ),
    },
    {
      title: t( 'trustCenterExpanded.carryPackages' ),
      icon: <Package size={ 18 } />,
      gate: evaluateTrustCapability( user, 'carry_packages' ),
    },
    {
      title: t( 'trustCenterExpanded.receivePayouts' ),
      icon: <Wallet size={ 18 } />,
      gate: evaluateTrustCapability( user, 'receive_payouts' ),
    },
    {
      title: t( 'trustCenterExpanded.prioritySupport' ),
      icon: <Headphones size={ 18 } />,
      gate: evaluateTrustCapability( user, 'priority_support' ),
    },
  ];
  const unlockedCount = capabilityRows.filter( item => item.gate.allowed ).length;
  const lockedCapabilities = capabilityRows.filter( item => !item.gate.allowed );
  const driverReadiness = getDriverReadinessSummary( user );
  const walletStep = effectiveStatus?.steps.walletStanding;
  const walletTone =
    walletStep?.meta.walletStatus === 'closed'
      ? { label: t( 'trustCenterExpanded.closed' ), color: 'var(--destructive)' }
      : walletStep?.meta.walletStatus === 'frozen'
        ? { label: t( 'trustCenterExpanded.frozen' ), color: 'var(--destructive)' }
        : walletStep?.meta.walletStatus === 'limited'
          ? { label: t( 'trustCenterExpanded.limited' ), color: C.gold }
          : walletStep?.meta.walletStatus === 'unavailable'
            ? { label: t( 'trustCenterExpanded.unavailable' ), color: 'var(--destructive)' }
            : { label: t( 'trustCenterExpanded.active' ), color: C.green };
  const heroAccent = effectiveStatus?.blockedSteps.length
    ? 'var(--destructive)'
    : effectiveStatus?.nextStepId
      ? 'var(--primary)'
      : C.green;
  const heroLabel = effectiveStatus?.blockedSteps.length
    ? t( 'trustCenterExpanded.needsReview' )
    : effectiveStatus?.nextStepId
      ? t( 'trustCenterExpanded.actionNeeded' )
      : t( 'trustCenterExpanded.ready' );
  const showOnboarding = isNewUser( effectiveStatus ) && !onboardingDismissed;

  const runAction = async ( key: string, work: () => Promise<void>, optimisticPatch?: ( current: TrustCenterStatus ) => TrustCenterStatus ) => {
    setActionKey( key );
    setPendingSync( true );
    if ( key.startsWith( 'driver-' ) ) { setDriverActionError( null ); }
    const previous = previousStatusRef.current;
    if ( optimisticPatch && previous ) {
      const optimistic = optimisticPatch( previous );
      setTrustStatus( optimistic );
      previousStatusRef.current = optimistic;
    }
    try {
      await work();
      toast.success( t( 'trustCenterExpanded.validationSyncComplete' ) );
    } catch ( error ) {
      if ( previous ) {
        setTrustStatus( previous );
        previousStatusRef.current = previous;
      }
      toast.error( toErrorMessage( error ) );
      // Keep the failure visible inside the card: a toast alone is easy to miss, which
      // made a failed driver action look like "nothing happened".
      if ( key.startsWith( 'driver-' ) ) { setDriverActionError( toErrorMessage( error ) ); }
    } finally {
      setActionKey( null );
      setPendingSync( false );
    }
  };

  const handleNextAction = () => {
    switch ( effectiveStatus?.nextStepId ) {
      case 'email':
      case 'phone':
        contactRef.current?.scrollIntoView( { behavior: 'smooth', block: 'start' } );
        break;
      case 'driver_documents':
        documentsRef.current?.scrollIntoView( { behavior: 'smooth', block: 'start' } );
        break;
      case 'wallet_standing':
        walletRef.current?.scrollIntoView( { behavior: 'smooth', block: 'start' } );
        break;
      default:
        workflowRef.current?.scrollIntoView( { behavior: 'smooth', block: 'start' } );
        break;
    }
  };

  const handleResendEmail = async () => {
    if ( !user.email ) {
      toast.error( t( 'trustCenterExpanded.validationRequired' ) );
      return;
    }

    await runAction( 'email', async () => {
      await resendTrustEmailConfirmation( user.email );
      toast.success( t( 'trustCenterExpanded.sendConfirmation' ) + ' ' + user.email );
      await reloadTrustStatus( true );
    } );
  };

  const handleStartPhone = async () => {
    const normalizedPhone = phoneInput.trim();
    if ( !normalizedPhone ) {
      setValidationErrors( ( prev ) => ( { ...prev, phone: t( 'trustCenterExpanded.validationRequired' ) } ) );
      return;
    }
    setValidationErrors( ( prev ) => ( { ...prev, phone: null } ) );

    await runAction( 'phone-start', async () => {
      const result = await startTrustPhoneVerification( { phoneNumber: normalizedPhone } );
      updateUser( { phone: result.phoneNumber, phoneVerified: false } );
      // Dev-mode: auto-fill the code so the user can confirm without an SMS.
      if ( result.devCode ) {
        setPhoneCode( result.devCode );
        toast.success( `[DEV] Code auto-filled: ${ result.devCode }` );
      } else {
        toast.success( t( 'trustCenterExpanded.sendCode' ) + ' ' + result.phoneNumber );
      }
      await refreshProfile();
      await reloadTrustStatus( true );
    }, ( current ) => applyOptimisticStepUpdate( current, 'phone', 'in_progress' ) );
  };

  const handleConfirmPhone = async () => {
    if ( !phoneCode.trim() ) {
      setValidationErrors( ( prev ) => ( { ...prev, phoneCode: t( 'trustCenterExpanded.validationRequired' ) } ) );
      return;
    }
    setValidationErrors( ( prev ) => ( { ...prev, phoneCode: null } ) );

    await runAction( 'phone-confirm', async () => {
      const result = await confirmTrustPhoneVerification( { code: phoneCode.trim() } );
      setPhoneCode( '' );
      updateUser( {
        phone: result.phoneNumber,
        phoneVerified: true,
      } );
      await refreshProfile();
      await reloadTrustStatus( true );
      toast.success( t( 'trustCenterExpanded.confirmPhone' ) );
    }, ( current ) => applyOptimisticStepUpdate( current, 'phone', 'completed' ) );
  };

  // A profile refresh that fails AFTER the server accepted the change must not roll
  // the UI back and report the whole action as failed.
  const safeRefreshProfile = async () => {
    try {
      await refreshProfile();
    } catch ( error ) {
      console.warn( '[Trust Center] profile refresh failed after a successful action:', error );
    }
  };

  const handleEnableDriverMode = async () => {
    if ( actionKey === 'driver-mode' ) { return; }
    await runAction(
      'driver-mode',
      async () => {
        await enableTrustDriverMode();
        updateUser( { role: 'driver' } );
        await safeRefreshProfile();
        await reloadTrustStatus( true );
        window.setTimeout( () => {
          documentsRef.current?.scrollIntoView( { behavior: 'smooth', block: 'center' } );
          document.getElementById( 'driver-license' )?.focus();
        }, 200 );
      },
      ( current ) => {
        // Optimistically flip the driver documents step so the license form
        // renders immediately without waiting for the server reload.
        const next = {
          ...current,
          steps: {
            ...current.steps,
            driverDocuments: {
              ...current.steps.driverDocuments,
              state: 'not_started' as const,
              detail: 'Submit driver license and compliance documents.',
              meta: { ...current.steps.driverDocuments.meta, role: 'driver' as const },
            },
          },
        };
        return next;
      },
    );
  };

  const handleDriverBadgeClick = () => {
    if ( actionKey === 'driver-mode' ) { return; }
    if ( user.role !== 'driver' && user.role !== 'both' ) {
      void handleEnableDriverMode();
      return;
    }
    documentsRef.current?.scrollIntoView( { behavior: 'smooth', block: 'center' } );
    document.getElementById( 'driver-license' )?.focus();
  };

  const handleSubmitDriverDocuments = async () => {
    if ( licenseNumber.trim().length < 6 ) {
      setValidationErrors( ( prev ) => ( { ...prev, licenseNumber: t( 'trustCenterExpanded.validationTooShort' ).replace( '{min}', '6' ) } ) );
      return;
    }
    setValidationErrors( ( prev ) => ( { ...prev, licenseNumber: null } ) );

    setConfirmState( {
      open: true,
      title: t( 'trustCenterExpanded.driverDocumentsTitle' ),
      description:
        t( 'trustCenterExpanded.submitDocuments' ) + '. ' + t( 'trustCenterExpanded.reviewFlowBelow' ),
      onConfirm: async () => {
        setConfirmState( prev => ( { ...prev, open: false } ) );
        await runAction( 'driver-documents', async () => {
          await submitTrustDriverDocuments( {
            licenseNumber: licenseNumber.trim(),
            documentReference: driverDocumentReference.trim() || undefined,
          } );
          updateUser( {
            verificationLevel: 'level_2',
            driverStatus: 'pending_approval',
            driverDocumentsSubmitted: true,
          } );
          await safeRefreshProfile();
          await reloadTrustStatus( true );
          await loadReviewHistory();
          toast.success( t( 'trustCenterExpanded.submitDocuments' ) );
        }, ( current ) => applyOptimisticStepUpdate( current, 'driver_documents', 'in_progress' ) );
      },
    } );
  };

  const emailStep = effectiveStatus?.steps.email;
  const phoneStep = effectiveStatus?.steps.phone;
  const driverStep = effectiveStatus?.steps.driverDocuments;
  const walletStandingStep = effectiveStatus?.steps.walletStanding;

  return (
    <PageShell maxWidth={ 880 } dir={ ar ? 'rtl' : 'ltr' }>
      <div style={ { paddingInline: SPACE[ 4 ] } } aria-live="polite">
        { initialLoading && !trustStatus ? (
          <TrustSkeleton />
        ) : (
          <>
            { showOnboarding && (
              <TrustOnboarding
                t={ t }
                onDismiss={ () => setOnboardingDismissed( true ) }
                onStart={ () => {
                  setOnboardingDismissed( true );
                  handleNextAction();
                } }
              />
            ) }
            <div
              aria-hidden="true"
              style={ {
                position: 'relative',
                marginBottom: -SPACE[ 6 ],
                pointerEvents: 'none',
              } }
            >
              <div
                style={ {
                  position: 'absolute',
                  inset: 0,
                  background: GRAD_AURORA,
                  opacity: 0.7,
                  filter: 'blur(40px)',
                  transform: 'scale(1.05)',
                } }
              />
            </div>
            <PageHero
              eyebrow={ t( 'trustCenterExpanded.eyebrow' ) }
              icon={ <StatusBadge label={ heroLabel } accent={ heroAccent } /> }
              title={ t( 'trustCenterExpanded.title' ) }
              description={
                effectiveStatus
                  ? effectiveStatus.nextStepId
                    ? t( 'trustCenterExpanded.remainingChecks' ).replace(
                      '{remaining}',
                      String( effectiveStatus.totalSteps - effectiveStatus.completedSteps ),
                    )
                    : t( 'trustCenterExpanded.allResolved' )
                  : t( 'trustCenterExpanded.loadingState' )
              }
              accent={ heroAccent }
              actions={
                <>
                  <WaselButton onClick={ () => { void handleNextAction(); } } variant="primary">
                    { effectiveStatus?.nextStepId
                      ? t( 'trustCenterExpanded.openNextStep' )
                      : t( 'trustCenterExpanded.reviewSteps' ) }
                  </WaselButton>
                  <WaselButton
                    variant="outline"
                    loading={ statusLoading }
                    onClick={ () => {
                      void ( async () => {
                        await safeRefreshProfile();
                        await reloadTrustStatus();
                      } )();
                    } }
                  >
                    { t( 'trustCenterExpanded.refreshStatus' ) }
                  </WaselButton>
                </>
              }
              aside={
                <div style={ { display: 'grid', gap: SPACE[ 3 ] } }>
                  <div style={ { display: 'flex', justifyContent: 'flex-end' } }>
                    <WaselLogo size={ 28 } theme="dark" />
                  </div>
                  <div
                    style={ {
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: SPACE[ 3 ],
                      flexWrap: 'wrap',
                    } }
                  >
                    <StatusBadge
                      label={
                        effectiveStatus
                          ? t( 'trustCenterExpanded.stepCounter' )
                            .replace( '{completed}', String( effectiveStatus.completedSteps ) )
                            .replace( '{total}', String( effectiveStatus.totalSteps ) )
                          : t( 'trustCenterExpanded.stepCounter' )
                            .replace( '{completed}', '0' )
                            .replace( '{total}', '4' )
                      }
                      accent={ 'var(--primary)' }
                    />
                    <StatusBadge
                      label={ t( 'trustCenterExpanded.unlocked' ).replace(
                        '{count}',
                        String( unlockedCount ),
                      ) }
                      accent={ C.green }
                    />
                  </div>
                  <TrustScoreDisplay
                    score={ user.trustScore }
                    label={ t( 'trustCenterExpanded.trustScore' ) }
                    scoreLabel={
                      user.trustScore >= 80
                        ? t( 'trustCenterExpanded.scoreStrong' )
                        : user.trustScore >= 50
                          ? t( 'trustCenterExpanded.scoreFair' )
                          : t( 'trustCenterExpanded.scoreWeak' )
                    }
                    dir={ ar ? 'rtl' : 'ltr' }
                  />
                  <TrustScoreExplanation
                    score={ user.trustScore }
                    factors={ deriveAccountTrustScoreFactors( {
                      emailVerified: user.emailVerified,
                      phoneVerified: user.phoneVerified,
                      trips: user.trips,
                      rating: user.rating,
                    } ) }
                    t={ t }
                    compact
                  />
                  <div style={ { color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: TYPE.lineHeight.relaxed, fontFamily: F } }>
                    { t( 'trustCenterExpanded.eachCardShowsState' ) }
                  </div>
                </div>
              }
            />

            { pendingSync && (
              <div
                role="status"
                style={ {
                  padding: `${ SPACE[ 3 ] } ${ SPACE[ 4 ] }`,
                  borderRadius: R.lg,
                  border: `1px solid ${ 'var(--primary)' }33`,
                  background: `${ 'var(--primary)' }12`,
                  color: 'var(--primary)',
                  fontSize: TYPE.size.sm,
                  fontFamily: F,
                } }
              >
                { t( 'trustCenterExpanded.validationPendingSync' ) }
              </div>
            ) }

            { statusLoadError && user.backendMode !== 'demo' ? (
              <div
                role="alert"
                style={ {
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: SPACE[ 3 ],
                  padding: SPACE[ 4 ],
                  marginBottom: SPACE[ 4 ],
                  borderRadius: R.lg,
                  border: '1px solid var(--destructive)',
                  color: 'var(--foreground)',
                  background: 'var(--destructive)12',
                  fontSize: TYPE.size.sm,
                } }
              >
                <span>
                  { ar
                    ? 'تعذر التحقق من حالة الثقة المباشرة. لم نعرض حالة قديمة أو نفترض الموافقة.'
                    : 'Live Trust Center status could not be verified. No cached status or assumed approval is being shown.' }
                  { ' ' }{ statusLoadError }
                </span>
                <WaselButton
                  variant="outline"
                  onClick={ () => { void reloadTrustStatus(); } }
                  loading={ statusLoading }
                  disabled={ statusLoading }
                >
                  { ar ? 'إعادة المحاولة' : 'Retry status' }
                </WaselButton>
              </div>
            ) : null }

            { effectiveStatus && ( user.role === 'driver' || user.role === 'both' ) ? (
              <section
                aria-label={ ar ? 'تقدم تفعيل السائق' : 'Driver activation progress' }
                style={ {
                  display: 'grid',
                  gap: SPACE[ 2 ],
                  padding: SPACE[ 4 ],
                  marginBottom: SPACE[ 4 ],
                  borderRadius: R.lg,
                  border: '1px solid var(--border)',
                  background: 'var(--card)',
                } }
              >
                <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: SPACE[ 3 ] } }>
                  <div style={ { display: 'grid', gap: 4 } }>
                    <strong style={ { color: 'var(--foreground)', fontFamily: F, fontSize: TYPE.size.sm } }>
                      { ar ? 'تقدم تفعيل السائق' : 'Driver activation progress' }
                    </strong>
                    <span style={ { color: 'var(--muted-foreground)', fontFamily: F, fontSize: TYPE.size.xs } }>
                      { driverReadiness.completedSteps } / { driverReadiness.totalSteps } { ar ? 'فحوصات مكتملة' : 'checks completed' }
                    </span>
                  </div>
                  <strong style={ { color: C.green, fontVariantNumeric: 'tabular-nums', fontSize: TYPE.size.lg } }>
                    { driverReadiness.progressPercent }%
                  </strong>
                </div>
                <div
                  role="progressbar"
                  aria-valuemin={ 0 }
                  aria-valuemax={ 100 }
                  aria-valuenow={ driverReadiness.progressPercent }
                  aria-valuetext={
                    ar
                      ? `${ driverReadiness.completedSteps } من ${ driverReadiness.totalSteps } فحوصات تفعيل مكتملة`
                      : `${ driverReadiness.completedSteps } of ${ driverReadiness.totalSteps } activation checks completed`
                  }
                  style={ { height: 8, borderRadius: 99, overflow: 'hidden', background: 'var(--secondary)' } }
                >
                  <div
                    style={ {
                      width: `${ driverReadiness.progressPercent }%`,
                      height: '100%',
                      borderRadius: 99,
                      background: C.green,
                      transition: 'width 220ms ease',
                    } }
                  />
                </div>
                <span style={ { color: 'var(--muted-foreground)', fontFamily: F, fontSize: TYPE.size.xs, lineHeight: 1.5 } }>
                  { ar
                    ? 'هذه النسبة تقيس اكتمال خطوات تفعيل السائق فقط. درجة الثقة منفصلة، ولا تمنح الموافقة على المستندات.'
                    : 'This percentage measures completed driver-activation checks only. Your trust score is separate and does not grant document approval.' }
                </span>
              </section>
            ) : null }

            { effectiveStatus ? (
              <VerificationSteps
                steps={ effectiveStatus.steps as Record<string, { state: string; detail?: string }> }
                t={ t }
                dir={ ar ? 'rtl' : 'ltr' }
              />
            ) : null }

            <div
              className="trust-metrics-grid"
              style={ {
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                gap: SPACE[ 4 ],
                marginBottom: SPACE[ 6 ],
              } }
            >
              <MetricCard
                label={ t( 'trustCenterExpanded.trustScore' ) }
                value={ `${ user.trustScore }/100` }
                detail={ t( 'trustCenterExpanded.trustScoreDetail' ) }
                icon={ <Shield size={ 18 } /> }
                accent={ heroAccent }
              />
              <MetricCard
                label={ t( 'trustCenterExpanded.checksDone' ) }
                value={
                  effectiveStatus
                    ? `${ effectiveStatus.completedSteps }/${ effectiveStatus.totalSteps }`
                    : '0/4'
                }
                detail={ t( 'trustCenterExpanded.checksDoneDetail' ) }
                icon={ <CheckCircle2 size={ 18 } /> }
                accent={ 'var(--primary)' }
              />
              <MetricCard
                label={ t( 'trustCenterExpanded.blockedChecks' ) }
                value={ `${ effectiveStatus?.blockedSteps.length ?? 0 }` }
                detail={ t( 'trustCenterExpanded.failedStepsDetail' ) }
                icon={ <Activity size={ 18 } /> }
                accent={ ( effectiveStatus?.blockedSteps.length ?? 0 ) > 0 ? 'var(--destructive)' : C.green }
              />
              <MetricCard
                label={ t( 'trustCenterExpanded.walletStatus' ) }
                value={ walletTone.label }
                detail={ t( 'trustCenterExpanded.walletDetail' ) }
                icon={ <Wallet size={ 18 } /> }
                accent={ walletTone.color }
              />
            </div>

            <SectionCard
              title={ t( 'trustCenterExpanded.nextUnlock' ) }
              subtitle={ t( 'trustCenterExpanded.capabilitiesStillGated' ) }
              icon={ <BadgeCheck size={ 16 } color={ heroAccent } /> }
            >
              <div
                className="trust-capability-grid"
                style={ {
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                  gap: SPACE[ 4 ],
                } }
              >
                <div
                  style={ {
                    display: 'grid',
                    gap: SPACE[ 4 ],
                    padding: SPACE[ 5 ],
                    borderRadius: R.xxl,
                    border: `1px solid ${ heroAccent }24`,
                    background: `radial-gradient(circle at top left, ${ heroAccent }12, transparent 34%), ${ 'var(--card)' }`,
                    boxShadow: SH.md,
                  } }
                >
                  <div
                    style={ {
                      color: heroAccent,
                      fontSize: TYPE.size.xs,
                      fontWeight: TYPE.weight.bold,
                      textTransform: 'uppercase',
                      letterSpacing: TYPE.letterSpacing.wider,
                      fontFamily: F,
                    } }
                  >
                    { t( 'trustCenterExpanded.nextUnlock' ) }
                  </div>
                  <div
                    style={ {
                      color: 'var(--foreground)',
                      fontSize: TYPE.size.xl,
                      fontWeight: TYPE.weight.ultra,
                      fontFamily: F,
                    } }
                  >
                    { getTrustStepTitle( effectiveStatus?.nextStepId ?? null, t ) }
                  </div>
                  <div
                    style={ {
                      color: 'var(--muted-foreground)',
                      fontSize: TYPE.size.sm,
                      lineHeight: 1.7,
                      fontFamily: F,
                    } }
                  >
                    { getNextTrustStepDetail( effectiveStatus ?? null, t ) }
                  </div>
                  { effectiveStatus?.blockedSteps.length ? (
                    <div
                      style={ {
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: SPACE[ 3 ],
                        padding: `${ SPACE[ 3 ] } ${ SPACE[ 4 ] }`,
                        borderRadius: R.lg,
                        border: `1px solid ${ 'var(--destructive)' }33`,
                        borderInlineStart: `3px solid ${ 'var(--destructive)' }`,
                        background: `${ 'var(--destructive)' }12`,
                        color: 'var(--destructive)',
                        fontSize: TYPE.size.sm,
                        lineHeight: TYPE.lineHeight.relaxed,
                        fontFamily: F,
                      } }
                    >
                      <AlertTriangle size={ 16 } style={ { marginTop: 2, flexShrink: 0 } } />
                      <span>
                        { t( 'trustCenterExpanded.blockedChecksNeeded' ).replace(
                          '{count}',
                          String( effectiveStatus.blockedSteps.length ),
                        ) }
                      </span>
                    </div>
                  ) : null }
                </div>

                <div
                  style={ {
                    display: 'grid',
                    gap: SPACE[ 4 ],
                    padding: SPACE[ 5 ],
                    borderRadius: R.xxl,
                    border: `1px solid ${ 'var(--border)' }`,
                    background: `linear-gradient(180deg, ${ 'var(--card)' }, rgba(9,22,34,0.92))`,
                    boxShadow: SH.sm,
                  } }
                >
                  <div
                    style={ {
                      color: 'var(--primary)',
                      fontSize: TYPE.size.xs,
                      fontWeight: TYPE.weight.bold,
                      textTransform: 'uppercase',
                      letterSpacing: TYPE.letterSpacing.wider,
                      fontFamily: F,
                    } }
                  >
                    { t( 'trustCenterExpanded.capabilitiesStillGated' ) }
                  </div>
                  { lockedCapabilities.length > 0 ? (
                    lockedCapabilities.map( item => (
                      <div
                        key={ item.title }
                        style={ {
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: SPACE[ 3 ],
                          padding: `${ SPACE[ 3 ] } ${ SPACE[ 4 ] }`,
                          borderRadius: R.lg,
                          border: `1px solid ${ 'var(--border)' }`,
                          borderInlineStart: `3px solid ${ heroAccent }`,
                          background: 'var(--card)',
                          flexWrap: 'wrap',
                        } }
                      >
                        <div style={ { display: 'flex', alignItems: 'center', gap: SPACE[ 3 ], minWidth: 0 } }>
                          <span
                            style={ {
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: 42,
                              height: 42,
                              borderRadius: R.lg,
                              color: heroAccent,
                              background: `${ heroAccent }18`,
                              border: `1px solid ${ heroAccent }28`,
                              flexShrink: 0,
                            } }
                          >
                            { item.icon }
                          </span>
                          <span style={ { color: 'var(--foreground)', fontSize: TYPE.size.sm, fontFamily: F } }>
                            { item.title }
                          </span>
                        </div>
                        <StatusBadge
                          label={ t( 'trustCenterExpanded.waitingOnNextStep' ) }
                          accent={ heroAccent }
                        />
                      </div>
                    ) )
                  ) : (
                    <div
                      style={ {
                        color: 'var(--muted-foreground)',
                        fontSize: TYPE.size.sm,
                        lineHeight: TYPE.lineHeight.relaxed,
                        fontFamily: F,
                      } }
                    >
                      { t( 'trustCenterExpanded.noCapabilitiesGated' ) }
                    </div>
                  ) }
                </div>
              </div>
            </SectionCard>

            <div ref={ workflowRef } style={ { display: 'grid', gap: SPACE[ 5 ], marginBottom: SPACE[ 6 ] } }>
              <SectionCard
                title={ t( 'trustCenterExpanded.subtitle' ) }
                subtitle={ t( 'trustCenterExpanded.workflowStepSubtitle' ) }
                icon={ <Activity size={ 16 } color={ 'var(--primary)' } /> }
              >
                <div style={ { display: 'grid', gap: SPACE[ 4 ] } }>
                  <div ref={ contactRef }>
                    <StepCard
                      title={ t( 'trustCenterExpanded.emailPhoneTitle' ) }
                      subtitle={ t( 'trustCenterExpanded.emailPhoneSubtitle' ) }
                      state={
                        phoneStep?.state === 'failed' || emailStep?.state === 'failed'
                          ? 'failed'
                          : phoneStep?.state === 'completed' && emailStep?.state === 'completed'
                            ? 'completed'
                            : phoneStep?.state === 'in_progress' || emailStep?.state === 'in_progress'
                              ? 'in_progress'
                              : 'not_started'
                      }
                      badgeLabel={
                        phoneStep?.state === 'failed' || emailStep?.state === 'failed'
                          ? t( 'trustCenterExpanded.failed' )
                          : phoneStep?.state === 'completed' && emailStep?.state === 'completed'
                            ? t( 'trustCenterExpanded.completed' )
                            : phoneStep?.state === 'in_progress' || emailStep?.state === 'in_progress'
                              ? t( 'trustCenterExpanded.inProgress' )
                              : t( 'trustCenterExpanded.notStarted' )
                      }
                      icon={ <MailCheck size={ 16 } color={ 'var(--primary)' } /> }
                    >
                      <div
                        style={ {
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                          gap: SPACE[ 4 ],
                        } }
                      >
                        <div
                          style={ {
                            display: 'grid',
                            gap: SPACE[ 4 ],
                            padding: SPACE[ 4 ],
                            borderRadius: R.lg,
                            border: `1px solid ${ stateAccent( emailStep?.state ?? 'not_started' ) }20`,
                            background: `radial-gradient(circle at top left, ${ stateAccent( emailStep?.state ?? 'not_started' ) }0d, transparent 50%), rgba(255,255,255,0.02)`,
                          } }
                        >
                          <div
                            style={ {
                              display: 'flex',
                              justifyContent: 'space-between',
                              gap: 10,
                              flexWrap: 'wrap',
                            } }
                          >
                            <div style={ { color: 'var(--foreground)', fontWeight: TYPE.weight.bold, fontFamily: F } }>
                              { t( 'trustCenterExpanded.emailConfirmation' ) }
                            </div>
                            <StatusBadge label={ emailBadge.label } accent={ emailBadge.accent } />
                          </div>
                          <div
                            style={ {
                              color: 'var(--muted-foreground)',
                              fontSize: TYPE.size.sm,
                              fontFamily: F,
                              lineHeight: 1.6,
                            } }
                          >
                            { effectiveStatus?.steps.email.detail }
                          </div>
                          <div style={ { color: 'var(--foreground)', fontSize: TYPE.size.sm, fontFamily: F } }>
                            { user.email || effectiveStatus?.steps.email.meta.email || t( 'trustCenterExpanded.email' ) }
                          </div>
                          <TrustActionRow
                            primary={
                              <WaselButton
                                onClick={ () => {
                                  void handleResendEmail();
                                } }
                                loading={ actionKey === 'email' }
                                disabled={ actionKey === 'email' || effectiveStatus?.steps.email.state === 'completed' }
                                variant="primary"
                              >
                                { effectiveStatus?.steps.email.state === 'completed'
                                  ? t( 'trustCenterExpanded.confirmed' )
                                  : t( 'trustCenterExpanded.sendConfirmation' ) }
                              </WaselButton>
                            }
                          />
                        </div>

                        <div
                          style={ {
                            display: 'grid',
                            gap: SPACE[ 4 ],
                            padding: SPACE[ 4 ],
                            borderRadius: R.lg,
                            border: `1px solid ${ stateAccent( phoneStep?.state ?? 'not_started' ) }20`,
                            background: `radial-gradient(circle at top left, ${ stateAccent( phoneStep?.state ?? 'not_started' ) }0d, transparent 50%), rgba(255,255,255,0.02)`,
                          } }
                        >
                          <div
                            style={ {
                              display: 'flex',
                              justifyContent: 'space-between',
                              gap: 10,
                              flexWrap: 'wrap',
                            } }
                          >
                            <div style={ { color: 'var(--foreground)', fontWeight: TYPE.weight.bold, fontFamily: F } }>
                              { t( 'trustCenterExpanded.phoneConfirmation' ) }
                            </div>
                            <StatusBadge label={ phoneBadge.label } accent={ phoneBadge.accent } />
                          </div>
                          <div
                            style={ {
                              color: 'var(--muted-foreground)',
                              fontSize: TYPE.size.sm,
                              fontFamily: F,
                              lineHeight: 1.6,
                            } }
                          >
                            { effectiveStatus?.steps.phone.detail }
                          </div>
                          { phoneStep?.failureReason ? (
                            <FailureNotice message={ phoneStep.failureReason } />
                          ) : null }
                          <WaselInput
                            id="phone-number"
                            label={ t( 'trustCenterExpanded.phoneNumberLabel' ) }
                            value={ phoneInput }
                            onChange={ ( val ) => setPhoneInput( val ) }
                            type="tel"
                            dir="ltr"
                            aria-invalid={ Boolean( validationErrors.phone ) }
                            aria-describedby="phone-number-error"
                          />
                          { validationErrors.phone ? (
                            <div id="phone-number-error" style={ { color: 'var(--destructive)', fontSize: TYPE.size.xs, fontFamily: F, marginTop: SPACE[ 1 ] } }>
                              { validationErrors.phone }
                            </div>
                          ) : null }
                          <TrustActionRow
                            primary={
                              <WaselButton
                                onClick={ () => {
                                  void handleStartPhone();
                                } }
                                loading={ actionKey === 'phone-start' }
                                disabled={ actionKey === 'phone-start' }
                                variant="primary"
                              >
                                { phoneStep?.state === 'in_progress'
                                  ? t( 'trustCenterExpanded.resendCode' )
                                  : t( 'trustCenterExpanded.sendCode' ) }
                              </WaselButton>
                            }
                          />
                          { phoneStep?.state === 'in_progress' || phoneStep?.state === 'failed' ? (
                            <div style={ { display: 'grid', gap: 10 } }>
                              <WaselInput
                                id="phone-code"
                                label={ t( 'trustCenterExpanded.enterVerificationCode' ) }
                                value={ phoneCode }
                                onChange={ ( val ) => setPhoneCode( val ) }
                                type="text"
                                dir="ltr"
                                aria-invalid={ Boolean( validationErrors.phoneCode ) }
                                aria-describedby="phone-code-error"
                              />
                              { validationErrors.phoneCode ? (
                                <div id="phone-code-error" style={ { color: 'var(--destructive)', fontSize: TYPE.size.xs, fontFamily: F, marginTop: SPACE[ 1 ] } }>
                                  { validationErrors.phoneCode }
                                </div>
                              ) : null }
                              <WaselButton
                                onClick={ () => {
                                  void handleConfirmPhone();
                                } }
                                loading={ actionKey === 'phone-confirm' }
                                disabled={ actionKey === 'phone-confirm' }
                                variant="primary"
                              >
                                { t( 'trustCenterExpanded.confirmPhone' ) }
                              </WaselButton>
                              { formatTimestamp( phoneStep?.meta.expiresAt ) ? (
                                <div style={ { color: 'var(--muted-foreground)', fontSize: TYPE.size.xs, fontFamily: F } }>
                                  { t( 'trustCenterExpanded.codeExpires' ) }{ ' ' }
                                  { formatTimestamp( phoneStep?.meta.expiresAt ) }
                                </div>
                              ) : null }
                            </div>
                          ) : null }
                        </div>
                      </div>
                    </StepCard>
                  </div>

                  <div ref={ documentsRef }>
                    <StepCard
                      title={ t( 'trustCenterExpanded.driverDocumentsTitle' ) }
                      subtitle={
                        driverStep?.detail ?? t( 'trustCenterExpanded.driverDocumentsTitle' )
                      }
                      state={ driverStep?.state ?? 'not_started' }
                      onBadgeClick={ driverStep?.state === 'completed' ? undefined : handleDriverBadgeClick }
                      badgeLabel={
                        actionKey === 'driver-mode'
                          ? t( 'trustCenterExpanded.inProgress' )
                          : getStepBadge( driverStep?.state ?? 'not_started', t ).label
                      }
                      icon={
                        <FileCheck
                          size={ 16 }
                          color={ stateAccent( driverStep?.state ?? 'not_started' ) }
                        />
                      }
                    >
                      <div style={ { display: 'grid', gap: 10 } }>
                        { driverStep?.failureReason ? (
                          <FailureNotice message={ driverStep.failureReason } />
                        ) : null }
                        { driverActionError ? (
                          <FailureNotice message={ driverActionError } />
                        ) : null }
                        { user.role !== 'driver' && user.role !== 'both' ? (
                          <TrustActionRow
                            primary={
                              <WaselButton
                                onClick={ () => {
                                  void handleEnableDriverMode();
                                } }
                                loading={ actionKey === 'driver-mode' }
                                disabled={ actionKey === 'driver-mode' }
                                variant="primary"
                              >
                                { actionKey === 'driver-mode'
                                  ? t( 'trustCenterExpanded.inProgress' )
                                  : t( 'trustCenterExpanded.enableDriverMode' ) }
                              </WaselButton>
                            }
                          />
                        ) : (
                          <>
                            <WaselInput
                              id="driver-license"
                              label={ t( 'trustCenterExpanded.driverLicenseNumber' ) }
                              value={ licenseNumber }
                              onChange={ ( val ) => setLicenseNumber( val ) }
                              dir={ ar ? 'rtl' : 'ltr' }
                              aria-invalid={ Boolean( validationErrors.licenseNumber ) }
                              aria-describedby="driver-license-error"
                            />
                            { validationErrors.licenseNumber ? (
                              <div id="driver-license-error" style={ { color: 'var(--destructive)', fontSize: TYPE.size.xs, fontFamily: F, marginTop: SPACE[ 1 ] } }>
                                { validationErrors.licenseNumber }
                              </div>
                            ) : null }
                            <WaselInput
                              id="driver-document-ref"
                              label={ t( 'trustCenterExpanded.documentReferenceOptional' ) }
                              value={ driverDocumentReference }
                              onChange={ ( val ) => setDriverDocumentReference( val ) }
                              dir={ ar ? 'rtl' : 'ltr' }
                            />
                            <TrustActionRow
                              primary={
                                <WaselButton
                                  onClick={ () => {
                                    void handleSubmitDriverDocuments();
                                  } }
                                  loading={ actionKey === 'driver-documents' }
                                  disabled={
                                    actionKey === 'driver-documents' ||
                                    driverStep?.state === 'in_progress'
                                  }
                                  variant="primary"
                                >
                                  { driverStep?.state === 'failed'
                                    ? t( 'trustCenterExpanded.resubmit' )
                                    : t( 'trustCenterExpanded.submitDocuments' ) }
                                </WaselButton>
                              }
                            />
                          </>
                        ) }
                        { formatTimestamp( driverStep?.updatedAt ) ? (
                          <div style={ { color: 'var(--muted-foreground)', fontSize: TYPE.size.xs, fontFamily: F } }>
                            { t( 'trustCenterExpanded.lastUpdate' ) } { formatTimestamp( driverStep?.updatedAt ) }
                          </div>
                        ) : null }
                      </div>
                    </StepCard>
                  </div>

                  <div ref={ walletRef }>
                    <StepCard
                      title={ t( 'trustCenterExpanded.walletStandingTitle' ) }
                      subtitle={
                        walletStandingStep?.detail ?? t( 'trustCenterExpanded.walletStandingTitle' )
                      }
                      state={ walletStandingStep?.state ?? 'failed' }
                      badgeLabel={ getStepBadge( walletStandingStep?.state ?? 'failed', t ).label }
                      icon={
                        <Wallet
                          size={ 16 }
                          color={ stateAccent( walletStandingStep?.state ?? 'failed' ) }
                        />
                      }
                      footer={
                        <TrustActionRow
                          primary={
                            <WaselButton onClick={ () => { void nav( '/app/wallet' ); } } variant="primary">
                              { t( 'trustCenterExpanded.openWallet' ) }
                            </WaselButton>
                          }
                          secondary={
                            <WaselButton
                              variant="outline"
                              onClick={ () => { void nav( '/app/settings' ); } }
                            >
                              { t( 'trustCenterExpanded.accountSettings' ) }
                            </WaselButton>
                          }
                        />
                      }
                    >
                      { walletStandingStep?.failureReason ? (
                        <FailureNotice message={ walletStandingStep.failureReason } />
                      ) : null }
                    </StepCard>
                  </div>
                </div>
              </SectionCard>
            </div>

            <SectionCard
              title={ t( 'trustCenterExpanded.reviewHistoryTitle' ) }
              subtitle={ t( 'trustCenterExpanded.reviewHistorySubtitle' ) }
              icon={ <Activity size={ 16 } color={ 'var(--primary)' } /> }
            >
              <ReviewTimeline items={ reviewHistory } t={ t } />
            </SectionCard>

            <SectionCard
              title={ t( 'trustCenterExpanded.capabilityMatrixTitle' ) }
              subtitle={ t( 'trustCenterExpanded.capabilityMatrixSubtitle' ) }
              icon={ <BadgeCheck size={ 16 } color={ C.green } /> }
            >
              <div style={ { display: 'grid', gap: SPACE[ 3 ] } }>
                { capabilityRows.map( item => (
                  <div
                    key={ item.title }
                    style={ {
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: SPACE[ 3 ],
                      alignItems: 'center',
                      padding: `${ SPACE[ 4 ] } ${ SPACE[ 4 ] }`,
                      borderRadius: R.xl,
                      border: `1px solid ${ item.gate.allowed ? C.green : 'var(--primary)' }24`,
                      borderInlineStart: `3px solid ${ item.gate.allowed ? C.green : 'var(--primary)' }`,
                      background: `linear-gradient(180deg, ${ 'var(--card)' }, rgba(9,22,34,0.92))`,
                      boxShadow: SH.sm,
                      flexWrap: 'wrap',
                    } }
                  >
                    <div style={ { display: 'flex', alignItems: 'center', gap: SPACE[ 3 ], minWidth: 0 } }>
                      <span
                        style={ {
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 42,
                          height: 42,
                          borderRadius: R.lg,
                          color: item.gate.allowed ? C.green : 'var(--primary)',
                          background: `${ item.gate.allowed ? C.green : 'var(--primary)' }18`,
                          border: `1px solid ${ item.gate.allowed ? C.green : 'var(--primary)' }28`,
                          flexShrink: 0,
                        } }
                      >
                        { item.icon }
                      </span>
                      <div style={ { display: 'grid', gap: 4, minWidth: 0 } }>
                        <div style={ { color: 'var(--foreground)', fontWeight: TYPE.weight.bold, fontFamily: F } }>
                          { item.title }
                        </div>
                        <div
                          style={ {
                            color: 'var(--muted-foreground)',
                            fontSize: TYPE.size.sm,
                            fontFamily: F,
                            lineHeight: TYPE.lineHeight.relaxed,
                          } }
                        >
                          { item.gate.allowed
                            ? t( 'trustCenterExpanded.capabilityReady' )
                            : ( item.gate.reason ??
                              item.gate.recommendation ??
                              t( 'trustCenterExpanded.oneMoreStep' ) ) }
                        </div>
                      </div>
                    </div>
                    <StatusBadge
                      label={ item.gate.allowed ? t( 'trustCenterExpanded.open' ) : t( 'trustCenterExpanded.locked' ) }
                      accent={ item.gate.allowed ? C.green : 'var(--primary)' }
                    />
                  </div>
                ) ) }
              </div>
            </SectionCard>
          </>
        ) }
        <WaselDialog
          open={ confirmState.open }
          title={ confirmState.title }
          description={ confirmState.description }
          size="sm"
          onClose={ () => setConfirmState( prev => ( { ...prev, open: false } ) ) }
          closeLabel={ t( 'common.close' ) }
          footer={
            <>
              <WaselButton
                variant="outline"
                onClick={ () => setConfirmState( prev => ( { ...prev, open: false } ) ) }
              >
                { t( 'common.cancel' ) }
              </WaselButton>
              <WaselButton variant="primary" onClick={ confirmState.onConfirm }>
                { t( 'common.confirm' ) }
              </WaselButton>
            </>
          }
        />
      </div>
    </PageShell>
  );
}



