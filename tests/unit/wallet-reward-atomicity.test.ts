import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../..');
const MIGRATION = readFileSync(
  resolve(ROOT, 'supabase/migrations/20261216130000_wallet_reward_atomic_claims.sql'),
  'utf8',
);
const HANDLER = readFileSync(
  resolve(ROOT, 'supabase/functions/make-server-0b1f4071/_handlers/wallet.ts'),
  'utf8',
);

describe('wallet reward claim safety contract', () => {
  it('creates a unique claim key to prevent duplicate rewards', () => {
    expect(MIGRATION).toMatch(/ADD CONSTRAINT wallet_reward_claims_reward_user_key UNIQUE \\(reward_id, user_id\\)/);
    expect(MIGRATION).toMatch(/ON CONFLICT \(reward_id, user_id\) DO NOTHING/);
  });

  it('performs the claim and wallet credit inside one security-definer RPC', () => {
    expect(MIGRATION).toMatch(/FUNCTION public\.app_claim_wallet_reward/);
    expect(MIGRATION).toMatch(/SECURITY DEFINER/);
    expect(MIGRATION).toMatch(/public\.wallet_post_transaction\(/);
    expect(MIGRATION).toMatch(/GRANT EXECUTE ON FUNCTION public\.app_claim_wallet_reward\(uuid, text\) TO service_role/);
    expect(MIGRATION).toMatch(/REVOKE ALL ON FUNCTION public\.app_claim_wallet_reward\(uuid, text\) FROM PUBLIC, anon, authenticated/);
  });

  it('routes reward claims through the atomic RPC rather than inserting claims in the edge handler', () => {
    expect(HANDLER).toMatch(/rpc\(\s*'app_claim_wallet_reward'/);
    expect(HANDLER).not.toMatch(/from\(\s*'wallet_reward_claims'\s*\)\s*\.insert/);
  });
});
