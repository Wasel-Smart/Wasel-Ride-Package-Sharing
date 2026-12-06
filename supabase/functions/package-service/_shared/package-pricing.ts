// GENERATED FILE — DO NOT EDIT.
// Vendored from supabase/functions/_shared/package-pricing.ts
// by scripts/prepare-edge-bundles.mjs so that this function is a closed,
// self-contained module graph. Edit the source of truth instead.
const PACKAGE_BASE_PRICE_JOD = 3.5;
const PACKAGE_DISTANCE_KM = 8;
const PACKAGE_DISTANCE_RATE_JOD = 0.22;
const PACKAGE_WEIGHT_RATE_JOD = 0.35;
export const DEFAULT_PACKAGE_COMMISSION_PCT = 12;

const SIZE_SURCHARGE_JOD: Record<string, number> = {
  small: 0,
  medium: 0.75,
  large: 2.0,
  xlarge: 3.5,
};

const CITY_DISTANCES_KM: Record<string, number> = {
  'amman:zarqa': 25,
  'amman:salt': 28,
  'amman:madaba': 33,
  'amman:jerash': 48,
  'amman:dead sea': 55,
  'amman:mafraq': 68,
  'amman:irbid': 88,
  'amman:karak': 125,
  'amman:petra': 235,
  'amman:aqaba': 330,
  'irbid:zarqa': 72,
  'irbid:jerash': 42,
  'irbid:mafraq': 48,
  'irbid:aqaba': 410,
  'zarqa:mafraq': 46,
  'karak:aqaba': 210,
  'madaba:dead sea': 35,
};

export interface PackagePricingOptions {
  distanceKm?: number;
  originName?: string;
  destinationName?: string;
  size?: 'small' | 'medium' | 'large' | 'xlarge' | string;
  fragile?: boolean;
  declaredValue?: number;
}

export function resolveCorridorDistanceKm(
  originName?: string,
  destinationName?: string,
  fallbackKm = PACKAGE_DISTANCE_KM,
): number {
  const from = (originName ?? '').trim().toLowerCase();
  const to = (destinationName ?? '').trim().toLowerCase();
  if (!from || !to || from === to) {
    return fallbackKm;
  }
  const direct = CITY_DISTANCES_KM[`${from}:${to}`] ?? CITY_DISTANCES_KM[`${to}:${from}`];
  if (direct) {
    return direct;
  }
  for (const [pair, km] of Object.entries(CITY_DISTANCES_KM)) {
    const [a, b] = pair.split(':');
    if ((from.includes(a) && to.includes(b)) || (from.includes(b) && to.includes(a))) {
      return km;
    }
  }
  return fallbackKm;
}

/** Server-owned package quote matching the checkout calculation. */
export function calculatePackageDeliveryFee(
  weightKg: unknown,
  options?: PackagePricingOptions,
): number {
  const parsedWeight = Number(weightKg);
  const weight = Number.isFinite(parsedWeight) ? Math.max(0, parsedWeight) : 0.5;
  const distanceKm = options?.distanceKm && Number.isFinite(options.distanceKm)
    ? Math.max(1, options.distanceKm)
    : resolveCorridorDistanceKm(options?.originName, options?.destinationName, PACKAGE_DISTANCE_KM);

  const distanceCharge = Math.max(1, distanceKm) * PACKAGE_DISTANCE_RATE_JOD;
  const weightCharge = Math.max(0, weight - 1) * PACKAGE_WEIGHT_RATE_JOD;
  const sizeSurcharge = options?.size ? (SIZE_SURCHARGE_JOD[options.size] ?? 0) : 0;
  const fragileSurcharge = options?.fragile ? 1.0 : 0;
  const declared = Number(options?.declaredValue ?? 0);
  const insuranceSurcharge = Number.isFinite(declared) && declared > 0
    ? Math.min(25, Number((declared * 0.01).toFixed(2)))
    : 0;

  return Number(
    (PACKAGE_BASE_PRICE_JOD + distanceCharge + weightCharge + sizeSurcharge + fragileSurcharge + insuranceSurcharge)
      .toFixed(2),
  );
}

export function calculatePackageCommission(
  feeAmount: number,
  ratePct = DEFAULT_PACKAGE_COMMISSION_PCT,
): { platformFee: number; driverEarning: number } {
  const safeAmount = Math.max(0, Number.isFinite(feeAmount) ? feeAmount : 0);
  const safeRate = Math.min(100, Math.max(0, Number.isFinite(ratePct) ? ratePct : DEFAULT_PACKAGE_COMMISSION_PCT));
  const platformFee = Number((safeAmount * safeRate / 100).toFixed(3));
  const driverEarning = Number((safeAmount - platformFee).toFixed(3));
  return { platformFee, driverEarning };
}
