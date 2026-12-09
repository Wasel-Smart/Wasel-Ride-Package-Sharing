import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { restorePhoneAfterFailedDelivery } from '../make-server-0b1f4071/_handlers/trust.ts';

Deno.test('failed first-time OTP delivery clears the unverified pending phone', async () => {
  let update: Record<string, unknown> | null = null;
  const query = {
    update(value: Record<string, unknown>) {
      update = value;
      return this;
    },
    eq() {
      return Promise.resolve({ error: null });
    },
  };
  const admin = { from: () => query };

  await restorePhoneAfterFailedDelivery(admin as never, 'user-1', null, null);

  assertEquals(update, { phone_number: null, phone_verified_at: null });
});

Deno.test('failed replacement delivery restores the previously verified phone', async () => {
  let update: Record<string, unknown> | null = null;
  const query = {
    update(value: Record<string, unknown>) {
      update = value;
      return this;
    },
    eq() {
      return Promise.resolve({ error: null });
    },
  };
  const admin = { from: () => query };

  await restorePhoneAfterFailedDelivery(admin as never, 'user-1', '+962790000000', '2026-01-01T00:00:00.000Z');

  assertEquals(update, {
    phone_number: '+962790000000',
    phone_verified_at: '2026-01-01T00:00:00.000Z',
  });
});
