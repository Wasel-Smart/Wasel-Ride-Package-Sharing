-- Forward-only financial settlement hardening.
-- Keep idempotency indexes and payout functions: removing them could permit duplicate
-- driver credits after concurrent retries. Revert caller code separately if required.
BEGIN;
COMMIT;
