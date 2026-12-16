import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const authUserId = "11111111-1111-4111-8111-111111111111";
const canonicalUserId = "22222222-2222-4222-8222-222222222222";
const authUser = {
  id: authUserId,
  aud: "authenticated",
  role: "authenticated",
  email: "communications-test@example.invalid",
  email_confirmed_at: "2026-12-16T00:00:00.000Z",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: { full_name: "Communications Test" },
  created_at: "2026-12-16T00:00:00.000Z",
  updated_at: "2026-12-16T00:00:00.000Z",
};
const canonicalUser = {
  id: canonicalUserId,
  auth_user_id: authUserId,
  email: authUser.email,
  full_name: "Communications Test",
  phone_number: null,
  role: "passenger",
  profile_status: "active",
  verification_level: "basic",
  phone_verified_at: null,
  email_verified_at: "2026-12-16T00:00:00.000Z",
  avatar_url: null,
  two_factor_enabled: false,
  referral_code: null,
  created_at: "2026-12-16T00:00:00.000Z",
  updated_at: "2026-12-16T00:00:00.000Z",
};
const preferences = {
  user_id: canonicalUserId,
  in_app_enabled: true,
  push_enabled: true,
  email_enabled: true,
  sms_enabled: false,
  whatsapp_enabled: false,
  trip_updates_enabled: true,
  booking_requests_enabled: true,
  messages_enabled: true,
  promotions_enabled: false,
  prayer_reminders_enabled: true,
  critical_alerts_enabled: true,
  preferred_language: "en",
};
const deliveries = [{
  delivery_id: "33333333-3333-4333-8333-333333333333",
  user_id: canonicalUserId,
  channel: "email",
  delivery_status: "queued",
  created_at: "2026-12-16T00:00:00.000Z",
}];

Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
Deno.env.set("SUPABASE_ANON_KEY", "test-anon-key");
Deno.env.set("STRIPE_SECRET_KEY", "sk_test_runtime_regression");

// Mock only the Supabase endpoints used by these read handlers. This exercises
// the authenticated path without a live project or real credentials.
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  let body: unknown = { message: "Unexpected test request" };
  let status = 404;

  if (url.pathname.endsWith("/auth/v1/user")) {
    body = authUser;
    status = 200;
  } else if (url.pathname.endsWith("/rest/v1/users")) {
    body = canonicalUser;
    status = 200;
  } else if (url.pathname.endsWith("/rest/v1/communication_preferences")) {
    body = preferences;
    status = 200;
  } else if (url.pathname.endsWith("/rest/v1/communication_deliveries")) {
    body = deliveries;
    status = 200;
  }

  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
};

const {
  handleGetCommunicationPreferences,
  handlePatchCommunicationPreferences,
  handleQueueCommunicationDeliveries,
  handleGetCommunicationDeliveries,
} = await import("../make-server-0b1f4071/_handlers/communications.ts");

function request(path: string, method = "GET", authenticated = false) {
  const headers = new Headers();
  if (authenticated) headers.set("Authorization", "Bearer valid-test-user-token");
  if (method !== "GET") headers.set("Content-Type", "application/json");
  return new Request(`https://example.supabase.co/functions/v1/make-server-0b1f4071${path}`, {
    method,
    headers,
    body: method === "GET" ? undefined : "{}",
  });
}

Deno.test("anonymous GET cannot read communication preferences", async () => {
  const response = await handleGetCommunicationPreferences(request("/communications/preferences"));
  assertEquals(response.status, 401);
});

Deno.test("authenticated GET reads only the canonical user's communication preferences", async () => {
  const response = await handleGetCommunicationPreferences(
    request("/communications/preferences", "GET", true),
  );
  assertEquals(response.status, 200);
  const result = await response.json();
  assertEquals(result.preferences.user_id, canonicalUserId);
  assertEquals(result.preferences.sms_enabled, false);
});

Deno.test("anonymous GET cannot read communication delivery history", async () => {
  const response = await handleGetCommunicationDeliveries(request("/communications/deliveries"));
  assertEquals(response.status, 401);
});

Deno.test("authenticated GET reads only the canonical user's delivery history", async () => {
  const response = await handleGetCommunicationDeliveries(
    request("/communications/deliveries", "GET", true),
  );
  assertEquals(response.status, 200);
  const result = await response.json();
  assertEquals(result.deliveries.length, 1);
  assertEquals(result.deliveries[0].user_id, canonicalUserId);
});

Deno.test("anonymous PATCH cannot change communication preferences", async () => {
  const response = await handlePatchCommunicationPreferences(
    request("/communications/preferences", "PATCH"),
  );
  assertEquals(response.status, 401);
});

Deno.test("anonymous POST cannot enqueue communication deliveries", async () => {
  const response = await handleQueueCommunicationDeliveries(
    request("/communications/deliver", "POST"),
  );
  assertEquals(response.status, 401);
});
