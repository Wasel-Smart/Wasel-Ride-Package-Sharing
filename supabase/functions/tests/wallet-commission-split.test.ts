/**
 * Deterministic regression test for the commission payout split bug.
 *
 * Bug: app_credit_driver_earnings credited `booking.amount` (the full fare) to
 * the driver wallet instead of `booking.driver_earning`, so Wasel received 0% of
 * every trip regardless of the configured commission rate.
 *
 * Fix: migration 20261127000000_fix_commission_payout_split.sql rewrites the SQL
 * function to use driver_earning.  resolveCommissionPayout() in pure-helpers.ts
 * is the TypeScript reference for the same CASE logic and is tested here.
 *
 * Run with:
 *   npm run test:edge -- wallet-commission-split
 */

import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

const { resolveCommissionPayout } = await import(
  '../make-server-0b1f4071/_shared/pure-helpers.ts'
);

// ── Core split cases ──────────────────────────────────────────────────────────

Deno.test( 'commission split: driver receives driver_earning, not the full amount', () => {
  // A booking where the passenger paid 100 JOD and the platform rate is 12%.
  const result = resolveCommissionPayout( {
    amount:          100,
    driver_earning:   88,   // 100 - 12
    platform_fee:     12,
  } );

  assertEquals( result.driverPayout,            88,   'driver must receive 88, not 100' );
  assertEquals( result.platformFee,             12,   'platform must receive 12' );
  assertEquals( result.usedCommissionColumns,   true );
} );

Deno.test( 'commission split: driver_earning + platform_fee equals full amount', () => {
  const amount          = 56.50;
  const commissionRate  = 0.12;
  const platformFee     = Number( ( amount * commissionRate ).toFixed( 3 ) );
  const driverEarning   = amount - platformFee;

  const result = resolveCommissionPayout( { amount, driver_earning: driverEarning, platform_fee: platformFee } );

  assertEquals(
    Number( ( result.driverPayout + result.platformFee ).toFixed( 3 ) ),
    amount,
    'payout + fee must equal the original amount',
  );
} );

Deno.test( 'commission split: pre-commission row (driver_earning = 0) pays full amount with no platform fee', () => {
  // Bookings created before migration 20261126030000 have driver_earning = 0.
  // The fix must not under-pay those drivers.
  const result = resolveCommissionPayout( {
    amount:          75,
    driver_earning:   0,
    platform_fee:     0,
  } );

  assertEquals( result.driverPayout,            75,   'pre-commission driver must receive full 75' );
  assertEquals( result.platformFee,              0,   'no ledger entry for pre-commission rows' );
  assertEquals( result.usedCommissionColumns,   false );
} );

Deno.test( 'commission split: a 15% rate reduces the driver payout correctly', () => {
  // Verify a different rate is handled correctly.
  const result = resolveCommissionPayout( {
    amount:          200,
    driver_earning:  170,
    platform_fee:     30,
  } );

  assertEquals( result.driverPayout,  170 );
  assertEquals( result.platformFee,    30 );
  assertEquals( result.usedCommissionColumns, true );
} );

Deno.test( 'commission split: fractional JOD (3 decimal rounding)', () => {
  // Checks that sub-fils precision is preserved by the caller.
  const result = resolveCommissionPayout( {
    amount:          33.333,
    driver_earning:  29.333,
    platform_fee:     4.000,
  } );

  assertEquals( result.driverPayout, 29.333 );
  assertEquals( result.platformFee,   4.000 );
} );

// ── Edge cases ────────────────────────────────────────────────────────────────

Deno.test( 'commission split: amount = 0 and driver_earning = 0 is treated as pre-commission', () => {
  // A zero-price trip should not throw and should not enter the commission branch.
  const result = resolveCommissionPayout( { amount: 0, driver_earning: 0, platform_fee: 0 } );
  assertEquals( result.driverPayout,            0 );
  assertEquals( result.platformFee,             0 );
  assertEquals( result.usedCommissionColumns,   false );
} );
