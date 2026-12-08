import type { WaselUser } from '../contexts/LocalAuth';
import {
  evaluateTrustCapability,
  hasSubmittedDriverDocuments,
  isDriverCleared,
} from './trustRules';

export type DriverReadinessStep = {
  id: 'account_role' | 'phone' | 'email' | 'driver_documents' | 'driver_clearance';
  label: string;
  description: string;
  complete: boolean;
  /** Route to navigate to when the step is incomplete. */
  actionLink?: string;
  /** Button label for the action. */
  actionLabel?: string;
  actionLabelAr?: string;
};

export type DriverReadinessStatus =
  'not_started' | 'complete_profile' | 'complete_verification' | 'pending_review' | 'ready';

export interface DriverReadinessSummary {
  status: DriverReadinessStatus;
  headline: string;
  detail: string;
  steps: DriverReadinessStep[];
  completedSteps: number;
  totalSteps: number;
  progressPercent: number;
  canOfferRide: boolean;
  canCarryPackages: boolean;
}

function hasDriverRole(user: WaselUser | null | undefined): boolean {
  return user?.role === 'driver' || user?.role === 'both';
}

function buildSteps(user: WaselUser | null | undefined): DriverReadinessStep[] {
  return [
    {
      id: 'account_role',
      label: 'Driver role enabled',
      description: 'Turn on Driver mode in Trust Center.',
      complete: hasDriverRole(user),
      actionLink: '/app/trust',
      actionLabel: 'Open Trust Center',
      actionLabelAr: 'افتح مركز الثقة',
    },
    {
      id: 'phone',
      label: 'Phone verified',
      description: 'Confirm your main phone number.',
      complete: Boolean(user?.phoneVerified),
      actionLink: '/app/settings',
      actionLabel: 'Verify phone',
      actionLabelAr: 'تحقق من الهاتف',
    },
    {
      id: 'email',
      label: 'Email verified',
      description: 'Confirm your email.',
      complete: Boolean(user?.emailVerified),
      actionLink: '/app/settings',
      actionLabel: 'Verify email',
      actionLabelAr: 'تحقق من البريد',
    },
    {
      id: 'driver_documents',
      label: 'Driver documents submitted',
      description: 'Add your driver license number in Trust Center.',
      complete: Boolean(user && hasSubmittedDriverDocuments(user)),
      actionLink: '/app/trust',
      actionLabel: 'Submit documents',
      actionLabelAr: 'أرسل المستندات',
    },
    {
      id: 'driver_clearance',
      label: 'Driver clearance',
      description: user && hasSubmittedDriverDocuments(user)
        ? 'Your documents are under review. The Wasel team will approve your account — usually within 24 hours. You will be notified once cleared.'
        : 'Submit your driver documents first. After submission the Wasel team reviews and approves your account for live rides.',
      complete: Boolean(user && isDriverCleared(user)),
      // Only show the link before documents are submitted; once pending, there's nothing left to do
      actionLink: user && !hasSubmittedDriverDocuments(user) ? '/app/trust' : undefined,
      actionLabel: 'Go to Trust Center',
      actionLabelAr: 'اذهب إلى مركز الثقة',
    },
  ];
}

function getProgress(steps: DriverReadinessStep[]) {
  const completedSteps = steps.filter(step => step.complete).length;
  const totalSteps = steps.length;
  return {
    completedSteps,
    totalSteps,
    progressPercent: totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0,
  };
}

export function getDriverReadinessSummary(
  user: WaselUser | null | undefined,
): DriverReadinessSummary {
  if (!user) {
    return {
      status: 'not_started',
      headline: 'Sign in to start',
      detail: 'Open your Wasel account to begin trust setup.',
      steps: buildSteps(null),
      ...getProgress(buildSteps(null)),
      canOfferRide: false,
      canCarryPackages: false,
    };
  }

  const steps = buildSteps(user);
  const offerRideGate = evaluateTrustCapability(user, 'offer_ride');
  const packageGate = evaluateTrustCapability(user, 'carry_packages');

  if (!hasDriverRole(user)) {
    return {
      status: 'not_started',
      headline: 'Turn on Driver mode',
      detail: 'Switch roles first so Wasel can review your account.',
      steps,
      ...getProgress(steps),
      canOfferRide: false,
      canCarryPackages: false,
    };
  }

  if (!user.phoneVerified || !user.emailVerified) {
    return {
      status: 'complete_profile',
      headline: 'Confirm your contact info',
      detail: 'Verify phone and email. Wasel will move you forward automatically.',
      steps,
      ...getProgress(steps),
      canOfferRide: false,
      canCarryPackages: false,
    };
  }

  if (!hasSubmittedDriverDocuments(user)) {
    return {
      status: 'complete_verification',
      headline: 'Submit your driver documents',
      detail: 'Add your driver license number in Trust Center to start the review.',
      steps,
      ...getProgress(steps),
      canOfferRide: false,
      canCarryPackages: false,
    };
  }

  if (!isDriverCleared(user)) {
    return {
      status: 'pending_review',
      headline: 'Documents submitted — review in progress',
      detail: 'Your documents are under review. Plan your route now; publishing unlocks after approval.',
      steps,
      ...getProgress(steps),
      canOfferRide: offerRideGate.allowed,
      canCarryPackages: false,
    };
  }

  return {
    status: 'ready',
    headline: 'Ready to post',
    detail: 'You can post rides, carry approved packages, and receive payouts.',
    steps,
    ...getProgress(steps),
    canOfferRide: offerRideGate.allowed,
    canCarryPackages: packageGate.allowed,
  };
}
