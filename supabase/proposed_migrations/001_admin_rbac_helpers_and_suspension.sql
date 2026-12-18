-- ============================================================================
-- PROPOSED — NOT APPLIED
-- RBAC helpers + organizer suspension columns
-- Prerequisites: verified DB backup + explicit approval
-- ============================================================================

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') in ('super_admin', 'admin')
    and coalesce((auth.jwt() -> 'app_metadata' ->> 'is_demo')::boolean, false) = false,
    false
  );
$$;

comment on function public.is_super_admin() is
  'JWT app_metadata.role is super_admin|admin and account is not demo.';

create or replace function public.is_account_active()
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'account_status', 'active') <> 'suspended';
$$;

-- Non-destructive suspension / demo flags on profiles
alter table public.profiles
  add column if not exists account_status text not null default 'active';

alter table public.profiles
  add column if not exists is_demo boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_account_status_check'
  ) then
    alter table public.profiles
      add constraint profiles_account_status_check
      check (account_status in ('active', 'suspended'));
  end if;
end $$;

-- Prevent clients from elevating/suspending themselves via profiles UPDATE
create or replace function public.protect_profile_privilege_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.account_status is distinct from old.account_status
       and auth.role() <> 'service_role' then
      raise exception 'account_status can only be changed by service role';
    end if;
    if new.is_demo is distinct from old.is_demo
       and auth.role() <> 'service_role' then
      raise exception 'is_demo can only be changed by service role';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_privilege_columns on public.profiles;
create trigger trg_protect_profile_privilege_columns
  before update on public.profiles
  for each row
  execute function public.protect_profile_privilege_columns();
