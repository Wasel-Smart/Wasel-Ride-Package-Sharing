const checkoutRoutes = new Set(['/activate-plus', '/start-pass', '/cancel-plus']);

/** Blocks membership purchases until a verified payment flow is connected. */
export function guardUnverifiedMovementMutation(method: string, route: string): Response | null {
  if (method !== 'POST') {return null;}

  if (checkoutRoutes.has(route)) {
    return Response.json(
      { error: route === '/cancel-plus'
        ? 'Subscription cancellation must be completed through the billing provider.'
        : 'Secure checkout is not configured. Membership status was not changed.' },
      { status: 503 },
    );
  }

  if (route === '/record-activity') {
    return Response.json(
      { error: 'Movement rewards require server-verified activity.' },
      { status: 503 },
    );
  }

  return null;
}
