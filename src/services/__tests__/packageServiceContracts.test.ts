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

  it('keeps package persistence private and aligned with the live trip schema', () => {
    const migration = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261208093548_wasel_package_service_schema_v1.sql'),
      'utf8',
    );
    const packageHandler = readFileSync(
      resolve(process.cwd(), 'supabase/functions/package-service/index.ts'),
      'utf8',
    );
    const serverHandler = readFileSync(
      resolve(process.cwd(), 'supabase/functions/make-server-0b1f4071/_handlers/packages.ts'),
      'utf8',
    );
    const tripHandler = readFileSync(
      resolve(process.cwd(), 'supabase/functions/make-server-0b1f4071/_handlers/trips.ts'),
      'utf8',
    );
    const directTripService = readFileSync(
      resolve(process.cwd(), 'src/services/directSupabase/trips.ts'),
      'utf8',
    );
    const rateLimitMigration = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261208094315_package_rate_limit_rpc.sql'),
      'utf8',
    );

    expect(migration).toContain('create table public.packages');
    expect(migration).toContain('create table public.package_events');
    expect(migration).toContain('alter table public.packages enable row level security');
    expect(migration).toContain('alter table public.package_events enable row level security');
    expect(migration).toContain('from public, anon, authenticated');
    expect(migration).toContain('allow_packages boolean not null default false');

    for (const source of [packageHandler, serverHandler]) {
      expect(source).toMatch(/\.eq\(\s*['"]status['"],\s*['"]published['"]\s*\)/);
      expect(source).toMatch(/\.eq\(\s*['"]id['"],/);
      expect(source).not.toContain('trip_status');
      expect(source).not.toContain('origin_city');
      expect(source).not.toContain('destination_city');
    }

    expect(tripHandler).toContain("status: 'published'");
    expect(tripHandler).toContain('package_slots_remaining:');
    expect(directTripService).toContain(".eq('id', tripId)");
    expect(directTripService).toContain(".in('status', ['published', 'in-progress'])");
    expect(directTripService).not.toContain('origin_city');
    expect(directTripService).not.toContain('trip_status');
    expect(rateLimitMigration).toContain('create function public.check_rate_limit');
    expect(rateLimitMigration).toContain('security definer');
    expect(rateLimitMigration).toContain('grant execute on function public.check_rate_limit');
  });

  it('performs package auto-assignment writes only once per created package', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'supabase/functions/make-server-0b1f4071/_handlers/packages.ts'),
      'utf8',
    );
    const createRoute = source
      .split("if ( request.method === 'POST' && path === '/packages' ) {")[1]
      ?.split("if ( request.method === 'GET' && path.startsWith( '/packages/carrier/' ) )")[0];

    expect(createRoute).toBeDefined();
    expect(createRoute?.match(/\.from\( 'packages' \)\s*\.update/g) ?? []).toHaveLength(1);
    expect(createRoute?.match(/\.from\( 'package_events' \)\.insert/g) ?? []).toHaveLength(1);
    expect(createRoute).toContain('package request remains created');
    expect(createRoute).not.toContain("return packageServerError( 'create-package-assignment'");
    expect(createRoute).toContain('responsePackage = assignedPackage');
  });
});
