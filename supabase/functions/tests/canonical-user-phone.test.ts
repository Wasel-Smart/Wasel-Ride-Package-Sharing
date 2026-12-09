import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { ensureCanonicalUserForAuth } from '../make-server-0b1f4071/_handlers/shared.ts';
import { getCanonicalPhoneNumber } from '../make-server-0b1f4071/_shared/phone.ts';

Deno.test('canonical profile bootstrap keeps an absent phone valid under the required unique column', () => {
  assertEquals(getCanonicalPhoneNumber(null, 'auth-user-123'), 'pending-auth-user-123');
  assertEquals(getCanonicalPhoneNumber('   ', 'auth-user-123'), 'pending-auth-user-123');
});

Deno.test('canonical profile bootstrap preserves an existing phone number', () => {
  assertEquals(getCanonicalPhoneNumber('+962791234567', 'auth-user-123'), '+962791234567');
  assertEquals(getCanonicalPhoneNumber(' +962791234567 ', 'auth-user-123'), '+962791234567');
});

Deno.test('canonical profile bootstrap never inserts null into required users.phone_number', async () => {
  const insertedUsers: Record<string, unknown>[] = [];
  const admin = {
    from(table: string) {
      if (table === 'users') {
        return {
          select() {
            return { eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) };
          },
          insert(user: Record<string, unknown>) {
            insertedUsers.push(user);
            return { select: () => ({ single: async () => ({ data: user, error: null }) }) };
          },
        };
      }
      return { insert: async () => ({ data: null, error: null }) };
    },
  };

  await ensureCanonicalUserForAuth(
    admin as never,
    { id: 'auth-user-123', email: 'user@example.com', user_metadata: {} },
  );

  assertEquals(insertedUsers[0]?.phone_number, 'pending-auth-user-123');
});
