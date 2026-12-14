export type PackageStatusActor = 'sender' | 'carrier' | 'staff' | 'unrelated';

/**
 * Generic status updates deliberately cannot assign or deliver a package.
 * Assignment must claim trip capacity, and delivery must pass the one-time
 * receiver code through the dedicated verification route.
 */
export function canUpdatePackageStatus(
  actor: PackageStatusActor,
  currentStatus: string,
  nextStatus: string,
): boolean {
  if (actor === 'sender') {
    return false;
  }
  if (actor === 'carrier') {
    return currentStatus === 'in_transit' && nextStatus === 'out_for_delivery';
  }
  return false;
}
