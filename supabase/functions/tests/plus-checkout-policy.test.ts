import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { guardPlusCheckout } from '../make-server-0b1f4071/_handlers/plusCheckoutPolicy.ts';

Deno.test('Wasel Plus billing is disabled unless the release owner explicitly enables it', async () => {
  const response = guardPlusCheckout(false);
  assertEquals(response?.status, 503);
  assertEquals(await response?.json(), {
    error: 'Wasel Plus checkout is not enabled for this release.',
  });
});

Deno.test('Wasel Plus billing can proceed only after explicit server configuration', () => {
  assertEquals(guardPlusCheckout(true), null);
});
