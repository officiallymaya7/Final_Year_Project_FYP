-- PROPOSED — NOT APPLIED
-- Additive Safepay billing, sandbox isolation, Basic display name, legacy access.
-- Requires APPLY_001_TO_004_PRODUCTION.sql (+ FIX_DEMO_SUBSCRIPTION_LIFETIME.sql) already applied.
-- Do not run without explicit owner approval.
--
-- Notes:
--   • events.user_id is TEXT; profiles.id is UUID → compare with e.user_id = p.id::text
--   • get_user_plan_entitlements return type is preserved; extras live in _v2
--   • raw_payload stays service-role only
--   • Plan limit keys (canonical): events_per_month, participants, emails_per_month

BEGIN;

-- ========== 1. Rename Free → Basic (keep code = free) ==========
update public.subscription_plans
set
  name = 'Basic',
  features = coalesce(
    nullif(features, '[]'::jsonb),
    '["Basic templates","Core event tools","1 event/month","50 participants"]'::jsonb
  ),
  updated_at = now()
where code = 'free'
  and (name is distinct from 'Basic');

-- ========== 2. Subscriptions: sandbox + billed price + provider refs ==========
alter table public.subscriptions
  add column if not exists is_sandbox boolean not null default false;

alter table public.subscriptions
  add column if not exists billed_price_monthly numeric(12, 2);

alter table public.subscriptions
  add column if not exists provider text;

alter table public.subscriptions
  add column if not exists provider_subscription_id text;

alter table public.subscriptions
  add column if not exists provider_customer_id text;

create index if not exists subscriptions_is_sandbox_idx
  on public.subscriptions (is_sandbox)
  where is_sandbox = true;

-- Deduplicate active subscriptions before unique index (keep demo, then newest)
with ranked as (
  select
    id,
    row_number() over (
      partition by user_id
      order by is_demo desc, created_at desc nulls last, id desc
    ) as rn
  from public.subscriptions
  where status = 'active'
)
update public.subscriptions s
set
  status = 'cancelled',
  cancelled_at = coalesce(s.cancelled_at, now()),
  updated_at = now()
from ranked r
where s.id = r.id
  and r.rn > 1;

-- One active subscription per user (database-level)
create unique index if not exists subscriptions_one_active_per_user_uidx
  on public.subscriptions (user_id)
  where status = 'active';

-- ========== 3. Payments: sandbox + safepay default ==========
alter table public.payments
  add column if not exists is_sandbox boolean not null default false;

alter table public.payments
  alter column provider set default 'safepay';

create index if not exists payments_is_sandbox_idx
  on public.payments (is_sandbox)
  where is_sandbox = true;

-- Restricted column grants: clients never see raw_payload
revoke all on public.payments from public, anon, authenticated;
grant select (
  id, user_id, subscription_id, plan_id, amount, currency, status,
  provider, provider_reference, basket_id, is_demo, is_sandbox, verified_at, created_at
) on public.payments to authenticated;

-- Recreate view (CREATE OR REPLACE cannot reorder / safely reshape columns)
drop view if exists public.payments_safe;
create view public.payments_safe
with (security_invoker = true)
as
select
  id,
  user_id,
  subscription_id,
  plan_id,
  amount,
  currency,
  status,
  provider,
  provider_reference,
  basket_id,
  is_demo,
  is_sandbox,
  verified_at,
  created_at
from public.payments;

revoke all on public.payments_safe from public, anon;
grant select on public.payments_safe to authenticated;

-- ========== 4. Profiles: legacy + sandbox flags (service-role writable only) ==========
alter table public.profiles
  add column if not exists legacy_billing_access boolean not null default false;

alter table public.profiles
  add column if not exists sandbox_billing_allowed boolean not null default false;

-- Existing organizers with ≥1 event (TEXT user_id)
update public.profiles p
set legacy_billing_access = true
where coalesce(p.legacy_billing_access, false) = false
  and exists (
    select 1 from public.events e where e.user_id = p.id::text
  );

-- Extend privilege-column protection for INSERT + UPDATE (incl. direct API)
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
    new.legacy_billing_access := false;
    new.sandbox_billing_allowed := false;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.account_status is distinct from old.account_status then
      raise exception 'account_status can only be changed by service role';
    end if;
    if new.is_demo is distinct from old.is_demo then
      raise exception 'is_demo can only be changed by service role';
    end if;
    if new.legacy_billing_access is distinct from old.legacy_billing_access then
      raise exception 'legacy_billing_access can only be changed by service role';
    end if;
    if new.sandbox_billing_allowed is distinct from old.sandbox_billing_allowed then
      raise exception 'sandbox_billing_allowed can only be changed by service role';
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

-- ========== 5. Webhook events (retry-safe; processed only after success) ==========
create table if not exists public.safepay_webhook_events (
  id            uuid primary key default gen_random_uuid(),
  event_id      text not null,
  event_type    text,
  tracker       text,
  payload       jsonb,
  status        text not null default 'processing'
                  check (status in ('processing', 'processed', 'failed')),
  attempt_count int not null default 1,
  last_error    text,
  lease_expires_at timestamptz,
  lease_token   uuid,
  processed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint safepay_webhook_events_event_id_key unique (event_id)
);

-- Upgrade older shape if table already existed without status / lease_token
alter table public.safepay_webhook_events
  add column if not exists status text;
alter table public.safepay_webhook_events
  add column if not exists attempt_count int;
alter table public.safepay_webhook_events
  add column if not exists last_error text;
alter table public.safepay_webhook_events
  add column if not exists updated_at timestamptz;
alter table public.safepay_webhook_events
  add column if not exists lease_expires_at timestamptz;
alter table public.safepay_webhook_events
  add column if not exists lease_token uuid;

update public.safepay_webhook_events
set
  status = coalesce(status, case when processed_at is not null then 'processed' else 'failed' end),
  attempt_count = coalesce(attempt_count, 1),
  updated_at = coalesce(updated_at, created_at, now())
where status is null or attempt_count is null or updated_at is null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'safepay_webhook_events_status_check'
  ) then
    alter table public.safepay_webhook_events
      add constraint safepay_webhook_events_status_check
      check (status in ('processing', 'processed', 'failed'));
  end if;
end $$;

alter table public.safepay_webhook_events
  alter column status set default 'processing';
alter table public.safepay_webhook_events
  alter column status set not null;
alter table public.safepay_webhook_events
  alter column attempt_count set default 1;
alter table public.safepay_webhook_events
  alter column attempt_count set not null;

create index if not exists safepay_webhook_events_tracker_idx
  on public.safepay_webhook_events (tracker)
  where tracker is not null;

create index if not exists safepay_webhook_events_status_idx
  on public.safepay_webhook_events (status);

alter table public.safepay_webhook_events enable row level security;
revoke all on public.safepay_webhook_events from public, anon, authenticated;

-- Claim webhook for processing.
-- Active 'processing' rows are NOT reclaimed until lease_expires_at has passed.
-- Failed rows (or expired leases) may be reclaimed; processed rows are final.
-- Returns jsonb: { status, lease_token? } — lease_token required for complete/fail.
create or replace function public.claim_safepay_webhook_event(
  p_event_id text,
  p_event_type text default null,
  p_tracker text default null,
  p_payload jsonb default null,
  p_lease_seconds int default 120
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_lease timestamptz;
  v_lease_secs int := greatest(coalesce(p_lease_seconds, 120), 30);
  v_new_lease timestamptz := now() + make_interval(secs => v_lease_secs);
  v_token uuid := gen_random_uuid();
begin
  if p_event_id is null or length(trim(p_event_id)) = 0 then
    raise exception 'event_id required';
  end if;

  insert into public.safepay_webhook_events (
    event_id, event_type, tracker, payload, status, attempt_count,
    lease_expires_at, lease_token, updated_at
  ) values (
    p_event_id, p_event_type, p_tracker, p_payload, 'processing', 1,
    v_new_lease, v_token, now()
  )
  on conflict (event_id) do nothing;

  if found then
    return jsonb_build_object('status', 'claimed', 'lease_token', v_token);
  end if;

  select status, lease_expires_at
    into v_status, v_lease
  from public.safepay_webhook_events
  where event_id = p_event_id
  for update;

  if v_status = 'processed' then
    return jsonb_build_object('status', 'already_processed');
  end if;

  -- Still processing under a valid lease → another worker owns it
  if v_status = 'processing'
     and v_lease is not null
     and v_lease > now() then
    return jsonb_build_object('status', 'busy');
  end if;

  -- Reclaim only failed rows or processing with expired/missing lease
  update public.safepay_webhook_events
  set
    status = 'processing',
    event_type = coalesce(p_event_type, event_type),
    tracker = coalesce(p_tracker, tracker),
    payload = coalesce(p_payload, payload),
    attempt_count = attempt_count + 1,
    last_error = null,
    processed_at = null,
    lease_expires_at = v_new_lease,
    lease_token = v_token,
    updated_at = now()
  where event_id = p_event_id
    and (
      status = 'failed'
      or (
        status = 'processing'
        and (lease_expires_at is null or lease_expires_at <= now())
      )
    );

  if not found then
    return jsonb_build_object('status', 'busy');
  end if;

  return jsonb_build_object('status', 'reclaimed', 'lease_token', v_token);
end;
$$;

create or replace function public.complete_safepay_webhook_event(
  p_event_id text,
  p_lease_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_event_id is null or p_lease_token is null then
    raise exception 'event_id and lease_token required';
  end if;

  update public.safepay_webhook_events
  set
    status = 'processed',
    processed_at = now(),
    last_error = null,
    updated_at = now()
  where event_id = p_event_id
    and lease_token = p_lease_token
    and status = 'processing';

  return found;
end;
$$;

create or replace function public.fail_safepay_webhook_event(
  p_event_id text,
  p_error text default null,
  p_lease_token uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_event_id is null then
    raise exception 'event_id required';
  end if;

  -- Only the lease owner may fail the claim (prevents expired workers from
  -- failing a newer worker's active lease).
  if p_lease_token is null then
    return false;
  end if;

  update public.safepay_webhook_events
  set
    status = 'failed',
    processed_at = null,
    last_error = left(coalesce(p_error, 'processing failed'), 2000),
    updated_at = now()
  where event_id = p_event_id
    and lease_token = p_lease_token
    and status = 'processing';

  return found;
end;
$$;

-- Drop superseded text-returning claim / old signatures if present (proposed only)
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'claim_safepay_webhook_event'
      and pg_get_function_result(p.oid) is distinct from 'jsonb'
  loop
    execute format('drop function if exists %s', r.sig);
  end loop;

  -- Old complete(text) without lease token
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'complete_safepay_webhook_event'
      and pg_get_function_identity_arguments(p.oid) = 'text'
  ) then
    execute 'drop function if exists public.complete_safepay_webhook_event(text)';
  end if;

  -- Old fail(text, text) two-arg form without lease token ownership
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'fail_safepay_webhook_event'
      and pg_get_function_identity_arguments(p.oid) = 'text, text'
  ) then
    -- Keep only if we also create the 3-arg form; drop 2-arg to avoid ambiguity
    execute 'drop function if exists public.fail_safepay_webhook_event(text, text)';
  end if;
end $$;

revoke all on function public.claim_safepay_webhook_event(text, text, text, jsonb, int)
  from public, anon, authenticated;

-- Conditional revoke for older four-argument claim overload (if still present)
do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'claim_safepay_webhook_event'
      and pg_get_function_identity_arguments(p.oid) = 'text, text, text, jsonb'
  ) then
    execute $r$
      revoke all on function public.claim_safepay_webhook_event(text, text, text, jsonb)
        from public, anon, authenticated
    $r$;
  end if;
end $$;

revoke all on function public.complete_safepay_webhook_event(text, uuid)
  from public, anon, authenticated;
revoke all on function public.fail_safepay_webhook_event(text, text, uuid)
  from public, anon, authenticated;

grant execute on function public.claim_safepay_webhook_event(text, text, text, jsonb, int)
  to service_role;
grant execute on function public.complete_safepay_webhook_event(text, uuid)
  to service_role;
grant execute on function public.fail_safepay_webhook_event(text, text, uuid)
  to service_role;

-- Shared sandbox authorization (profiles flag; JWT only for self-calls)
create or replace function public.user_sandbox_billing_allowed(p_user_id uuid default auth.uid())
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_allowed boolean := false;
begin
  if p_user_id is null then
    return false;
  end if;

  if coalesce(auth.role(), '') <> 'service_role'
     and not public.is_super_admin()
     and p_user_id is distinct from auth.uid() then
    raise exception 'Forbidden: cannot read another user sandbox flag';
  end if;

  select coalesce(p.sandbox_billing_allowed, false)
    into v_allowed
  from public.profiles p
  where p.id = p_user_id;

  if coalesce(v_allowed, false) then
    return true;
  end if;

  -- JWT app_metadata only when reading self (never trust client JWT for other users)
  if p_user_id is not distinct from auth.uid() then
    begin
      return coalesce(
        (auth.jwt() -> 'app_metadata' ->> 'sandbox_billing_allowed')::boolean,
        false
      );
    exception when others then
      return false;
    end;
  end if;

  return false;
end;
$$;

revoke all on function public.user_sandbox_billing_allowed(uuid) from public, anon;
grant execute on function public.user_sandbox_billing_allowed(uuid) to authenticated, service_role;

-- ========== 6. Atomic subscription transition (serialized per user) ==========
create or replace function public.transition_user_subscription(
  p_user_id uuid,
  p_plan_id uuid,
  p_period_end timestamptz default null,
  p_is_demo boolean default false,
  p_is_sandbox boolean default false,
  p_billed_price_monthly numeric default null,
  p_provider text default null,
  p_provider_subscription_id text default null,
  p_provider_customer_id text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub_id uuid;
  v_now timestamptz := now();
  v_existing_demo uuid;
  v_existing_same uuid;
begin
  if p_user_id is null or p_plan_id is null then
    raise exception 'user_id and plan_id required';
  end if;

  -- Serialize all subscription mutations for this user
  perform pg_advisory_xact_lock(hashtext('creovator:sub:' || p_user_id::text));

  -- Preserve lifetime Enterprise demo: non-demo transitions must not displace an active demo
  if coalesce(p_is_demo, false) = false then
    select s.id into v_existing_demo
    from public.subscriptions s
    where s.user_id = p_user_id
      and s.status = 'active'
      and s.is_demo = true
      and (s.current_period_end is null or s.current_period_end > now())
    limit 1;

    if v_existing_demo is not null then
      raise exception 'Cannot replace an active lifetime demo subscription';
    end if;
  end if;

  -- Idempotent: already active on requested plan with matching demo/sandbox flags
  select s.id into v_existing_same
  from public.subscriptions s
  where s.user_id = p_user_id
    and s.status = 'active'
    and s.plan_id = p_plan_id
    and s.is_demo = coalesce(p_is_demo, false)
    and coalesce(s.is_sandbox, false) = coalesce(p_is_sandbox, false)
    and (s.current_period_end is null or s.current_period_end > now())
  limit 1;

  if v_existing_same is not null then
    return v_existing_same;
  end if;

  if coalesce(p_is_demo, false) then
    -- Demo assign replaces any active row
    update public.subscriptions
    set status = 'cancelled', cancelled_at = v_now, updated_at = v_now
    where user_id = p_user_id and status = 'active';
  else
    -- Paid/basic: cancel other non-demo actives only
    update public.subscriptions
    set status = 'cancelled', cancelled_at = v_now, updated_at = v_now
    where user_id = p_user_id
      and status = 'active'
      and is_demo = false;
  end if;

  insert into public.subscriptions (
    user_id, plan_id, status,
    current_period_start, current_period_end,
    is_demo, is_sandbox, billed_price_monthly,
    provider, provider_subscription_id, provider_customer_id, updated_at
  ) values (
    p_user_id, p_plan_id, 'active',
    v_now, p_period_end,
    coalesce(p_is_demo, false), coalesce(p_is_sandbox, false), p_billed_price_monthly,
    p_provider, p_provider_subscription_id, p_provider_customer_id, v_now
  )
  returning id into v_sub_id;

  -- Activating a real (non-demo) plan permanently ends unlimited legacy access
  if coalesce(p_is_demo, false) = false then
    update public.profiles
    set legacy_billing_access = false
    where id = p_user_id
      and coalesce(legacy_billing_access, false) = true;
  end if;

  return v_sub_id;
exception
  when unique_violation then
    -- Under advisory lock this should be rare; never return an unrelated active row.
    -- Re-read only a row matching the requested plan + flags.
    select s.id into v_sub_id
    from public.subscriptions s
    where s.user_id = p_user_id
      and s.status = 'active'
      and s.plan_id = p_plan_id
      and s.is_demo = coalesce(p_is_demo, false)
      and coalesce(s.is_sandbox, false) = coalesce(p_is_sandbox, false)
    limit 1;
    if v_sub_id is null then
      raise exception 'Subscription transition conflict for user %', p_user_id;
    end if;
    return v_sub_id;
end;
$$;

revoke all on function public.transition_user_subscription(
  uuid, uuid, timestamptz, boolean, boolean, numeric, text, text, text
) from public, anon, authenticated;
grant execute on function public.transition_user_subscription(
  uuid, uuid, timestamptz, boolean, boolean, numeric, text, text, text
) to service_role;

-- Idempotent payment → subscription activation by payment row / provider_reference.
-- Rejects unverified/pending/failed/mismatched payments.
-- New verified renewals extend period; retries of the same payment never double-extend.
create or replace function public.activate_verified_payment(p_payment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pay public.payments%rowtype;
  v_peer public.payments%rowtype;
  v_sub_id uuid;
  v_period_end timestamptz;
  v_is_sandbox boolean;
  v_existing_end timestamptz;
  v_conflict boolean := false;
begin
  if p_payment_id is null then
    raise exception 'payment_id required';
  end if;

  select * into v_pay
  from public.payments
  where id = p_payment_id
  for update;

  if not found then
    raise exception 'Payment not found';
  end if;

  -- Already activated by this payment → never extend again on retry
  if v_pay.subscription_id is not null then
    return v_pay.subscription_id;
  end if;

  -- Hard reject: must be verified succeeded before activation
  if v_pay.status is distinct from 'succeeded' or v_pay.verified_at is null then
    raise exception 'Payment not verified (status=%, verified_at=%)',
      v_pay.status, v_pay.verified_at;
  end if;

  if v_pay.user_id is null or v_pay.plan_id is null then
    raise exception 'Payment missing user or plan';
  end if;

  v_is_sandbox := coalesce(v_pay.is_sandbox, false)
    or coalesce((v_pay.raw_payload ->> 'is_sandbox')::boolean, false)
    or coalesce(v_pay.raw_payload ->> 'environment', '') = 'sandbox';

  -- Serialize with subscription transitions for this user
  perform pg_advisory_xact_lock(hashtext('creovator:sub:' || v_pay.user_id::text));

  if v_pay.provider_reference is not null then
    -- Conflict: same provider reference tied to a different identity → refuse
    select exists (
      select 1
      from public.payments p
      where p.provider = v_pay.provider
        and p.provider_reference = v_pay.provider_reference
        and p.id is distinct from v_pay.id
        and (
          p.user_id is distinct from v_pay.user_id
          or p.plan_id is distinct from v_pay.plan_id
          or p.amount is distinct from v_pay.amount
          or p.currency is distinct from v_pay.currency
          or coalesce(p.is_sandbox, false) is distinct from coalesce(v_pay.is_sandbox, false)
        )
    ) into v_conflict;

    if v_conflict then
      raise exception
        'Provider reference conflict: payment identity does not match existing reference';
    end if;

    -- Same identity already activated via peer payment → link without extending
    select p.* into v_peer
    from public.payments p
    where p.provider = v_pay.provider
      and p.provider_reference = v_pay.provider_reference
      and p.subscription_id is not null
      and p.id is distinct from v_pay.id
      and p.user_id is not distinct from v_pay.user_id
      and p.plan_id is not distinct from v_pay.plan_id
      and p.amount is not distinct from v_pay.amount
      and p.currency is not distinct from v_pay.currency
      and coalesce(p.is_sandbox, false) = coalesce(v_pay.is_sandbox, false)
    limit 1;

    if v_peer.subscription_id is not null then
      update public.payments
      set subscription_id = v_peer.subscription_id
      where id = v_pay.id
        and subscription_id is null;
      return v_peer.subscription_id;
    end if;
  end if;

  -- Genuine new verified payment for an already-active matching plan → extend period
  select s.id, s.current_period_end
    into v_sub_id, v_existing_end
  from public.subscriptions s
  where s.user_id = v_pay.user_id
    and s.status = 'active'
    and s.plan_id = v_pay.plan_id
    and s.is_demo = false
    and coalesce(s.is_sandbox, false) = v_is_sandbox
    and (s.current_period_end is null or s.current_period_end > now())
  limit 1;

  if v_sub_id is not null then
    v_period_end :=
      greatest(coalesce(v_existing_end, now()), now()) + interval '30 days';

    update public.subscriptions
    set
      current_period_end = v_period_end,
      billed_price_monthly = coalesce(v_pay.amount, billed_price_monthly),
      provider = coalesce(provider, coalesce(v_pay.provider, 'safepay')),
      provider_subscription_id = coalesce(provider_subscription_id, v_pay.provider_reference),
      updated_at = now()
    where id = v_sub_id;

    update public.profiles
    set legacy_billing_access = false
    where id = v_pay.user_id
      and coalesce(legacy_billing_access, false) = true;

    update public.payments
    set subscription_id = v_sub_id
    where id = v_pay.id;

    return v_sub_id;
  end if;

  v_period_end := now() + interval '30 days';

  v_sub_id := public.transition_user_subscription(
    v_pay.user_id,
    v_pay.plan_id,
    v_period_end,
    false,
    v_is_sandbox,
    v_pay.amount,
    coalesce(v_pay.provider, 'safepay'),
    v_pay.provider_reference,
    null
  );

  update public.payments
  set subscription_id = v_sub_id
  where id = v_pay.id;

  return v_sub_id;
end;
$$;

revoke all on function public.activate_verified_payment(uuid) from public, anon, authenticated;
grant execute on function public.activate_verified_payment(uuid) to service_role;

-- ========== 7. Entitlements RPC — preserve original return contract ==========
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
  v_sandbox_allowed boolean := false;
begin
  if target is null then
    raise exception 'Not authenticated';
  end if;

  if coalesce(auth.role(), '') <> 'service_role'
     and not public.is_super_admin()
     and target is distinct from auth.uid() then
    raise exception 'Forbidden: cannot read another user plan entitlements';
  end if;

  v_sandbox_allowed := public.user_sandbox_billing_allowed(target);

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
    and (
      s.is_demo = true
      or coalesce(s.is_sandbox, false) = false
      or v_sandbox_allowed = true
    )
  order by s.is_demo desc, sp.sort_order desc, s.created_at desc
  limit 1;
end;
$$;

revoke all on function public.get_user_plan_entitlements(uuid) from public, anon;
grant execute on function public.get_user_plan_entitlements(uuid) to authenticated, service_role;

-- Versioned RPC with sandbox / billing period fields (safe additive contract)
create or replace function public.get_user_plan_entitlements_v2(p_user_id uuid default auth.uid())
returns table (
  plan_code text,
  entitlements jsonb,
  limits jsonb,
  subscription_status text,
  is_demo boolean,
  is_sandbox boolean,
  current_period_end timestamptz,
  billed_price_monthly numeric,
  plan_name text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  target uuid := coalesce(p_user_id, auth.uid());
  v_sandbox_allowed boolean := false;
begin
  if target is null then
    raise exception 'Not authenticated';
  end if;

  if coalesce(auth.role(), '') <> 'service_role'
     and not public.is_super_admin()
     and target is distinct from auth.uid() then
    raise exception 'Forbidden: cannot read another user plan entitlements';
  end if;

  v_sandbox_allowed := public.user_sandbox_billing_allowed(target);

  return query
  select
    sp.code,
    sp.entitlements,
    sp.limits,
    s.status,
    s.is_demo,
    coalesce(s.is_sandbox, false),
    s.current_period_end,
    coalesce(s.billed_price_monthly, sp.price_monthly),
    case when sp.code = 'free' then 'Basic' else sp.name end
  from public.subscriptions s
  join public.subscription_plans sp on sp.id = s.plan_id
  where s.user_id = target
    and s.status = 'active'
    and (s.current_period_end is null or s.current_period_end > now())
    and (
      s.is_demo = true
      or coalesce(s.is_sandbox, false) = false
      or v_sandbox_allowed = true
    )
  order by s.is_demo desc, sp.sort_order desc, s.created_at desc
  limit 1;
end;
$$;

revoke all on function public.get_user_plan_entitlements_v2(uuid) from public, anon;
grant execute on function public.get_user_plan_entitlements_v2(uuid) to authenticated, service_role;

comment on column public.subscriptions.is_sandbox is
  'True when activated via Safepay sandbox. Excluded from MRR unless explicitly authorized.';
comment on column public.payments.is_sandbox is
  'True for sandbox/test charges. Excluded from verified revenue.';
comment on column public.profiles.legacy_billing_access is
  'Server-controlled: existing organizers keep access until they activate a non-demo plan; then cleared permanently.';
comment on column public.profiles.sandbox_billing_allowed is
  'Server-controlled: may receive paid entitlements from sandbox payments.';

COMMIT;
