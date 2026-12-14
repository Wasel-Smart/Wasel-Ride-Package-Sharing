-- Direct conversation reads are limited to participants. Conversation
-- creation and mutation remain service-role-only through authenticated
-- Edge Functions, which validate booking/trip ownership before writes.
-- The baseline contains two historical table shapes; create only the policy
-- compatible with the columns present in the deployed schema.

DO $$
BEGIN
  IF to_regclass('public.conversations') IS NULL THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'conversations' AND column_name = 'user1_id'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'conversations' AND column_name = 'user2_id'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'conversations'
        AND policyname = 'conversations_select_participant_pair'
    ) THEN
      CREATE POLICY conversations_select_participant_pair
        ON public.conversations
        FOR SELECT TO authenticated
        USING (auth.uid() = user1_id OR auth.uid() = user2_id);
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'conversations' AND column_name = 'participant_ids'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'conversations'
        AND policyname = 'conversations_select_participant_array'
    ) THEN
      CREATE POLICY conversations_select_participant_array
        ON public.conversations
        FOR SELECT TO authenticated
        USING (auth.uid() = ANY(participant_ids));
    END IF;
  END IF;
END
$$;
