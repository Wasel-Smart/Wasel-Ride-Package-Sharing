import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { canUpdatePackageStatus } from '../make-server-0b1f4071/_shared/package-status-policy.ts';

Deno.test('package status policy — sender must use cancellation workflow', () => {
  assertEquals(canUpdatePackageStatus('sender', 'posted', 'cancelled'), false);
  assertEquals(canUpdatePackageStatus('sender', 'assigned', 'cancelled'), false);
  assertEquals(canUpdatePackageStatus('sender', 'in_transit', 'delivered'), false);
});

Deno.test('package status policy — carrier cannot skip verified pickup or delivery', () => {
  assertEquals(canUpdatePackageStatus('carrier', 'assigned', 'in_transit'), false);
  assertEquals(canUpdatePackageStatus('carrier', 'in_transit', 'out_for_delivery'), true);
  assertEquals(canUpdatePackageStatus('carrier', 'out_for_delivery', 'delivered'), false);
});

Deno.test('package status policy — staff cannot bypass cancellation or handoff workflows', () => {
  assertEquals(canUpdatePackageStatus('staff', 'posted', 'cancelled'), false);
  assertEquals(canUpdatePackageStatus('staff', 'in_transit', 'out_for_delivery'), false);
  assertEquals(canUpdatePackageStatus('staff', 'posted', 'assigned'), false);
  assertEquals(canUpdatePackageStatus('staff', 'in_transit', 'delivered'), false);
});

Deno.test('package status policy — unrelated users cannot change package state', () => {
  assertEquals(canUpdatePackageStatus('unrelated', 'posted', 'cancelled'), false);
});
