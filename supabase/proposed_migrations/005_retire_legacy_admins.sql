-- ============================================================================
-- PROPOSED — NOT APPLIED (RUN LAST)
-- Secure retirement of legacy username admins + verify_admin_login
--
-- ONLY after:
--   1) Backup exists and was verified
--   2) Super Admin Auth user provisioned (app_metadata.role = super_admin)
--   3) Hardened admin-stats / admin-list deployed and verified
--   4) Unified /auth login verified for admin + organizer
--   5) Legacy /admin/login redirect verified
--   6) Explicit approval of THIS file
-- ============================================================================

-- Freeze legacy RPC so username/password admin path cannot be reused
create or replace function public.verify_admin_login(p_username text, p_password text)
returns table (id uuid, username text)
language plpgsql
security definer
set search_path = public
as $$
begin
  raise exception 'verify_admin_login is retired. Use Supabase Auth with app_metadata.role.';
end;
$$;

revoke all on function public.verify_admin_login(text, text) from public, anon, authenticated;

-- Optional: keep table for forensic reference but block all non-service access
-- (RLS already enabled with no policies in creovator_backend_setup.sql)

-- Soft-disable seed credentials if row still exists (does not delete history)
update public.admins
set password_hash = crypt(gen_random_uuid()::text, gen_salt('bf'))
where username = 'admin';

-- Optional hard drop — uncomment ONLY with separate explicit approval after freeze period:
-- drop function if exists public.verify_admin_login(text, text);
-- drop table if exists public.admins;
