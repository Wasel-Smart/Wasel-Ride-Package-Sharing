DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT n.nspname, c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'v'
      AND pg_get_userbyid(c.relowner) = current_user
  LOOP
    EXECUTE format(
      'REVOKE INSERT, UPDATE, DELETE ON TABLE %I.%I FROM PUBLIC, anon, authenticated',
      r.nspname, r.relname
    );
  END LOOP;
END
$$;
