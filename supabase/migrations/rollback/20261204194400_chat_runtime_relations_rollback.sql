-- Remove only the relationship constraints added by the forward migration.
-- Keep chat columns, memberships, and data intact so rollback is non-destructive.
BEGIN;

ALTER TABLE IF EXISTS public.messages
  DROP CONSTRAINT IF EXISTS messages_user_id_fkey,
  DROP CONSTRAINT IF EXISTS messages_conversation_id_fkey;

ALTER TABLE IF EXISTS public.conversation_members
  DROP CONSTRAINT IF EXISTS conversation_members_user_id_fkey;

ALTER TABLE IF EXISTS public.conversations
  DROP CONSTRAINT IF EXISTS conversations_created_by_fkey;

COMMIT;
