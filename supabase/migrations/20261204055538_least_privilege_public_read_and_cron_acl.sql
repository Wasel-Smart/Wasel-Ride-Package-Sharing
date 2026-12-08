-- Keep intended public reads, but do not grant anonymous write capabilities.
REVOKE ALL PRIVILEGES ON TABLE
  public.countries,
  public.currencies,
  public.exchange_rates,
  public.ratings,
  public.reviews,
  public.trips
FROM PUBLIC, anon;

GRANT SELECT ON TABLE
  public.countries,
  public.currencies,
  public.exchange_rates,
  public.ratings,
  public.reviews,
  public.trips
TO anon, authenticated;

-- pg_cron administration tables are not application API resources.
REVOKE ALL PRIVILEGES ON TABLE cron.job, cron.job_run_details
FROM PUBLIC, anon, authenticated;
