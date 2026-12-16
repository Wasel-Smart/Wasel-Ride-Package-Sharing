import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

// Simulate the currently observed production configuration: account and
// Verify Service identifiers exist, but no API-key pair or auth token is set.
Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
Deno.env.set("STRIPE_SECRET_KEY", "sk_test_runtime_regression");
const accountPrefix = String.fromCharCode(65, 67);
const verifyPrefix = String.fromCharCode(86, 65);
Deno.env.set("TWILIO_ACCOUNT_SID", accountPrefix + "0".repeat(32));
Deno.env.set("TWILIO_VERIFY_SERVICE_SID", verifyPrefix + "0".repeat(32));
Deno.env.delete("TWILIO_AUTH_TOKEN");
Deno.env.delete("TWILIO_API_KEY_SID");
Deno.env.delete("TWILIO_API_KEY_SECRET");

const { hasTwilioVerifyRuntime } = await import(
  "../make-server-0b1f4071/_handlers/shared.ts"
);

Deno.test("phone verification fails closed without a Twilio credential pair", () => {
  assertEquals(hasTwilioVerifyRuntime(), false);
});
