-- ============================================================================
-- PROPOSED — NOT APPLIED
-- Plan catalog + feature entitlements (separate from auth roles)
-- Prerequisites: verified DB backup + explicit approval
-- ============================================================================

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

comment on column public.subscription_plans.entitlements is
  'Boolean/feature flags e.g. {"qr_checkin":true,"ai_content":true,"email_automation":true}';
comment on column public.subscription_plans.limits is
  'Numeric caps e.g. {"events_per_month":5,"participants":100}. null = unlimited.';

alter table public.subscription_plans enable row level security;

drop policy if exists "Anyone can read active plans" on public.subscription_plans;
create policy "Anyone can read active plans"
  on public.subscription_plans
  for select
  using (is_active = true);

-- No insert/update/delete policies for authenticated — service role / admin EF only.

insert into public.subscription_plans as sp
  (code, name, price_monthly, currency, features, limits, entitlements, sort_order)
values
  (
    'free',
    'Free',
    0,
    'PKR',
    '["Basic templates","Core event tools"]'::jsonb,
    '{"events_per_month": 1, "participants": 50, "emails_per_month": 20}'::jsonb,
    '{"qr_checkin": false, "ai_content": false, "email_automation": false, "custom_templates": false, "analytics": false}'::jsonb,
    1
  ),
  (
    'pro',
    'Pro',
    8120,
    'PKR',
    '["QR check-in","Custom templates","Limited email automation","Analytics"]'::jsonb,
    '{"events_per_month": null, "participants": 1000, "emails_per_month": 500}'::jsonb,
    '{"qr_checkin": true, "ai_content": false, "email_automation": true, "custom_templates": true, "analytics": true}'::jsonb,
    2
  ),
  (
    'enterprise',
    'Enterprise',
    27720,
    'PKR',
    '["AI content","Bulk tools","Full email automation","Analytics","QR check-in"]'::jsonb,
    '{"events_per_month": null, "participants": 5000, "emails_per_month": null}'::jsonb,
    '{"qr_checkin": true, "ai_content": true, "email_automation": true, "custom_templates": true, "analytics": true}'::jsonb,
    3
  )
on conflict (code) do update
set
  name = excluded.name,
  price_monthly = excluded.price_monthly,
  features = excluded.features,
  limits = excluded.limits,
  entitlements = excluded.entitlements,
  sort_order = excluded.sort_order,
  updated_at = now();
