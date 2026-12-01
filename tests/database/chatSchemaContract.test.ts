/** @vitest-environment node */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const migration = fs.readFileSync(
  path.resolve(__dirname, '../../supabase/migrations/20261201150000_canonical_chat_schema.sql'),
  'utf8',
);

describe('canonical trip chat schema', () => {
  it('preserves legacy chat records before creating the canonical contract', () => {
    expect(migration).toContain('ALTER TABLE public.conversations RENAME TO legacy_conversations');
    expect(migration).toContain('ALTER TABLE public.messages RENAME TO legacy_messages');
    expect(migration).toContain('ALTER TABLE public.conversation_members RENAME TO legacy_conversation_members');
  });

  it('creates the tables and columns used by the Edge chat API', () => {
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS public.conversations');
    expect(migration).toContain('conversation_id UUID PRIMARY KEY');
    expect(migration).toContain('created_by UUID NOT NULL REFERENCES public.users(id)');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS public.conversation_members');
    expect(migration).toContain('last_read_at TIMESTAMPTZ');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS public.messages');
    expect(migration).toContain('message_id UUID PRIMARY KEY');
    expect(migration).toContain('messages_user_id_fkey');
    expect(migration).toContain('type TEXT NOT NULL DEFAULT');
    expect(migration).toContain('metadata JSONB NOT NULL DEFAULT');
  });

  it('keeps all chat tables service-role-only', () => {
    expect(migration).toContain('ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY');
    expect(migration).toContain('ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY');
    expect(migration).toContain('ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY');
    expect(migration).toContain('CREATE POLICY conversations_service_role_only');
    expect(migration).toContain('CREATE POLICY conversation_members_service_role_only');
    expect(migration).toContain('CREATE POLICY messages_service_role_only');
    expect(migration).toContain('REVOKE ALL ON TABLE public.messages FROM PUBLIC, anon, authenticated');
    expect(migration).toContain('GRANT ALL ON TABLE public.messages TO service_role');
  });
});
