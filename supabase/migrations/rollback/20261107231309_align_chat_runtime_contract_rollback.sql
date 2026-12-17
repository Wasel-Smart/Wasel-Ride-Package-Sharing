-- Roll back chat access behavior without deleting additive chat data or columns.
BEGIN;

DROP POLICY IF EXISTS conversations_select_member ON public.conversations;
DROP POLICY IF EXISTS messages_select_conversation_member ON public.messages;
DROP POLICY IF EXISTS conversation_members_select_own ON public.conversation_members;

DROP TRIGGER IF EXISTS trg_sync_chat_message_identity ON public.messages;
DROP FUNCTION IF EXISTS public.sync_chat_message_identity();

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_type_valid;

DROP INDEX IF EXISTS public.conversations_trip_title_unique;

-- Keep conversation_id/message_id/user_id and conversation_members in place:
-- they may contain live chat data and must not be dropped by an automated rollback.
COMMIT;
