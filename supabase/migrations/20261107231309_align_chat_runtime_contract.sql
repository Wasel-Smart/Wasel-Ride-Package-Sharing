-- Compatibility marker only.
-- The original chat contract patch assumed public.conversation_members existed
-- and altered the legacy messages table in place. Clean installs contain only
-- the older sender_id/recipient_id messages schema. The canonical chat tables
-- and service-role-only permissions are created safely by
-- 20261201150000_canonical_chat_schema.sql.
DO $migration$
BEGIN
  RAISE NOTICE 'Legacy chat patch deferred to the canonical chat schema migration.';
END
$migration$;
