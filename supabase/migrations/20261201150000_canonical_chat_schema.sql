-- Canonical trip-chat schema for the Edge chat API.
-- Legacy conversations/messages are preserved under legacy_* names because
-- their profile/trip foreign keys belong to the retired schema.

DO $chat_cutover$
BEGIN
  IF to_regclass('public.conversations') IS NOT NULL
     AND (
       NOT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'conversations' AND column_name = 'conversation_id'
       )
       OR EXISTS (
         SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.conversations'::regclass
           AND contype = 'f'
           AND confrelid = to_regclass('public.profiles')
       )
     ) THEN
    IF to_regclass('public.legacy_conversations') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_conversations already exists; manual review required before chat cutover';
    END IF;
    ALTER TABLE public.conversations RENAME TO legacy_conversations;
  END IF;

  IF to_regclass('public.messages') IS NOT NULL
     AND (
       NOT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'messages' AND column_name = 'message_id'
       )
       OR NOT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'messages' AND column_name = 'conversation_id'
       )
       OR NOT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'messages' AND column_name = 'user_id'
       )
       OR EXISTS (
         SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.messages'::regclass
           AND contype = 'f'
           AND confrelid IN (
             to_regclass('public.profiles'),
             to_regclass('public.legacy_conversations')
           )
       )
     ) THEN
    IF to_regclass('public.legacy_messages') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_messages already exists; manual review required before chat cutover';
    END IF;
    ALTER TABLE public.messages RENAME TO legacy_messages;
  END IF;

  IF to_regclass('public.conversation_members') IS NOT NULL
     AND (
       NOT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'conversation_members' AND column_name = 'conversation_id'
       )
       OR NOT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'conversation_members' AND column_name = 'user_id'
       )
       OR EXISTS (
         SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.conversation_members'::regclass
           AND contype = 'f'
           AND confrelid IN (
             to_regclass('public.profiles'),
             to_regclass('public.legacy_conversations')
           )
       )
     ) THEN
    IF to_regclass('public.legacy_conversation_members') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_conversation_members already exists; manual review required before membership cutover';
    END IF;
    ALTER TABLE public.conversation_members RENAME TO legacy_conversation_members;
  END IF;
END
$chat_cutover$;

CREATE TABLE IF NOT EXISTS public.conversations (
  conversation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.conversation_members (
  conversation_id UUID NOT NULL REFERENCES public.conversations(conversation_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
  last_read_at TIMESTAMPTZ,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.messages (
  message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(conversation_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  type TEXT NOT NULL DEFAULT 'text' CHECK (type IN ('text', 'location', 'system')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS content TEXT,
  ADD COLUMN IF NOT EXISTS conversation_id UUID,
  ADD COLUMN IF NOT EXISTS user_id UUID,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.conversation_members
  ADD COLUMN IF NOT EXISTS conversation_id UUID,
  ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.conversation_members
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'member',
  ADD COLUMN IF NOT EXISTS last_read_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS joined_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $chat_constraints$
DECLARE
  constraint_record RECORD;
BEGIN
  -- Replace any stale foreign keys that still point at the legacy profile or
  -- conversation tables, preserving the PostgREST relationship names used by
  -- the Edge chat API.
  FOR constraint_record IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.conversations'::regclass
      AND conname = 'conversations_created_by_fkey'
      AND confrelid <> 'public.users'::regclass
  LOOP
    EXECUTE format('ALTER TABLE public.conversations DROP CONSTRAINT %I', constraint_record.conname);
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.conversations'::regclass
      AND conname = 'conversations_created_by_fkey'
      AND confrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.conversations
      ADD CONSTRAINT conversations_created_by_fkey
      FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;

  FOR constraint_record IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.messages'::regclass
      AND conname = 'messages_user_id_fkey'
      AND confrelid <> 'public.users'::regclass
  LOOP
    EXECUTE format('ALTER TABLE public.messages DROP CONSTRAINT %I', constraint_record.conname);
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.messages'::regclass
      AND conname = 'messages_user_id_fkey'
      AND confrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;

  FOR constraint_record IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.messages'::regclass
      AND conname = 'messages_conversation_id_fkey'
      AND confrelid <> 'public.conversations'::regclass
  LOOP
    EXECUTE format('ALTER TABLE public.messages DROP CONSTRAINT %I', constraint_record.conname);
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.messages'::regclass
      AND conname = 'messages_conversation_id_fkey'
      AND confrelid = 'public.conversations'::regclass
  ) THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_conversation_id_fkey
      FOREIGN KEY (conversation_id) REFERENCES public.conversations(conversation_id) ON DELETE CASCADE;
  END IF;

  FOR constraint_record IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.conversation_members'::regclass
      AND conname = 'conversation_members_user_id_fkey'
      AND confrelid <> 'public.users'::regclass
  LOOP
    EXECUTE format('ALTER TABLE public.conversation_members DROP CONSTRAINT %I', constraint_record.conname);
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.conversation_members'::regclass
      AND conname = 'conversation_members_user_id_fkey'
      AND confrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.conversation_members
      ADD CONSTRAINT conversation_members_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;

  FOR constraint_record IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.conversation_members'::regclass
      AND conname = 'conversation_members_conversation_id_fkey'
      AND confrelid <> 'public.conversations'::regclass
  LOOP
    EXECUTE format('ALTER TABLE public.conversation_members DROP CONSTRAINT %I', constraint_record.conname);
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.conversation_members'::regclass
      AND conname = 'conversation_members_conversation_id_fkey'
      AND confrelid = 'public.conversations'::regclass
  ) THEN
    ALTER TABLE public.conversation_members
      ADD CONSTRAINT conversation_members_conversation_id_fkey
      FOREIGN KEY (conversation_id) REFERENCES public.conversations(conversation_id) ON DELETE CASCADE;
  END IF;
END
$chat_constraints$;

CREATE UNIQUE INDEX IF NOT EXISTS conversations_trip_title_unique
  ON public.conversations (title)
  WHERE title LIKE 'trip:%';
CREATE UNIQUE INDEX IF NOT EXISTS conversation_members_conversation_user_unique
  ON public.conversation_members (conversation_id, user_id);
CREATE INDEX IF NOT EXISTS messages_conversation_created_at_idx
  ON public.messages (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS conversation_members_user_id_idx
  ON public.conversation_members (user_id, conversation_id);

-- The Edge chat API uses the service-role client after checking trip participation.
-- No direct client table access is required or granted.
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS conversations_service_role_only ON public.conversations;
CREATE POLICY conversations_service_role_only
  ON public.conversations FOR ALL TO service_role
  USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS conversation_members_service_role_only ON public.conversation_members;
CREATE POLICY conversation_members_service_role_only
  ON public.conversation_members FOR ALL TO service_role
  USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS messages_service_role_only ON public.messages;
CREATE POLICY messages_service_role_only
  ON public.messages FOR ALL TO service_role
  USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE public.conversations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.conversation_members FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.messages FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.conversations TO service_role;
GRANT ALL ON TABLE public.conversation_members TO service_role;
GRANT ALL ON TABLE public.messages TO service_role;

DO $chat_permissions$
DECLARE
  target_table TEXT;
  target_column RECORD;
  existing_policy RECORD;
BEGIN
  FOREACH target_table IN ARRAY ARRAY['conversations', 'conversation_members', 'messages']
  LOOP
    FOR target_column IN
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = target_table
    LOOP
      EXECUTE format('REVOKE SELECT (%I) ON TABLE public.%I FROM PUBLIC, anon, authenticated', target_column.column_name, target_table);
      EXECUTE format('REVOKE INSERT (%I) ON TABLE public.%I FROM PUBLIC, anon, authenticated', target_column.column_name, target_table);
      EXECUTE format('REVOKE UPDATE (%I) ON TABLE public.%I FROM PUBLIC, anon, authenticated', target_column.column_name, target_table);
      EXECUTE format('REVOKE REFERENCES (%I) ON TABLE public.%I FROM PUBLIC, anon, authenticated', target_column.column_name, target_table);
    END LOOP;
  END LOOP;

  FOREACH target_table IN ARRAY ARRAY['legacy_conversations', 'legacy_messages', 'legacy_conversation_members']
  LOOP
    IF to_regclass(format('public.%I', target_table)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target_table);
      FOR existing_policy IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public' AND tablename = target_table
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', existing_policy.policyname, target_table);
      END LOOP;
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', target_table);
      EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', target_table);
    END IF;
  END LOOP;
END
$chat_permissions$;

COMMENT ON TABLE public.conversations IS
  'Canonical trip conversation records. Direct access is service-role-only.';
COMMENT ON TABLE public.conversation_members IS
  'Canonical conversation membership and per-user read cursor. Direct access is service-role-only.';
COMMENT ON TABLE public.messages IS
  'Canonical trip chat messages. Direct access is service-role-only; use the authenticated chat Edge API.';
