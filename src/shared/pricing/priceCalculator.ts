import type { PriceCalculationResult } from '../../services/trips';

interface DirectPriceCalculationResult extends PriceCalculationResult {
  breakdown: Record<string, number>;
}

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

const SIZE_SURCHARGE_JOD: Record<string, number> = {
  small: 0,
  medium: 0.75,
  large: 2.0,
  xlarge: 3.5,
};

export function toNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function resolveCorridorDistanceKm(
  originName?: string,
  destinationName?: string,
  fallbackKm = 8,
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
    const [a = '', b = ''] = pair.split(':');
    if (a && b && ((from.includes(a) && to.includes(b)) || (from.includes(b) && to.includes(a)))) {
      return km;
    }
  }
  return fallbackKm;
}

export function calculatePackageQuote(options: {
  originName?: string;
  destinationName?: string;
  weightKg?: number;
  size?: 'small' | 'medium' | 'large' | 'xlarge';
  fragile?: boolean;
  declaredValue?: number;
}): DirectPriceCalculationResult {
  const distanceKm = resolveCorridorDistanceKm(options.originName, options.destinationName, 8);
  const base = 3.5;
  const distanceCharge = Math.max(1, distanceKm) * 0.22;
  const weightCharge = Math.max(0, toNumber(options.weightKg, 0.5) - 1) * 0.35;
  const sizeSurcharge = options.size ? (SIZE_SURCHARGE_JOD[options.size] ?? 0) : 0;
  const fragileSurcharge = options.fragile ? 1.0 : 0;
  const declared = toNumber(options.declaredValue, 0);
  const insurance = declared > 0 ? Math.min(25, Number((declared * 0.01).toFixed(2))) : 0;
  const price = Number(
    (base + distanceCharge + weightCharge + sizeSurcharge + fragileSurcharge + insurance).toFixed(2),
  );

  return {
    price,
    currency: 'JOD',
    breakdown: {
      base,
      distance: Number(distanceCharge.toFixed(2)),
      weight: Number(weightCharge.toFixed(2)),
      size: sizeSurcharge,
      fragile: fragileSurcharge,
      insurance,
    },
  };
}

export function calculateDirectPrice(
  type: 'passenger' | 'package',
  weight?: number,
  distanceKm?: number,
  basePrice?: number,
): DirectPriceCalculationResult {
  const resolvedDistance = Math.max(1, toNumber(distanceKm, 8));
  const resolvedBase = Math.max(1, toNumber(basePrice, type === 'package' ? 3.5 : 2.5));
  const packageSurcharge = type === 'package' ? Math.max(0, toNumber(weight, 0.5) - 1) * 0.35 : 0;
  const distanceCharge = resolvedDistance * (type === 'package' ? 0.22 : 0.18);
  const precision = type === 'package' ? 2 : 3;
  const price = Number((resolvedBase + distanceCharge + packageSurcharge).toFixed(precision));
  return {
    price,
    currency: 'JOD',
    breakdown: {
      base: resolvedBase,
      distance: Number(distanceCharge.toFixed(3)),
      package: Number(packageSurcharge.toFixed(3)),
    },
  };
}
