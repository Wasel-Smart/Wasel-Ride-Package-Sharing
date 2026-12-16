-- Align the legacy chat tables with the canonical Edge chat API.
-- Preserve legacy identifiers and columns for compatibility while adding the
-- canonical conversation/message contract used by the current Edge handler.
BEGIN;

-- Conversations: keep id/user1_id/user2_id for legacy readers, and add the
-- stable identifiers and creator/title fields used by the current API.
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS conversation_id uuid,
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS title text;

UPDATE public.conversations
SET conversation_id = id
WHERE conversation_id IS NULL;

UPDATE public.conversations
SET created_by = COALESCE(created_by, user1_id, user2_id)
WHERE created_by IS NULL;

UPDATE public.conversations
SET title = CASE
  WHEN trip_id IS NOT NULL THEN 'trip:' || trip_id::text
  ELSE 'legacy:' || id::text
END
WHERE title IS NULL;

ALTER TABLE public.conversations
  ALTER COLUMN conversation_id SET DEFAULT gen_random_uuid(),
  ALTER COLUMN conversation_id SET NOT NULL,
  ALTER COLUMN created_by SET NOT NULL,
  ALTER COLUMN title SET NOT NULL,
  ALTER COLUMN user1_id DROP NOT NULL,
  ALTER COLUMN user2_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS conversations_conversation_id_key
  ON public.conversations (conversation_id);

-- Trip conversations use a stable title. The partial unique index prevents
-- concurrent first messages from creating duplicate conversations for a trip.
CREATE UNIQUE INDEX IF NOT EXISTS conversations_trip_title_unique
  ON public.conversations (title)
  WHERE title LIKE 'trip:%';

-- Messages: expose the canonical message_id/user_id names while preserving
-- id/sender_id for older database clients.
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS message_id uuid,
  ADD COLUMN IF NOT EXISTS user_id uuid,
  ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE public.messages
SET message_id = id
WHERE message_id IS NULL;

UPDATE public.messages
SET user_id = sender_id
WHERE user_id IS NULL
  AND sender_id IS NOT NULL;

UPDATE public.messages
SET type = 'text'
WHERE type IS NULL;

UPDATE public.messages
SET metadata = '{}'::jsonb
WHERE metadata IS NULL;

ALTER TABLE public.messages
  ALTER COLUMN message_id SET DEFAULT gen_random_uuid(),
  ALTER COLUMN message_id SET NOT NULL,
  ALTER COLUMN user_id SET NOT NULL,
  ALTER COLUMN type SET DEFAULT 'text',
  ALTER COLUMN type SET NOT NULL,
  ALTER COLUMN metadata SET DEFAULT '{}'::jsonb,
  ALTER COLUMN metadata SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS messages_message_id_key
  ON public.messages (message_id);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created_at
  ON public.messages (conversation_id, created_at DESC);

-- Legacy direct-message schemas used a mandatory single recipient. Group chat
-- has no single recipient, so keep these compatibility columns nullable.
DO $columns$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'messages' AND column_name = 'receiver_id'
  ) THEN
    ALTER TABLE public.messages ALTER COLUMN receiver_id DROP NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'messages' AND column_name = 'recipient_id'
  ) THEN
    ALTER TABLE public.messages ALTER COLUMN recipient_id DROP NOT NULL;
  END IF;
END
$columns$;

-- Keep sender_id populated for legacy consumers when the canonical Edge API
-- writes user_id. Conversely, old writers that still send sender_id populate
-- user_id for the canonical API.
CREATE OR REPLACE FUNCTION public.sync_chat_message_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
  IF NEW.user_id IS NULL AND NEW.sender_id IS NOT NULL THEN
    NEW.user_id := NEW.sender_id;
  END IF;

  IF NEW.sender_id IS NULL AND NEW.user_id IS NOT NULL THEN
    NEW.sender_id := NEW.user_id;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_sync_chat_message_identity ON public.messages;
CREATE TRIGGER trg_sync_chat_message_identity
  BEFORE INSERT OR UPDATE OF user_id, sender_id
  ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_chat_message_identity();

-- Membership table used by the Edge chat API. User foreign keys are attached
-- in a later migration, after public.users is created.
CREATE TABLE IF NOT EXISTS public.conversation_members (
  conversation_id uuid NOT NULL
    REFERENCES public.conversations(conversation_id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'member',
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_read_at timestamptz,
  CONSTRAINT conversation_members_pkey PRIMARY KEY (conversation_id, user_id)
);

-- Preserve access for existing conversation participants.
INSERT INTO public.conversation_members (conversation_id, user_id, role)
SELECT c.conversation_id, c.user1_id, 'member'
FROM public.conversations c
WHERE c.user1_id IS NOT NULL
UNION
SELECT c.conversation_id, c.user2_id, 'member'
FROM public.conversations c
WHERE c.user2_id IS NOT NULL
ON CONFLICT (conversation_id, user_id) DO NOTHING;

ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- Membership is the read boundary for the canonical chat API. Writes remain
-- service-role-only through the Edge Function after trip-participant checks.
DO $policies$
DECLARE
  policy_row record;
BEGIN
  FOR policy_row IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'messages'
      AND 'authenticated' = ANY (roles)
  LOOP
    EXECUTE format('DROP POLICY %I ON public.messages', policy_row.policyname);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'conversation_members'
      AND policyname = 'conversation_members_select_own'
  ) THEN
    CREATE POLICY conversation_members_select_own
      ON public.conversation_members
      FOR SELECT TO authenticated
      USING (user_id = (SELECT auth.uid()));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'conversations'
      AND policyname = 'conversations_select_member'
  ) THEN
    CREATE POLICY conversations_select_member
      ON public.conversations
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.conversation_members cm
          WHERE cm.conversation_id = conversations.conversation_id
            AND cm.user_id = (SELECT auth.uid())
        )
        OR user1_id = (SELECT auth.uid())
        OR user2_id = (SELECT auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'messages'
      AND policyname = 'messages_select_conversation_member'
  ) THEN
    CREATE POLICY messages_select_conversation_member
      ON public.messages
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.conversation_members cm
          WHERE cm.conversation_id = messages.conversation_id
            AND cm.user_id = (SELECT auth.uid())
        )
      );
  END IF;
END
$policies$;

REVOKE ALL ON TABLE public.conversation_members FROM anon, authenticated;
GRANT SELECT ON TABLE public.conversation_members TO authenticated;
GRANT ALL ON TABLE public.conversation_members TO service_role;

GRANT SELECT ON TABLE public.conversations TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.conversations FROM anon, authenticated;
GRANT ALL ON TABLE public.conversations TO service_role;

GRANT SELECT ON TABLE public.messages TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.messages FROM anon, authenticated;
GRANT ALL ON TABLE public.messages TO service_role;

DO $constraint$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.messages'::regclass
      AND conname = 'messages_type_valid'
  ) THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_type_valid
      CHECK (type IN ('text', 'location', 'system'));
  END IF;
END
$constraint$;

NOTIFY pgrst, 'reload schema';
COMMIT;
