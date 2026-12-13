import { assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { ensureCanonicalUserForAuth } from '../make-server-0b1f4071/_handlers/shared.ts';

type Row = Record<string, unknown>;

function createAdmin(initialRows: Row[] = []) {
  const rows = [...initialRows];
  const admin = {
    from(table: string) {
      let operation: 'select' | 'insert' | 'update' = 'select';
      let filters: Array<(row: Row) => boolean> = [];
      let values: Row = {};

      const query = {
        select() {
          return query;
        },
        eq(column: string, value: unknown) {
          filters.push(row => row[column] === value);
          return query;
        },
        is(column: string, value: unknown) {
          filters.push(row => row[column] === value);
          return query;
        },
        insert(row: Row) {
          operation = 'insert';
          values = row;
          return query;
        },
        update(patch: Row) {
          operation = 'update';
          values = patch;
          return query;
        },
        async maybeSingle() {
          const matching = rows.find(row => row.__table === table && filters.every(filter => filter(row)));
          if (operation === 'update' && matching) {
            Object.assign(matching, values);
            return { data: { ...matching }, error: null };
          }
          return { data: matching ? { ...matching } : null, error: null };
        },
        async single() {
          if (operation === 'insert') {
            const duplicate = rows.some(row => row.__table === table && (
              row.id === values.id || row.auth_user_id === values.auth_user_id ||
              row.email === values.email || row.phone_number === values.phone_number
            ));
            if (duplicate) {
              return { data: null, error: { code: '23505' } };
            }
            const inserted = { ...values, __table: table };
            rows.push(inserted);
            return { data: { ...inserted }, error: null };
          }
          return { data: null, error: null };
        },
      };

      return query;
    },
  };
  return { admin, rows };
}

const authUserId = '3bb40c7d-c355-4f50-a6ee-4c8ebc8dcb12';
const authUser = { id: authUserId, email: 'rider@example.test', user_metadata: { full_name: 'Test Rider' } };

Deno.test('profile bootstrap links a legacy canonical row by auth UUID instead of inserting a duplicate', async () => {
  const { admin, rows } = createAdmin([{
    __table: 'users', id: authUserId, auth_user_id: null,
    email: 'rider@example.test', phone_number: 'pending-legacy', full_name: 'Legacy Rider',
  }]);

  const result = await ensureCanonicalUserForAuth(admin as never, authUser as never);

  assertEquals(result.id, authUserId);
  assertEquals(result.auth_user_id, authUserId);
  assertEquals(rows.length, 1);
});

Deno.test('profile bootstrap is idempotent for repeated requests', async () => {
  const { admin, rows } = createAdmin();

  const first = await ensureCanonicalUserForAuth(admin as never, authUser as never);
  const second = await ensureCanonicalUserForAuth(admin as never, authUser as never);

  assertEquals(first.id, authUserId);
  assertEquals(second.id, authUserId);
  assertEquals(rows.filter(row => row.__table === 'users').length, 1);
});

Deno.test('profile bootstrap refuses to attach an auth account to a row owned by another auth UUID', async () => {
  const { admin } = createAdmin([{
    __table: 'users', id: authUserId, auth_user_id: '0f1eb302-c956-4c49-ae2c-6be29ac23a10',
    email: 'other@example.test', phone_number: '+962790000001', full_name: 'Other Rider',
  }]);

  await assertRejects(
    () => ensureCanonicalUserForAuth(admin as never, authUser as never),
    Error,
    'linked to a different authentication account',
  );
});

Deno.test('verified OAuth email links its existing unclaimed canonical profile', async () => {
  const legacyProfileId = 'e404afc0-0933-45e2-bc62-27844f1b9d7e';
  const verifiedAuthUser = {
    ...authUser,
    email_confirmed_at: '2026-12-14T00:00:00.000Z',
  };
  const { admin, rows } = createAdmin([{
    __table: 'users', id: legacyProfileId, auth_user_id: null,
    email: 'rider@example.test', phone_number: '+962790000001', full_name: 'Existing Rider',
  }]);

  const result = await ensureCanonicalUserForAuth(admin as never, verifiedAuthUser as never);

  assertEquals(result.id, legacyProfileId);
  assertEquals(result.auth_user_id, authUserId);
  assertEquals(rows.length, 1);
});

Deno.test('verified email cannot claim a canonical profile linked to another auth account', async () => {
  const verifiedAuthUser = {
    ...authUser,
    email_confirmed_at: '2026-12-14T00:00:00.000Z',
  };
  const { admin } = createAdmin([{
    __table: 'users', id: 'e404afc0-0933-45e2-bc62-27844f1b9d7e',
    auth_user_id: '0f1eb302-c956-4c49-ae2c-6be29ac23a10',
    email: 'rider@example.test', phone_number: '+962790000001', full_name: 'Existing Rider',
  }]);

  await assertRejects(
    () => ensureCanonicalUserForAuth(admin as never, verifiedAuthUser as never),
    Error,
    'already linked to another authentication account',
  );
});
