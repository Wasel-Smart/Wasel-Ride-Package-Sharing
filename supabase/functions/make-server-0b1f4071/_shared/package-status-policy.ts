export type PackageStatusActor = 'sender' | 'carrier' | 'staff' | 'unrelated';

/**
 * Valid status transitions for the package lifecycle.
 *
 * State machine:
 *   posted -> assigned -> in_transit -> out_for_delivery -> delivered -> completed
 *
 * Assignment and all verification steps (pickup, delivery) are gated by their
 * own dedicated routes with OTP/code checks.  This function covers the narrower
 * set of status updates that go through the generic /status endpoint — it must
 * never allow a shortcut that bypasses a code-verified step.
 *
 * sender:   no generic status updates allowed; cancellation goes via /cancel.
 * carrier:  may move in_transit -> out_for_delivery only.
 * staff:    may move: assigned -> in_transit (admin override with reason),
 *                     out_for_delivery -> in_transit (re-route),
 *                     any -> return_pending (exception handling),
 *                     return_pending -> returned.
 * unrelated: nothing.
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
    // Carrier may only advance from in_transit to out_for_delivery.
    // Delivery itself requires the receiver OTP via /verify-delivery.
    return currentStatus === 'in_transit' && nextStatus === 'out_for_delivery';
  }

  if (actor === 'staff') {
    const allowed: Array<[string, string]> = [
      // Admin override: trip started but pickup code lost/expired
      ['assigned', 'in_transit'],
      // Re-route: carrier needs to go back to in_transit from out_for_delivery
      ['out_for_delivery', 'in_transit'],
      // Exception: delivery failed / refused — open return workflow
      ['in_transit', 'return_pending'],
      ['out_for_delivery', 'return_pending'],
      ['delivered', 'return_pending'],
      // Close return
      ['return_pending', 'returned'],
      // Expire an unassigned package
      ['posted', 'expired'],
      // Reject a package (e.g. prohibited items found on inspection)
      ['assigned', 'rejected'],
    ];
    return allowed.some(([from, to]) => from === currentStatus && to === nextStatus);
  }

  return false;
}

/**
 * Translate the operative 'status' column value to the richer lifecycle enum.
 * Used when writing booking_lifecycle_status alongside a status update.
 */
export function statusToLifecycle(status: string): string {
  const map: Record<string, string> = {
    posted:            'PUBLISHED',
    assigned:          'MATCHED',
    in_transit:        'IN_TRANSIT',
    out_for_delivery:  'IN_TRANSIT',
    delivered:         'DELIVERED',
    completed:         'COMPLETED',
    cancelled:         'CANCELLED',
    disputed:          'DISPUTED',
    expired:           'EXPIRED',
    rejected:          'REJECTED',
    return_pending:    'RETURN_PENDING',
    returned:          'RETURNED',
  };
  return map[status] ?? 'PUBLISHED';
}
