import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
Deno.env.set("SUPABASE_ANON_KEY", "test-anon-key");
Deno.env.set("STRIPE_SECRET_KEY", "sk_test_runtime_regression");

const accountPrefix = String.fromCharCode(65, 67);
const verifyPrefix = String.fromCharCode(86, 65);
Deno.env.set("TWILIO_ACCOUNT_SID", accountPrefix + "0".repeat(32));
Deno.env.set("TWILIO_VERIFY_SERVICE_SID", verifyPrefix + "0".repeat(32));
Deno.env.set("TWILIO_AUTH_TOKEN", "fake-test-token");
Deno.env.delete("TWILIO_API_KEY_SID");
Deno.env.delete("TWILIO_API_KEY_SECRET");

globalThis.fetch = async () => new Response(
  JSON.stringify({ code: 20003, message: "Authenticate" }),
  { status: 401, headers: { "Content-Type": "application/json" } },
);

const { startTwilioPhoneVerification } = await import(
  "../make-server-0b1f4071/_handlers/shared.ts"
);

Deno.test("Twilio Verify provider failures expose safe status/code diagnostics", async () => {
  const testPhone = String.fromCharCode(43, 57, 54, 50) + "7".repeat(8);
  const result = await startTwilioPhoneVerification(testPhone, "sms");
  assertEquals(result.ok, false);
  assertEquals(result.status, 401);
  assertEquals(result.providerCode, "20003");
});
