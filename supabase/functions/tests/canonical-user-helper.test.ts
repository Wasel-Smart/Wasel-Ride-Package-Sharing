import { assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";

Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
Deno.env.set("SUPABASE_ANON_KEY", "test-anon-key");
Deno.env.set("STRIPE_SECRET_KEY", "sk_test_runtime_regression");

const { ensureCanonicalUserForAuth } = await import(
  "../make-server-0b1f4071/_handlers/shared.ts"
);

Deno.test("canonical bootstrap refuses a missing auth UUID before any insert", async () => {
  await assertRejects(
    () => ensureCanonicalUserForAuth(
      null as never,
      {},
      {},
      "test-bearer-token",
    ),
    Error,
    "Authenticated user id is missing or invalid",
  );
});
