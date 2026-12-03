-- Preserve the baseline transaction table before the canonical operating
-- model creates public.transactions(transaction_id). Renaming wallets first
-- keeps legacy transaction foreign keys attached to legacy_wallets.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'transactions'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'transactions' AND column_name = 'transaction_id'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'legacy_transactions'
    ) THEN
      RAISE EXCEPTION 'public.legacy_transactions already exists; manual review required before transaction cutover';
    END IF;

    ALTER TABLE public.transactions RENAME TO legacy_transactions;
    COMMENT ON TABLE public.legacy_transactions IS
      'Legacy transaction ledger preserved during canonical Wasel transaction contract cutover.';
  END IF;
END;
$$;
