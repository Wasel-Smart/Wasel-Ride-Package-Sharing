import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  calculatePackageCommission,
  calculatePackageDeliveryFee,
  resolveCorridorDistanceKm,
} from '../../../supabase/functions/_shared/package-pricing';
import { calculatePackageQuote } from '../../shared/pricing/priceCalculator';

describe('package-service pricing, commission, and OpenAPI contract', () => {
  it('keeps default 1-arg calculatePackageDeliveryFee backward-compatible', () => {
    expect(calculatePackageDeliveryFee(0.5)).toBe(5.26);
    expect(calculatePackageDeliveryFee(2)).toBe(5.61);
  });

  it('matches frontend calculatePackageQuote with backend calculatePackageDeliveryFee', () => {
    const serverFee = calculatePackageDeliveryFee(2, {
      originName: 'Amman',
      destinationName: 'Aqaba',
      size: 'large',
      fragile: true,
      declaredValue: 200,
    });
    const clientQuote = calculatePackageQuote({
      originName: 'Amman',
      destinationName: 'Aqaba',
      weightKg: 2,
      size: 'large',
      fragile: true,
      declaredValue: 200,
    });
    expect(resolveCorridorDistanceKm('Amman', 'Aqaba')).toBe(330);
    expect(clientQuote.price).toBe(serverFee);
  });

  it('computes 12% platform fee and 88% driver earning', () => {
    const split = calculatePackageCommission(10);
    expect(split.platformFee).toBe(1.2);
    expect(split.driverEarning).toBe(8.8);
  });

  it('documents all package-service endpoints in package-service.openapi.yaml', () => {
    const spec = readFileSync(
      resolve(process.cwd(), 'api-contracts/package-service.openapi.yaml'),
      'utf8',
    );
    const requiredPaths = [
      '/packages:',
      '/packages/sender/{userId}:',
      '/packages/carrier/{userId}:',
      '/packages/track/{trackingId}:',
      '/packages/{id}:',
      '/packages/{id}/assign-to-trip:',
      '/packages/{id}/cancel:',
      '/packages/{id}/dispute:',
      '/packages/{id}/verify-pickup:',
      '/packages/{id}/verify-delivery:',
      '/packages/{id}/deliver:',
      '/events:',
      '/health:',
    ];
    for (const p of requiredPaths) {
      expect(spec).toContain(p);
    }
  });
});
