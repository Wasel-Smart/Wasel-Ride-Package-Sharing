import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { guardUnverifiedMovementMutation } from '../make-server-0b1f4071/_handlers/movementMembershipPolicy.ts';

Deno.test('Plus checkout, pass checkout, and unverified cancellation fail closed', async () => {
  for (const route of ['/activate-plus', '/start-pass', '/cancel-plus']) {
    const response = guardUnverifiedMovementMutation('POST', route);
    assertEquals(response?.status, 503);
    const body = await response?.json();
    assertEquals(typeof body.error, 'string');
    assertEquals(body.error.length > 0, true);
  }
});

Deno.test('client-supplied movement activity cannot award trusted rewards', async () => {
  const response = guardUnverifiedMovementMutation('POST', '/record-activity');
  assertEquals(response?.status, 503);
  assertEquals(await response?.json(), {
    error: 'Movement rewards require server-verified activity.',
  });
});

Deno.test('reads and non-purchase cancellation routes stay available', () => {
  assertEquals(guardUnverifiedMovementMutation('GET', '/'), null);
  assertEquals(guardUnverifiedMovementMutation('POST', '/cancel-pass'), null);
});
