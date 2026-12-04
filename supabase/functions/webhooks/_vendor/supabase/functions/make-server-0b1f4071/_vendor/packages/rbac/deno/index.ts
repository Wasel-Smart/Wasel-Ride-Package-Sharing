// GENERATED FILE — DO NOT EDIT.
// Vendored from supabase/functions/make-server-0b1f4071/_vendor/packages/rbac/deno/index.ts
// by scripts/prepare-edge-bundles.mjs so that this function is a closed,
// self-contained module graph. Edit the source of truth instead.
// GENERATED FILE — DO NOT EDIT.
// Vendored from packages/rbac/deno/index.ts
// by scripts/prepare-edge-bundles.mjs so that this function is a closed,
// self-contained module graph. Edit the source of truth instead.
/**
 * Wasel RBAC — Deno/Edge Function Entry Point
 *
 * This file is the Deno-compatible export of the canonical RBAC definitions.
 * It re-exports from the main source so there is exactly ONE permission matrix.
 *
 * It used to carry a second hand-copied matrix ("we can't easily import the const from
 * src without bundling"). That was an authorization-drift risk: editing one matrix and
 * not the other would silently give the backend different permissions from the frontend.
 * `npm run edge:sync` already vendors `../src/index.ts` next to this file, so a plain
 * relative import works on the edge runtime and the copy was never needed.
 */

// Re-export all types and functions from the canonical source
export type {
  AccessRole,
  AccessPermission,
} from '../src/index.ts';

export {
  hasPermission,
  assertPermission,
  resolveAccessRole,
  userHasPermission,
  getRolePermissions,
  getRolesWithPermission,
  getAllRoles,
  getAllPermissions,
  isHighPrivilegeRole,
  canWritePayments,
  canManageUsers,
} from '../src/index.ts';

import { ROLE_PERMISSIONS, VALID_ROLES } from '../src/index.ts';

// Names and loose typing kept for existing edge-function callers, which index the
// matrix with raw (unvalidated) role strings.
export const ROLE_PERMISSIONS_DENO: Record<string, readonly string[]> = ROLE_PERMISSIONS;
export const VALID_ROLES_DENO = VALID_ROLES;
