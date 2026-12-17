-- Attach the canonical chat user relationships after public.users exists.
-- The preceding chat-contract migration intentionally creates the columns
-- first because the canonical users table is introduced later in the sequence.
BEGIN;

DO $constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.messages'::regclass
      AND conname = 'messages_user_id_fkey'
  ) THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_user_id_fkey
      FOREIGN KEY (user_id)
      REFERENCES public.users(id)
      ON DELETE CASCADE
      NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.messages'::regclass
      AND conname = 'messages_conversation_id_fkey'
  ) THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_conversation_id_fkey
      FOREIGN KEY (conversation_id)
      REFERENCES public.conversations(conversation_id)
      ON DELETE CASCADE
      NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.conversation_members'::regclass
      AND conname = 'conversation_members_user_id_fkey'
  ) THEN
    ALTER TABLE public.conversation_members
      ADD CONSTRAINT conversation_members_user_id_fkey
      FOREIGN KEY (user_id)
      REFERENCES public.users(id)
      ON DELETE CASCADE
      NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.conversations'::regclass
      AND conname = 'conversations_created_by_fkey'
  ) THEN
    ALTER TABLE public.conversations
      ADD CONSTRAINT conversations_created_by_fkey
      FOREIGN KEY (created_by)
      REFERENCES public.users(id)
      ON DELETE RESTRICT
      NOT VALID;
  END IF;
END
$constraints$;

ALTER TABLE public.messages
  VALIDATE CONSTRAINT messages_user_id_fkey,
  VALIDATE CONSTRAINT messages_conversation_id_fkey;

ALTER TABLE public.conversation_members
  VALIDATE CONSTRAINT conversation_members_user_id_fkey;

ALTER TABLE public.conversations
  VALIDATE CONSTRAINT conversations_created_by_fkey;

CREATE INDEX IF NOT EXISTS idx_messages_user_id
  ON public.messages (user_id);

CREATE INDEX IF NOT EXISTS idx_conversation_members_user_id
  ON public.conversation_members (user_id);

CREATE INDEX IF NOT EXISTS idx_conversations_created_by
  ON public.conversations (created_by);

NOTIFY pgrst, 'reload schema';
COMMIT;
