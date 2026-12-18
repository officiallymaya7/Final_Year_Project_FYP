-- ============================================================================
-- CREOVATOR — PRODUCTION SQL (APPROVAL REQUIRED — NOT AUTO-EXECUTED)
-- Finalized against LIVE schema report (Supabase SQL Editor).
--
-- Live facts used:
--   • profiles.id uuid PK → auth.users(id); columns: full_name, email, created_at,
--     avatar_url, bio, phone, location, updated_at (NO account_status/is_demo yet)
--   • events.user_id is TEXT (not uuid); compare with auth.uid()::text
--   • events.created_at timestamptz; name/start_date/end_date/venue/type/description/day_venues
--   • 18 public tables, all RLS-enabled; legacy public.admins present
--   • Billing tables do NOT exist yet
--
-- Additive + transactional + re-runnable. No DROP TABLE / TRUNCATE / data DELETE.
-- Does NOT retire legacy admins.
-- Does NOT replace existing events/profiles RLS policies (preserves organizer access).
--
-- FLAGGED (do not auto-replace here — fix in later module work):
--   • certificates: policy "Allow all access to certificates" (qual/with_check true)
--   • design_templates: "Allow all access to design_templates" (true)
--   • design_outputs: "Allow all access to design_outputs" (true) plus owner policy
--   • attendance: "Allow authenticated insert on attendance" with_check true
-- ============================================================================

BEGIN;

create extension if not exists pgcrypto;

-- ========== 0. Profile privilege columns FIRST ==========
alter table public.profiles
  add column if not exists account_status text not null default 'active';

alter table public.profiles
  add column if not exists is_demo boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_account_status_check'
  ) then
    alter table public.profiles
      add constraint profiles_account_status_check
      check (account_status in ('active', 'suspended'));
  end if;
end $$;

-- ========== 1. RBAC helpers (after columns exist) ==========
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

create or replace function public.is_account_active()
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select
    auth.uid() is not null
    and coalesce(auth.jwt() -> 'app_metadata' ->> 'account_status', 'active') <> 'suspended'
    and not exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.account_status = 'suspended'
    );
$$;

-- Protect account_status / is_demo on INSERT and UPDATE (non–service_role)
create or replace function public.protect_profile_privilege_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.account_status := 'active';
    new.is_demo := false;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.account_status is distinct from old.account_status then
      raise exception 'account_status can only be changed by service role';
    end if;
    if new.is_demo is distinct from old.is_demo then
      raise exception 'is_demo can only be changed by service role';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_privilege_columns on public.profiles;
create trigger trg_protect_profile_privilege_columns
  before insert or update on public.profiles
  for each row
  execute function public.protect_profile_privilege_columns();

-- ========== 2. Plans (Free / Pro / Enterprise only) ==========
-- Compatible with signup → pricing → Free/Pro/Enterprise selection flow.
create table if not exists public.subscription_plans (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  name            text not null,
  price_monthly   numeric(12, 2) not null default 0 check (price_monthly >= 0),
  currency        text not null default 'PKR',
  features        jsonb not null default '[]'::jsonb,
  limits          jsonb not null default '{}'::jsonb,
  entitlements    jsonb not null default '{}'::jsonb,
  is_active       boolean not null default true,
  sort_order      int not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint subscription_plans_code_check
    check (code in ('free', 'pro', 'enterprise'))
);

alter table public.subscription_plans drop constraint if exists subscription_plans_code_check;
alter table public.subscription_plans
  add constraint subscription_plans_code_check
  check (code in ('free', 'pro', 'enterprise'));

alter table public.subscription_plans enable row level security;

drop policy if exists "Anyone can read active plans" on public.subscription_plans;
create policy "Anyone can read active plans"
  on public.subscription_plans for select
  using (is_active = true or public.is_super_admin());

revoke insert, update, delete on public.subscription_plans from anon, authenticated;

-- Seed once only — never overwrite customized plan rows
insert into public.subscription_plans
  (code, name, price_monthly, currency, features, limits, entitlements, sort_order)
values
  (
    'free', 'Free', 0, 'PKR',
    '["Basic templates","Core event tools"]'::jsonb,
    '{"events_per_month": 1, "participants": 50, "emails_per_month": 20}'::jsonb,
    '{"qr_checkin": false, "ai_content": false, "email_automation": false, "custom_templates": false, "analytics": false}'::jsonb,
    0
  ),
  (
    'pro', 'Pro', 8120, 'PKR',
    '["QR check-in","Custom templates","Limited email automation","Analytics"]'::jsonb,
    '{"events_per_month": null, "participants": 1000, "emails_per_month": 500}'::jsonb,
    '{"qr_checkin": true, "ai_content": false, "email_automation": true, "custom_templates": true, "analytics": true}'::jsonb,
    1
  ),
  (
    'enterprise', 'Enterprise', 27720, 'PKR',
    '["AI content","Bulk tools","Full email automation","Analytics","QR check-in"]'::jsonb,
    '{"events_per_month": null, "participants": 5000, "emails_per_month": null}'::jsonb,
    '{"qr_checkin": true, "ai_content": true, "email_automation": true, "custom_templates": true, "analytics": true}'::jsonb,
    2
  )
on conflict (code) do nothing;

-- ========== 3. Subscriptions + payments ==========
create table if not exists public.subscriptions (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references auth.users(id) on delete cascade,
  plan_id                uuid not null references public.subscription_plans(id),
  status                 text not null,
  current_period_start   timestamptz,
  current_period_end     timestamptz,
  cancel_at_period_end   boolean not null default false,
  cancelled_at           timestamptz,
  is_demo                boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint subscriptions_status_check
    check (status in ('active', 'expired', 'cancelled', 'past_due', 'trialing'))
);

create index if not exists subscriptions_user_id_idx on public.subscriptions(user_id);
create index if not exists subscriptions_status_idx on public.subscriptions(status);
create index if not exists subscriptions_period_end_idx on public.subscriptions(current_period_end);

alter table public.subscriptions enable row level security;

drop policy if exists "Users read own subscriptions" on public.subscriptions;
create policy "Users read own subscriptions"
  on public.subscriptions for select
  using (auth.uid() = user_id or public.is_super_admin());

revoke insert, update, delete on public.subscriptions from anon, authenticated;

create table if not exists public.payments (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid references auth.users(id) on delete set null,
  subscription_id      uuid references public.subscriptions(id) on delete set null,
  plan_id              uuid references public.subscription_plans(id) on delete set null,
  amount               numeric(12, 2) not null check (amount >= 0),
  currency             text not null default 'PKR',
  status               text not null,
  provider             text not null default 'payfast',
  provider_reference   text,
  basket_id            text,
  raw_payload          jsonb,
  is_demo              boolean not null default false,
  verified_at          timestamptz,
  created_at           timestamptz not null default now(),
  constraint payments_status_check
    check (status in ('pending', 'succeeded', 'failed', 'refunded'))
);

create unique index if not exists payments_provider_reference_uidx
  on public.payments(provider, provider_reference)
  where provider_reference is not null;

create index if not exists payments_status_idx on public.payments(status);
create index if not exists payments_created_at_idx on public.payments(created_at desc);
create index if not exists payments_user_id_idx on public.payments(user_id);

alter table public.payments enable row level security;

drop policy if exists "Users read own payments" on public.payments;
create policy "Users read own payments"
  on public.payments for select
  using (auth.uid() = user_id or public.is_super_admin());

-- Clients must not read raw_payload. Prefer payments_safe; table SELECT is
-- column-granted without raw_payload (service_role retains full access).
revoke all on public.payments from anon, authenticated;
grant select (
  id, user_id, subscription_id, plan_id, amount, currency, status,
  provider, provider_reference, basket_id, is_demo, verified_at, created_at
) on public.payments to authenticated;

create or replace view public.payments_safe
with (security_invoker = true)
as
select
  id, user_id, subscription_id, plan_id, amount, currency, status,
  provider, provider_reference, basket_id, is_demo, verified_at, created_at
from public.payments;

grant select on public.payments_safe to authenticated;

-- Entitlements: self / super_admin / service_role only
create or replace function public.get_user_plan_entitlements(p_user_id uuid default auth.uid())
returns table (
  plan_code text,
  entitlements jsonb,
  limits jsonb,
  subscription_status text,
  is_demo boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  target uuid := coalesce(p_user_id, auth.uid());
begin
  if target is null then
    raise exception 'Not authenticated';
  end if;

  if coalesce(auth.role(), '') <> 'service_role'
     and not public.is_super_admin()
     and target is distinct from auth.uid() then
    raise exception 'Forbidden: cannot read another user plan entitlements';
  end if;

  return query
  select
    sp.code,
    sp.entitlements,
    sp.limits,
    s.status,
    s.is_demo
  from public.subscriptions s
  join public.subscription_plans sp on sp.id = s.plan_id
  where s.user_id = target
    and s.status = 'active'
    and (s.current_period_end is null or s.current_period_end > now())
  order by sp.sort_order desc, s.created_at desc
  limit 1;
end;
$$;

revoke all on function public.get_user_plan_entitlements(uuid) from public;
grant execute on function public.get_user_plan_entitlements(uuid) to authenticated, service_role;

-- ========== 4. Audit logs ==========
create table if not exists public.admin_audit_logs (
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid references auth.users(id) on delete set null,
  action       text not null,
  target_type  text,
  target_id    text,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_at_idx
  on public.admin_audit_logs(created_at desc);
create index if not exists admin_audit_logs_actor_id_idx
  on public.admin_audit_logs(actor_id);

alter table public.admin_audit_logs enable row level security;

drop policy if exists "Super admins read audit logs" on public.admin_audit_logs;
create policy "Super admins read audit logs"
  on public.admin_audit_logs for select
  using (public.is_super_admin());

revoke insert, update, delete on public.admin_audit_logs from anon, authenticated;

-- ========== 5. Monthly event quota (keyed by auth user uuid; events.user_id is text) ==========
create table if not exists public.event_quota_usage (
  user_id         uuid not null references auth.users(id) on delete cascade,
  year_month      text not null,
  events_created  int not null default 0 check (events_created >= 0),
  updated_at      timestamptz not null default now(),
  primary key (user_id, year_month)
);

alter table public.event_quota_usage enable row level security;

drop policy if exists "Users read own event quota" on public.event_quota_usage;
create policy "Users read own event quota"
  on public.event_quota_usage for select
  using (auth.uid() = user_id or public.is_super_admin());

revoke insert, update, delete on public.event_quota_usage from anon, authenticated;

-- ========== 6. Shared suspension guard ==========
create or replace function public.assert_organizer_not_suspended()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if coalesce(auth.role(), '') = 'service_role' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if uid is null then
    raise exception 'Authentication required';
  end if;

  if exists (
    select 1 from public.profiles p
    where p.id = uid and p.account_status = 'suspended'
  ) or coalesce(auth.jwt() -> 'app_metadata' ->> 'account_status', 'active') = 'suspended' then
    raise exception 'Account suspended';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- ========== 7. Events guards (TEXT user_id aware) ==========
create or replace function public.enforce_organizer_event_guards()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  uid_text text;
  lim jsonb;
  max_events int;
  ym text := to_char(timezone('utc', now()), 'YYYY-MM');
  used int;
  lock_key int;
begin
  -- Service role: correct NEW/OLD
  if coalesce(auth.role(), '') = 'service_role' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if uid is null then
    raise exception 'Authentication required';
  end if;

  uid_text := uid::text;

  if exists (
    select 1 from public.profiles p
    where p.id = uid and p.account_status = 'suspended'
  ) or coalesce(auth.jwt() -> 'app_metadata' ->> 'account_status', 'active') = 'suspended' then
    raise exception 'Account suspended';
  end if;

  if tg_op = 'DELETE' then
    -- Do not decrement quota (prevents delete-to-bypass)
    return old;
  end if;

  if tg_op = 'UPDATE' then
    -- Keep owner identity stable (events.user_id is text)
    if new.user_id is distinct from old.user_id then
      raise exception 'Cannot change event owner';
    end if;
    return new;
  end if;

  -- INSERT: require owner match (text)
  if new.user_id is distinct from uid_text then
    raise exception 'event user_id must match authenticated user';
  end if;

  -- Limits only when an active subscription exists (no silent downgrade)
  select sp.limits
    into lim
  from public.subscriptions s
  join public.subscription_plans sp on sp.id = s.plan_id
  where s.user_id = uid
    and s.status = 'active'
    and (s.current_period_end is null or s.current_period_end > now())
  order by sp.sort_order desc, s.created_at desc
  limit 1;

  if lim is null then
    return new;
  end if;

  if lim ? 'events_per_month' and jsonb_typeof(lim -> 'events_per_month') <> 'null' then
    max_events := (lim ->> 'events_per_month')::int;
  else
    max_events := null;
  end if;

  if max_events is null then
    return new;
  end if;

  lock_key := hashtext(uid_text || ':' || ym);
  perform pg_advisory_xact_lock(lock_key);

  insert into public.event_quota_usage (user_id, year_month, events_created, updated_at)
  values (uid, ym, 0, now())
  on conflict (user_id, year_month) do nothing;

  select events_created into used
  from public.event_quota_usage
  where user_id = uid and year_month = ym
  for update;

  if used >= max_events then
    raise exception 'Plan event limit reached for this month (%). Upgrade required.', max_events;
  end if;

  update public.event_quota_usage
  set events_created = events_created + 1,
      updated_at = now()
  where user_id = uid and year_month = ym;

  return new;
end;
$$;

drop trigger if exists trg_enforce_organizer_event_guards on public.events;
create trigger trg_enforce_organizer_event_guards
  before insert or update or delete on public.events
  for each row
  execute function public.enforce_organizer_event_guards();

-- ========== 8. Suspension on organizer write paths (live table list) ==========
-- Includes event_design_kit from live report. Skips tables that are missing.
-- Does not alter the flagged overly-permissive SELECT/ALL policies.
do $$
declare
  t text;
begin
  foreach t in array array[
    'participants',
    'attendance',
    'certificates',
    'event_days',
    'designs',
    'design_drafts',
    'design_templates',
    'design_outputs',
    'event_assets',
    'event_brand_kit',
    'event_design_kit',
    'id_cards',
    'chat_sessions',
    'chat_messages',
    'email_logs'
  ]
  loop
    if exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = t
    ) then
      execute format('drop trigger if exists trg_assert_not_suspended on public.%I', t);
      execute format(
        'create trigger trg_assert_not_suspended
           before insert or update or delete on public.%I
           for each row execute function public.assert_organizer_not_suspended()',
        t
      );
    end if;
  end loop;
end $$;

COMMIT;
