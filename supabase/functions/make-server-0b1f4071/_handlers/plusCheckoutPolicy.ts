export function guardPlusCheckout(enabled: boolean): Response | null {
  if (enabled) {return null;}
  return Response.json(
    { error: 'Wasel Plus checkout is not enabled for this release.' },
    { status: 503 },
  );
}
