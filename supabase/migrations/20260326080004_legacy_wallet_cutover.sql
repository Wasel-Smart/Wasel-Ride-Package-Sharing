-- Preserve the baseline wallet table before the canonical operating model
-- creates public.wallets(wallet_id).

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'wallets'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'wallets' AND column_name = 'wallet_id'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'legacy_wallets'
    ) THEN
      RAISE EXCEPTION 'public.legacy_wallets already exists; manual review required before wallet cutover';
    END IF;

    ALTER TABLE public.wallets RENAME TO legacy_wallets;
    COMMENT ON TABLE public.legacy_wallets IS
      'Legacy wallet table preserved during canonical Wasel wallet contract cutover.';
  END IF;
END;
$$;
