import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
Deno.env.set("SUPABASE_ANON_KEY", "test-anon-key");
Deno.env.set("STRIPE_SECRET_KEY", "sk_test_runtime_regression");

const {
  handleGetCommunicationPreferences,
  handlePatchCommunicationPreferences,
  handleQueueCommunicationDeliveries,
  handleGetCommunicationDeliveries,
} = await import("../make-server-0b1f4071/_handlers/communications.ts");

function request(path: string, method = "GET") {
  return new Request(`https://example.supabase.co/functions/v1/make-server-0b1f4071${path}`, {
    method,
    headers: method === "GET" ? {} : { "Content-Type": "application/json" },
    body: method === "GET" ? undefined : "{}",
  });
}

Deno.test("anonymous GET cannot read communication preferences", async () => {
  const response = await handleGetCommunicationPreferences(request("/communications/preferences"));
  assertEquals(response.status, 401);
});

Deno.test("anonymous GET cannot read communication delivery history", async () => {
  const response = await handleGetCommunicationDeliveries(request("/communications/deliveries"));
  assertEquals(response.status, 401);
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
