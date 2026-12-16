-- ============================================================================
-- PROPOSED — NOT APPLIED
-- Subscriptions + verified payments (no URL-query success)
-- Prerequisites: 002 applied, backup + approval
-- ============================================================================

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
  on public.subscriptions
  for select
  using (auth.uid() = user_id);

-- Writes: service role only (webhook / admin EF).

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
  on public.payments
  for select
  using (auth.uid() = user_id);

-- Paid plan activation must only occur after provider verification writes
-- status='succeeded' and verified_at IS NOT NULL (enforced in webhook EF, not URL params).

-- Helper: current non-demo entitlement snapshot for a user (for future organizers)
create or replace function public.get_user_plan_entitlements(p_user_id uuid)
returns table (
  plan_code text,
  entitlements jsonb,
  limits jsonb,
  subscription_status text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    sp.code,
    sp.entitlements,
    sp.limits,
    s.status
  from public.subscriptions s
  join public.subscription_plans sp on sp.id = s.plan_id
  where s.user_id = p_user_id
    and s.is_demo = false
    and s.status = 'active'
    and (s.current_period_end is null or s.current_period_end > now())
  order by sp.sort_order desc
  limit 1;
$$;

revoke all on function public.get_user_plan_entitlements(uuid) from public;
grant execute on function public.get_user_plan_entitlements(uuid) to authenticated, service_role;
