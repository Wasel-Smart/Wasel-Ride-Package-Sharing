-- Forward-only compatibility migration.
-- Do not drop relation columns or indexes automatically: the legacy notifications
-- table may have pre-existing data and this migration is idempotent across schema
-- variants. Roll back the application handler first. Review the live constraints
-- and indexes before manually removing any object.
BEGIN;
DO $$
BEGIN
  IF to_regclass('public.notifications') IS NULL THEN
    RAISE NOTICE 'public.notifications does not exist; nothing to roll back';
  ELSE
    RAISE NOTICE 'Notifications runtime contract is forward-only; retained columns and data intentionally preserved';
  END IF;
END
$$;
COMMIT;
