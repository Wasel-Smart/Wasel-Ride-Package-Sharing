// GENERATED FILE — DO NOT EDIT.
// Vendored from supabase/functions/make-server-0b1f4071/_shared/rbac.ts
// by scripts/prepare-edge-bundles.mjs so that this function is a closed,
// self-contained module graph. Edit the source of truth instead.
// GENERATED FILE — DO NOT EDIT.
// Vendored from supabase/functions/_shared/rbac.ts
// by scripts/prepare-edge-bundles.mjs so that this function is a closed,
// self-contained module graph. Edit the source of truth instead.
/**
 * Wasel RBAC — Deno/Edge Function Shared Entry Point
 *
 * Re-exports from the canonical @wasel/rbac package (Deno entry point) so the
 * service functions can import RBAC from './rbac.ts'.
 *
 * `npm run edge:sync` vendors that module into each function that uses it,
 * because `supabase functions deploy` uploads only the files under
 * supabase/functions/<function>/.
 */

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
  ROLE_PERMISSIONS_DENO as ROLE_PERMISSIONS,
  VALID_ROLES_DENO as VALID_ROLES,
  type AccessRole,
  type AccessPermission,
} from '../_vendor/packages/rbac/deno/index.ts';
