BEGIN;

-- Keep the canonical database role enum aligned with the platform's RBAC model.
-- These values are server-assigned; public.users remains inaccessible to clients.
ALTER TYPE public.user_role_v2 ADD VALUE IF NOT EXISTS 'both';
ALTER TYPE public.user_role_v2 ADD VALUE IF NOT EXISTS 'support';
ALTER TYPE public.user_role_v2 ADD VALUE IF NOT EXISTS 'operator';
ALTER TYPE public.user_role_v2 ADD VALUE IF NOT EXISTS 'finance';
ALTER TYPE public.user_role_v2 ADD VALUE IF NOT EXISTS 'trust';

COMMIT;