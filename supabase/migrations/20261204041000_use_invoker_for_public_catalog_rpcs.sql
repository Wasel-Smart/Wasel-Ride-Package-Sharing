-- These public catalog RPCs read only rows exposed by the corresponding
-- public SELECT RLS policies. SECURITY INVOKER keeps those policies in force
-- instead of bypassing them with the function owner's privileges.

ALTER FUNCTION public.convert_currency(numeric, character, character) SECURITY INVOKER;
ALTER FUNCTION public.get_active_countries() SECURITY INVOKER;
