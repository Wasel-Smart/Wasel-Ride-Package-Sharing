-- Extend the deployed conversation schema for the canonical Edge chat API.
-- The migration is additive and leaves existing messages and memberships intact.
BEGIN;

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS conversation_id uuid GENERATED ALWAYS AS (id) STORED;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

-- conversation_members normalises the many-to-many participant relationship.
CREATE TABLE IF NOT EXISTS public.conversation_members (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid        NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id         uuid        NOT NULL REFERENCES public.profiles(id)      ON DELETE CASCADE,
  role            text        NOT NULL DEFAULT 'member',
  joined_at       timestamptz NOT NULL DEFAULT now(),
  last_read_at    timestamptz,
  CONSTRAINT conversation_members_unique UNIQUE (conversation_id, user_id),
  CONSTRAINT conversation_members_role_valid CHECK (role IN ('member', 'admin'))
);
CREATE INDEX IF NOT EXISTS idx_conversation_members_user
  ON public.conversation_members (user_id);
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY conversation_members_own ON public.conversation_members
  FOR ALL TO authenticated USING (user_id = (SELECT auth.uid()));
ALTER TABLE public.conversation_members
  ADD COLUMN IF NOT EXISTS last_read_at timestamptz;

DO $$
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
END;
$$;

-- Trip conversations use a stable title. A partial unique index prevents two
-- concurrent first messages from creating separate conversations for one trip.
CREATE UNIQUE INDEX IF NOT EXISTS conversations_trip_title_unique
  ON public.conversations (title)
  WHERE title LIKE 'trip:%';

COMMIT;
