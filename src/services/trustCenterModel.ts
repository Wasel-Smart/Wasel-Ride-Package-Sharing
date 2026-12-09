export type TrustStepId = 'email' | 'phone' | 'driver_documents' | 'wallet_standing';

export type TrustStepState = 'not_started' | 'in_progress' | 'completed' | 'failed';

export interface TrustStepStatus<TMeta = Record<string, unknown>> {
  id: TrustStepId;
  state: TrustStepState;
  detail: string;
  failureReason: string | null;
  updatedAt: string | null;
  meta: TMeta;
}

export interface EmailStepMeta {
  email: string | null;
}

export interface PhoneStepMeta {
  phone: string | null;
  expiresAt: string | null;
}

export interface DriverDocumentsStepMeta {
  role: 'rider' | 'driver' | 'both' | 'admin' | 'support' | 'operator' | 'finance' | 'trust';
  licenseNumber: string | null;
}

export interface WalletStandingStepMeta {
  walletStatus: 'active' | 'limited' | 'frozen' | 'closed' | 'unavailable';
}

export interface ReviewHistoryItem {
  id: string;
  type: 'driver_documents';
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  submittedAt: string;
  reviewedAt: string | null;
  failureReason: string | null;
  providerReference: string | null;
  documentReference: string | null;
}

export interface TrustCenterStatus {
  fetchedAt: string;
  verificationLevel: string;
  completedSteps: number;
  totalSteps: number;
  nextStepId: TrustStepId | null;
  blockedSteps: TrustStepId[];
  reviewHistory: ReviewHistoryItem[];
  steps: {
    email: TrustStepStatus<EmailStepMeta>;
    phone: TrustStepStatus<PhoneStepMeta>;
    driverDocuments: TrustStepStatus<DriverDocumentsStepMeta>;
    walletStanding: TrustStepStatus<WalletStandingStepMeta>;
  };
}

type FallbackTrustUser = {
  role: 'rider' | 'driver' | 'both' | 'admin' | 'support' | 'operator' | 'finance' | 'trust';
  verificationLevel: string;
  driverStatus?: string;
  driverDocumentsSubmitted?: boolean;
  verified?: boolean;
  email?: string;
  emailVerified: boolean;
  phone?: string;
  phoneVerified: boolean;
  walletStatus: 'active' | 'limited' | 'frozen' | 'closed' | 'unavailable';
};

function buildStatus<TMeta>(
  id: TrustStepId,
  state: TrustStepState,
  meta: TMeta,
  options: { detail: string; failureReason?: string | null; updatedAt?: string | null },
): TrustStepStatus<TMeta> {
  return {
    id,
    state,
    detail: options.detail,
    failureReason: options.failureReason ?? null,
    updatedAt: options.updatedAt ?? null,
    meta,
  };
}

function buildEmailStep(user: FallbackTrustUser): TrustStepStatus<EmailStepMeta> {
  const state = user.emailVerified ? 'completed' : user.email ? 'in_progress' : 'not_started';
  const detail = user.emailVerified
    ? 'Email is verified.'
    : user.email
      ? 'Email confirmation is still required.'
      : 'Add an email address to continue.';
  return buildStatus('email', state, { email: user.email ?? null }, { detail });
}

function buildPhoneStep(user: FallbackTrustUser): TrustStepStatus<PhoneStepMeta> {
  const state = user.phoneVerified ? 'completed' : user.phone ? 'in_progress' : 'not_started';
  const detail = user.phoneVerified
    ? 'Phone number is verified.'
    : user.phone
      ? 'Send a verification code to confirm this phone number.'
      : 'Add a phone number to receive a verification code.';
  return buildStatus('phone', state, { phone: user.phone ?? null, expiresAt: null }, { detail });
}

function buildDriverDocsStep(
  user: FallbackTrustUser,
  verificationLevel: string,
): TrustStepStatus<DriverDocumentsStepMeta> {
  const isDriver = user.role === 'driver' || user.role === 'both';
  const meta: DriverDocumentsStepMeta = { role: user.role, licenseNumber: null };

  if (!isDriver) {
    return buildStatus('driver_documents', 'not_started', meta, {
      detail: 'Enable Driver mode before submitting driver documents.',
    });
  }

  const driverStatus = String(user.driverStatus ?? '').trim().toLowerCase();
  if (['rejected', 'suspended'].includes(driverStatus)) {
    const failureReason =
      driverStatus === 'rejected'
        ? 'Driver documents were rejected. Review the failed items and resubmit.'
        : 'Driver account is suspended and needs review.';
    return buildStatus('driver_documents', 'failed', meta, {
      detail: 'Driver documents need attention before approval can continue.',
      failureReason,
    });
  }

  if (
    user.verified === true &&
    ['approved', 'online', 'offline', 'busy'].includes(driverStatus)
  ) {
    return buildStatus('driver_documents', 'completed', meta, {
      detail: 'Driver documents are approved.',
    });
  }

  const submitted =
    typeof user.driverDocumentsSubmitted === 'boolean'
      ? user.driverDocumentsSubmitted
      : driverStatus === 'pending_approval' || verificationLevel === 'level_2';
  return buildStatus('driver_documents', submitted ? 'in_progress' : 'not_started', meta, {
    detail: submitted
      ? 'Driver documents are waiting for final review.'
      : 'Submit driver license and compliance documents.',
  });
}

function buildWalletStep(user: FallbackTrustUser): TrustCenterStatus['steps']['walletStanding'] {
  const walletStatus = resolveWalletStatusValue(user.walletStatus);

  if (user.walletStatus === 'active') {
    return buildStatus('wallet_standing', 'completed', { walletStatus: 'active' }, {
      detail: 'Wallet standing is healthy.',
    });
  }

  if (user.walletStatus === 'limited') {
    return buildStatus('wallet_standing', 'in_progress', { walletStatus: 'limited' }, {
      detail: 'Wallet standing is limited and may block some actions.',
    });
  }

  const failureReason =
    user.walletStatus === 'closed'
      ? 'Wallet is closed and must be restored before payouts can continue.'
      : user.walletStatus === 'frozen'
        ? 'Wallet is frozen and needs review before payouts can continue.'
        : 'Wallet status could not be confirmed right now. Please try again shortly.';

  return buildStatus('wallet_standing', 'failed', { walletStatus }, {
    detail: `Wallet standing is ${user.walletStatus}.`,
    failureReason,
  });
}

function resolveWalletStatusValue(
  status: 'active' | 'limited' | 'frozen' | 'closed' | 'unavailable',
): 'active' | 'limited' | 'frozen' | 'closed' | 'unavailable' {
  if (status === 'closed') {return 'closed';}
  if (status === 'frozen') {return 'frozen';}
  return 'unavailable';
}

function pickNextStepId(steps: TrustCenterStatus['steps']): TrustCenterStatus['nextStepId'] {
  const ordered = [steps.email, steps.phone, steps.driverDocuments, steps.walletStanding];
  const next = ordered.find(step => step.state !== 'completed');
  return next?.id ?? null;
}

export function buildFallbackTrustCenterStatus(user: FallbackTrustUser): TrustCenterStatus {
  const verificationLevel = String(user.verificationLevel ?? 'level_0');

  const steps = {
    email: buildEmailStep(user),
    phone: buildPhoneStep(user),
    driverDocuments: buildDriverDocsStep(user, verificationLevel),
    walletStanding: buildWalletStep(user),
  };
  const allSteps = Object.values(steps);

  return {
    fetchedAt: new Date().toISOString(),
    verificationLevel,
    completedSteps: allSteps.filter(step => step.state === 'completed').length,
    totalSteps: allSteps.length,
    nextStepId: pickNextStepId(steps),
    blockedSteps: allSteps.filter(step => step.state === 'failed').map(step => step.id),
    reviewHistory: [],
    steps,
  };
}
