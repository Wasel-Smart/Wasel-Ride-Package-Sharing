/**
 * Deterministic eligibility rules for the document-backed checks. These are pure
 * functions evaluated from OCR'd / provider-confirmed field values — they never
 * call a network and never assume a document is authentic (authenticity is a
 * separate check owned by the provider adapter).
 */

export type EligibilityStatus = 'eligible' | 'not_eligible' | 'expired' | 'incomplete';

export interface EligibilityResult {
  status: EligibilityStatus;
  reasons: string[];
}

/** Default grace window (days) before an expiry is surfaced as a warning. */
export const EXPIRY_WARNING_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDate(value: unknown): Date | null {
  if (!value) {
    return null;
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** True when `expiry` is in the past relative to `now`. */
export function isExpired(expiry: unknown, now: Date = new Date()): boolean {
  const date = parseDate(expiry);
  if (!date) {
    return false;
  }
  return date.getTime() <= now.getTime();
}

/** Days until `expiry`, negative when already expired, null when unparseable. */
export function daysUntilExpiry(expiry: unknown, now: Date = new Date()): number | null {
  const date = parseDate(expiry);
  if (!date) {
    return null;
  }
  return Math.ceil((date.getTime() - now.getTime()) / DAY_MS);
}

export interface LicenceInput {
  number?: string | null;
  /** Licence categories/endorsements held, e.g. ['B', 'C']. */
  categories?: string[] | null;
  expiry?: string | null;
  /** Categories the platform requires for the requested vehicle class. */
  requiredCategories?: string[] | null;
  now?: Date;
}

/**
 * Evaluates a driving licence for category, presence and expiry.
 * A licence with no parseable expiry is treated as incomplete (escalate), never
 * as valid — the platform must not activate a driver on an unverifiable expiry.
 */
export function evaluateLicence(input: LicenceInput): EligibilityResult {
  const reasons: string[] = [];
  const number = String(input.number ?? '').trim();
  if (number.length < 4) {
    reasons.push('Driving licence number is missing or too short.');
  }

  const held = (input.categories ?? []).map(c => String(c).trim().toUpperCase()).filter(Boolean);
  const required = (input.requiredCategories ?? [])
    .map(c => String(c).trim().toUpperCase())
    .filter(Boolean);
  const missingCategories = required.filter(c => !held.includes(c));
  if (missingCategories.length > 0) {
    reasons.push(`Licence is missing required category: ${missingCategories.join(', ')}.`);
  }

  const now = input.now ?? new Date();
  const expiry = parseDate(input.expiry);
  if (!expiry) {
    reasons.push('Licence expiry date could not be verified.');
    return { status: 'incomplete', reasons };
  }
  if (isExpired(input.expiry, now)) {
    reasons.push('Driving licence has expired.');
    return { status: 'expired', reasons };
  }

  if (reasons.length > 0) {
    return { status: 'not_eligible', reasons };
  }
  return { status: 'eligible', reasons: [] };
}

export interface InsuranceInput {
  policyNumber?: string | null;
  expiry?: string | null;
  now?: Date;
}

export function evaluateInsurance(input: InsuranceInput): EligibilityResult {
  const reasons: string[] = [];
  if (String(input.policyNumber ?? '').trim().length < 3) {
    reasons.push('Insurance policy number is missing.');
  }
  const now = input.now ?? new Date();
  if (!parseDate(input.expiry)) {
    reasons.push('Insurance expiry date could not be verified.');
    return { status: 'incomplete', reasons };
  }
  if (isExpired(input.expiry, now)) {
    reasons.push('Insurance has expired.');
    return { status: 'expired', reasons };
  }
  if (reasons.length > 0) {
    return { status: 'not_eligible', reasons };
  }
  return { status: 'eligible', reasons: [] };
}

export interface InspectionInput {
  status?: string | null;
  expiry?: string | null;
  now?: Date;
}

export function evaluateInspection(input: InspectionInput): EligibilityResult {
  const reasons: string[] = [];
  const status = String(input.status ?? '').trim().toLowerCase();
  if (status === 'rejected') {
    return { status: 'not_eligible', reasons: ['Vehicle inspection is marked as rejected.'] };
  }
  const now = input.now ?? new Date();
  if (status === 'expired' || isExpired(input.expiry, now)) {
    return { status: 'expired', reasons: ['Vehicle inspection has expired.'] };
  }
  if (status !== 'approved' && status !== 'passed' && status !== 'valid') {
    reasons.push('Vehicle inspection has not been approved.');
    return { status: 'incomplete', reasons };
  }
  if (reasons.length > 0) {
    return { status: 'not_eligible', reasons };
  }
  return { status: 'eligible', reasons: [] };
}

export interface VehicleRegistrationInput {
  plateNumber?: string | null;
  make?: string | null;
  model?: string | null;
  /** Registered owner full name / id. */
  ownerName?: string | null;
  /** Driver full name / id, for ownership matching. */
  driverName?: string | null;
  /** Explicit authorization (e.g. company lease letter) on file. */
  authorized?: boolean | null;
  now?: Date;
}

/**
 * Evaluates vehicle registration completeness and the ownership/authorization
 * link between the driver and the vehicle.
 */
export function evaluateVehicleRegistration(
  input: VehicleRegistrationInput,
): EligibilityResult {
  const reasons: string[] = [];
  if (String(input.plateNumber ?? '').trim().length < 3) {
    reasons.push('Vehicle plate number is missing.');
  }
  if (String(input.make ?? '').trim().length < 1 || String(input.model ?? '').trim().length < 1) {
    reasons.push('Vehicle make/model is incomplete.');
  }

  const owner = String(input.ownerName ?? '').trim().toLowerCase();
  const driver = String(input.driverName ?? '').trim().toLowerCase();
  const ownedByDriver = owner.length > 0 && driver.length > 0 && owner === driver;
  if (!ownedByDriver && input.authorized !== true) {
    reasons.push('Driver is neither the registered owner nor authorized to use this vehicle.');
  }

  if (reasons.length > 0) {
    return { status: 'not_eligible', reasons };
  }
  return { status: 'eligible', reasons: [] };
}