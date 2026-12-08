REVOKE ALL PRIVILEGES ON TABLE
  public.bookings,
  public.driver_locations,
  public.favorites,
  public.fcm_tokens,
  public.messages,
  public.notifications,
  public.payments,
  public.profile_change_history,
  public.profiles,
  public.promo_code_usage,
  public.reported_content,
  public.safety_incidents
FROM PUBLIC, anon;
