-- PROPOSED — NOT APPLIED
-- Targeted ownership + entitlement RLS, quota enforcement, legacy/demo semantics.
-- Apply only after 005_safepay_billing_and_sandbox.sql and owner approval.
--
-- Validated against live schema_report (Dec 2026) + APPLY DDL:
--   • events.user_id TEXT; events.id UUID
--   • participants: event_id (uuid); policies
--       "Users can {view,insert,update,delete} own event participants"
--   • attendance: event_id; "Allow authenticated insert on attendance"
--   • certificates: event_id; "Allow all access to certificates"
--   • design_templates: event_id; "Allow all access to design_templates"
--   • design_outputs: event_id; "Allow all access…" + "Owners can manage design outputs"
--   • designs: user_id uuid; "Users can {view,insert,update,delete} their own designs"
--   • email_logs: event_id uuid; "Users can {view,insert} their own email logs"
--   • design_drafts: event_id (+ optional user_id uuid in app upsert); RLS on, no policies
-- Canonical plan.limits keys: events_per_month, participants, emails_per_month

BEGIN;

-- ========== Helpers ==========
create or replace function public.assert_entitlement_subject_access(p_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if coalesce(auth.role(), '') = 'service_role' then
    return;
  end if;
  if public.is_super_admin() then
    return;
  end if;
  if p_user_id is not distinct from auth.uid() then
    return;
  end if;
  raise exception 'Forbidden: entitlement helpers are self, admin, or service_role only';
end;
$$;

revoke all on function public.assert_entitlement_subject_access(uuid)
  from public, anon, authenticated;
grant execute on function public.assert_entitlement_subject_access(uuid)
  to authenticated, service_role;

create or replace function public.owns_event(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_super_admin()
    or (
      p_event_id is not null
      and exists (
        select 1
        from public.events e
        where e.id = p_event_id
          and e.user_id = auth.uid()::text
      )
    );
$$;

-- Demo access = active lifetime/demo subscription only (stale profile/JWT flags do NOT grant access)
create or replace function public.organizer_is_demo(p_user_id uuid default auth.uid())
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_entitlement_subject_access(p_user_id);
  return exists (
    select 1
    from public.subscriptions s
    where s.user_id = p_user_id
      and s.is_demo = true
      and s.status = 'active'
      and (s.current_period_end is null or s.current_period_end > now())
  );
end;
$$;

-- Legacy applies only while flag is set AND the organizer has NEVER activated a
-- non-demo plan. Expiry/cancellation must not restore unlimited legacy access.
create or replace function public.organizer_has_legacy_billing_access(p_user_id uuid default auth.uid())
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_entitlement_subject_access(p_user_id);
  return exists (
    select 1 from public.profiles p
    where p.id = p_user_id
      and coalesce(p.legacy_billing_access, false) = true
  )
  and not exists (
    select 1 from public.subscriptions s
    where s.user_id = p_user_id
      and coalesce(s.is_demo, false) = false
  );
end;
$$;

create or replace function public.organizer_has_billing_access(p_user_id uuid default auth.uid())
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_entitlement_subject_access(p_user_id);
  if public.is_super_admin() then
    return true;
  end if;
  if public.organizer_is_demo(p_user_id) then
    return true;
  end if;
  if public.organizer_has_legacy_billing_access(p_user_id) then
    return true;
  end if;
  return exists (
    select 1 from public.get_user_plan_entitlements(p_user_id)
  );
end;
$$;

create or replace function public.user_has_entitlement(p_flag text, p_user_id uuid default auth.uid())
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ent jsonb;
begin
  perform public.assert_entitlement_subject_access(p_user_id);
  if public.is_super_admin() then
    return true;
  end if;
  -- Active demo subscription → full access
  if public.organizer_is_demo(p_user_id) then
    return true;
  end if;
  -- Legacy only when they have never activated a non-demo plan
  if public.organizer_has_legacy_billing_access(p_user_id) then
    return true;
  end if;

  select entitlements into v_ent
  from public.get_user_plan_entitlements(p_user_id)
  limit 1;

  if v_ent is null then
    return false;
  end if;
  return coalesce((v_ent ->> p_flag)::boolean, false);
end;
$$;

-- Read a single canonical plan limit key from active subscription.
-- Allowed keys only: events_per_month | participants | emails_per_month
create or replace function public.plan_limit_value(p_user_id uuid, p_key text)
returns int
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  lim jsonb;
  raw jsonb;
begin
  perform public.assert_entitlement_subject_access(p_user_id);

  if p_key is null
     or p_key not in ('events_per_month', 'participants', 'emails_per_month') then
    raise exception 'Invalid plan limit key: %', p_key;
  end if;

  select sp.limits into lim
  from public.subscriptions s
  join public.subscription_plans sp on sp.id = s.plan_id
  where s.user_id = p_user_id
    and s.status = 'active'
    and (s.current_period_end is null or s.current_period_end > now())
    and (
      s.is_demo = true
      or coalesce(s.is_sandbox, false) = false
      or public.user_sandbox_billing_allowed(p_user_id) = true
    )
  order by s.is_demo desc, sp.sort_order desc, s.created_at desc
  limit 1;

  if lim is null then
    return null;
  end if;

  if not (lim ? p_key) then
    return null;
  end if;

  raw := lim -> p_key;
  if raw is null or jsonb_typeof(raw) = 'null' then
    return null; -- unlimited
  end if;

  return (raw #>> '{}')::int;
end;
$$;

revoke all on function public.owns_event(uuid) from public, anon;
revoke all on function public.organizer_is_demo(uuid) from public, anon;
revoke all on function public.organizer_has_legacy_billing_access(uuid) from public, anon;
revoke all on function public.organizer_has_billing_access(uuid) from public, anon;
revoke all on function public.user_has_entitlement(text, uuid) from public, anon;
revoke all on function public.plan_limit_value(uuid, text) from public, anon;

grant execute on function public.owns_event(uuid) to authenticated, service_role;
grant execute on function public.organizer_is_demo(uuid) to authenticated, service_role;
grant execute on function public.organizer_has_legacy_billing_access(uuid) to authenticated, service_role;
grant execute on function public.organizer_has_billing_access(uuid) to authenticated, service_role;
grant execute on function public.user_has_entitlement(text, uuid) to authenticated, service_role;
grant execute on function public.plan_limit_value(uuid, text) to authenticated, service_role;

-- ========== Event guards ==========
create or replace function public.enforce_organizer_event_guards()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  uid_text text;
  max_events int;
  ym text := to_char(timezone('utc', now()), 'YYYY-MM');
  used int;
  lock_key int;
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

  uid_text := uid::text;

  if exists (
    select 1 from public.profiles p
    where p.id = uid and p.account_status = 'suspended'
  ) or coalesce(auth.jwt() -> 'app_metadata' ->> 'account_status', 'active') = 'suspended' then
    raise exception 'Account suspended';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception 'Cannot change event owner';
    end if;
    if not public.organizer_has_billing_access(uid) then
      raise exception 'Active subscription required';
    end if;
    return new;
  end if;

  if new.user_id is distinct from uid_text then
    raise exception 'event user_id must match authenticated user';
  end if;

  -- Active demo OR legacy-without-ever-activating: preserve access (no forced free limits)
  if public.organizer_is_demo(uid) or public.organizer_has_legacy_billing_access(uid) then
    return new;
  end if;

  if not exists (select 1 from public.get_user_plan_entitlements(uid)) then
    raise exception 'Active subscription required. Choose a plan to continue.';
  end if;

  max_events := public.plan_limit_value(uid, 'events_per_month');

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

-- ========== Participant quota (per event) — INSERT and event moves ==========
create or replace function public.enforce_participant_quota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  max_parts int;
  used int;
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;

  if tg_op = 'UPDATE' and new.event_id is not distinct from old.event_id then
    return new;
  end if;

  select nullif(e.user_id, '')::uuid into v_owner
  from public.events e
  where e.id = new.event_id;

  if v_owner is null then
    raise exception 'Event not found for participant';
  end if;

  if public.organizer_is_demo(v_owner)
     or public.organizer_has_legacy_billing_access(v_owner) then
    return new;
  end if;

  if not exists (select 1 from public.get_user_plan_entitlements(v_owner)) then
    raise exception 'Active subscription required to add participants';
  end if;

  max_parts := public.plan_limit_value(v_owner, 'participants');

  if max_parts is null then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext('creo:parts:' || new.event_id::text));

  select count(*)::int into used
  from public.participants p
  where p.event_id = new.event_id
    and (tg_op = 'INSERT' or p.id is distinct from new.id);

  if used >= max_parts then
    raise exception 'Plan participant limit reached for this event (%). Upgrade required.', max_parts;
  end if;

  return new;
end;
$$;

-- ========== Email monthly quota table + atomic reservation ==========
create table if not exists public.email_quota_usage (
  user_id         uuid not null references auth.users(id) on delete cascade,
  year_month      text not null,
  emails_reserved int not null default 0 check (emails_reserved >= 0),
  updated_at      timestamptz not null default now(),
  primary key (user_id, year_month)
);

alter table public.email_quota_usage enable row level security;

drop policy if exists "Users read own email quota" on public.email_quota_usage;
create policy "Users read own email quota"
  on public.email_quota_usage for select
  using (auth.uid() = user_id or public.is_super_admin());

revoke all on public.email_quota_usage from public, anon;
revoke insert, update, delete on public.email_quota_usage from authenticated;
grant select on public.email_quota_usage to authenticated;

-- Atomically reserve email quota BEFORE external delivery (service_role / self).
create or replace function public.reserve_email_quota(
  p_user_id uuid,
  p_count int default 1
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  ym text := to_char(timezone('utc', now()), 'YYYY-MM');
  max_emails int;
  used int;
  need int := greatest(coalesce(p_count, 1), 1);
begin
  if p_user_id is null then
    raise exception 'user_id required';
  end if;

  if coalesce(auth.role(), '') <> 'service_role'
     and not public.is_super_admin()
     and p_user_id is distinct from auth.uid() then
    raise exception 'Forbidden: cannot reserve email quota for another user';
  end if;

  if public.organizer_is_demo(p_user_id)
     or public.organizer_has_legacy_billing_access(p_user_id) then
    return true;
  end if;

  if not exists (select 1 from public.get_user_plan_entitlements(p_user_id)) then
    raise exception 'Active subscription required to send email';
  end if;

  max_emails := public.plan_limit_value(p_user_id, 'emails_per_month');
  if max_emails is null then
    return true; -- unlimited
  end if;

  perform pg_advisory_xact_lock(hashtext('creo:email:' || p_user_id::text || ':' || ym));

  insert into public.email_quota_usage (user_id, year_month, emails_reserved, updated_at)
  values (p_user_id, ym, 0, now())
  on conflict (user_id, year_month) do nothing;

  select emails_reserved into used
  from public.email_quota_usage
  where user_id = p_user_id and year_month = ym
  for update;

  if used + need > max_emails then
    raise exception 'Plan email limit reached for this month (%). Upgrade required.', max_emails;
  end if;

  update public.email_quota_usage
  set emails_reserved = emails_reserved + need,
      updated_at = now()
  where user_id = p_user_id and year_month = ym;

  return true;
end;
$$;

revoke all on function public.reserve_email_quota(uuid, int)
  from public, anon;
grant execute on function public.reserve_email_quota(uuid, int)
  to authenticated, service_role;

-- Safety net for direct email_logs inserts (still uses reserved counter when possible)
create or replace function public.enforce_email_quota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  if new.event_id is null then
    return new;
  end if;

  select nullif(e.user_id, '')::uuid into v_owner
  from public.events e
  where e.id = new.event_id;

  if v_owner is null then
    return new;
  end if;

  -- Prefer atomic reservation path; service_role send-email reserves first.
  -- For non-service inserts, attempt a 1-unit reserve (raises on limit).
  if coalesce(auth.role(), '') <> 'service_role' then
    perform public.reserve_email_quota(v_owner, 1);
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_participant_quota() from public, anon, authenticated;
revoke all on function public.enforce_email_quota() from public, anon, authenticated;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'participants'
  ) then
    execute 'drop trigger if exists trg_enforce_participant_quota on public.participants';
    execute 'create trigger trg_enforce_participant_quota
      before insert or update of event_id on public.participants
      for each row execute function public.enforce_participant_quota()';
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'email_logs'
  ) then
    execute 'drop trigger if exists trg_enforce_email_quota on public.email_logs';
    execute 'create trigger trg_enforce_email_quota
      before insert on public.email_logs
      for each row execute function public.enforce_email_quota()';
  end if;
end $$;

-- ========== Targeted RLS (drop live policy names, then create ownership policies) ==========
do $$
declare
  has_user_id boolean;
begin
  -- participants (live names)
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'participants'
  ) then
    execute 'drop policy if exists "Users can view own event participants" on public.participants';
    execute 'drop policy if exists "Users can insert own event participants" on public.participants';
    execute 'drop policy if exists "Users can update own event participants" on public.participants';
    execute 'drop policy if exists "Users can delete own event participants" on public.participants';
    execute 'drop policy if exists "Allow all access to participants" on public.participants';
    execute 'drop policy if exists "participants_owner_select" on public.participants';
    execute 'drop policy if exists "participants_owner_insert" on public.participants';
    execute 'drop policy if exists "participants_owner_update" on public.participants';
    execute 'drop policy if exists "participants_owner_delete" on public.participants';

    execute $p$
      create policy "participants_owner_select" on public.participants
        for select to authenticated
        using (
          public.is_super_admin()
          or (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
        )
    $p$;
    execute $p$
      create policy "participants_owner_insert" on public.participants
        for insert to authenticated
        with check (
          public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid())
        )
    $p$;
    execute $p$
      create policy "participants_owner_update" on public.participants
        for update to authenticated
        using (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
        with check (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
    $p$;
    execute $p$
      create policy "participants_owner_delete" on public.participants
        for delete to authenticated
        using (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
    $p$;
  end if;

  -- attendance (ownership via event_id)
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'attendance'
  )
  and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance' and column_name = 'event_id'
  ) then
    execute 'drop policy if exists "Allow authenticated insert on attendance" on public.attendance';
    execute 'drop policy if exists "Allow all access to attendance" on public.attendance';
    execute 'drop policy if exists "attendance_owner_select" on public.attendance';
    execute 'drop policy if exists "attendance_owner_insert" on public.attendance';
    execute 'drop policy if exists "attendance_owner_update" on public.attendance';
    execute 'drop policy if exists "attendance_owner_delete" on public.attendance';

    execute $p$
      create policy "attendance_owner_select" on public.attendance
        for select to authenticated
        using (
          public.is_super_admin()
          or (public.owns_event(event_id) and public.user_has_entitlement('qr_checkin', auth.uid()))
        )
    $p$;
    execute $p$
      create policy "attendance_owner_insert" on public.attendance
        for insert to authenticated
        with check (
          public.owns_event(event_id) and public.user_has_entitlement('qr_checkin', auth.uid())
        )
    $p$;
    execute $p$
      create policy "attendance_owner_update" on public.attendance
        for update to authenticated
        using (public.owns_event(event_id) and public.user_has_entitlement('qr_checkin', auth.uid()))
        with check (public.owns_event(event_id) and public.user_has_entitlement('qr_checkin', auth.uid()))
    $p$;
    execute $p$
      create policy "attendance_owner_delete" on public.attendance
        for delete to authenticated
        using (public.owns_event(event_id) and public.user_has_entitlement('qr_checkin', auth.uid()))
    $p$;
  end if;

  -- certificates (ownership via event_id)
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'certificates'
  )
  and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'certificates' and column_name = 'event_id'
  ) then
    execute 'drop policy if exists "Allow all access to certificates" on public.certificates';
    execute 'drop policy if exists "certificates_owner_select" on public.certificates';
    execute 'drop policy if exists "certificates_owner_insert" on public.certificates';
    execute 'drop policy if exists "certificates_owner_update" on public.certificates';
    execute 'drop policy if exists "certificates_owner_delete" on public.certificates';

    execute $p$
      create policy "certificates_owner_select" on public.certificates
        for select to authenticated
        using (
          public.is_super_admin()
          or (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
        )
    $p$;
    execute $p$
      create policy "certificates_owner_insert" on public.certificates
        for insert to authenticated
        with check (
          public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid())
        )
    $p$;
    execute $p$
      create policy "certificates_owner_update" on public.certificates
        for update to authenticated
        using (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
        with check (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
    $p$;
    execute $p$
      create policy "certificates_owner_delete" on public.certificates
        for delete to authenticated
        using (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
    $p$;
  end if;

  -- design_templates
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'design_templates'
  )
  and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'design_templates' and column_name = 'event_id'
  ) then
    execute 'drop policy if exists "Allow all access to design_templates" on public.design_templates';
    execute 'drop policy if exists "design_templates_owner_select" on public.design_templates';
    execute 'drop policy if exists "design_templates_owner_write" on public.design_templates';
    execute 'drop policy if exists "design_templates_owner_update" on public.design_templates';
    execute 'drop policy if exists "design_templates_owner_delete" on public.design_templates';

    execute $p$
      create policy "design_templates_owner_select" on public.design_templates
        for select to authenticated
        using (
          public.is_super_admin()
          or (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
        )
    $p$;
    execute $p$
      create policy "design_templates_owner_write" on public.design_templates
        for insert to authenticated
        with check (
          public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid())
        )
    $p$;
    execute $p$
      create policy "design_templates_owner_update" on public.design_templates
        for update to authenticated
        using (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
        with check (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
    $p$;
    execute $p$
      create policy "design_templates_owner_delete" on public.design_templates
        for delete to authenticated
        using (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
    $p$;
  end if;

  -- design_outputs
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'design_outputs'
  )
  and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'design_outputs' and column_name = 'event_id'
  ) then
    execute 'drop policy if exists "Allow all access to design_outputs" on public.design_outputs';
    execute 'drop policy if exists "Owners can manage design outputs" on public.design_outputs';
    execute 'drop policy if exists "design_outputs_owner_select" on public.design_outputs';
    execute 'drop policy if exists "design_outputs_owner_insert" on public.design_outputs';
    execute 'drop policy if exists "design_outputs_owner_update" on public.design_outputs';
    execute 'drop policy if exists "design_outputs_owner_delete" on public.design_outputs';

    execute $p$
      create policy "design_outputs_owner_select" on public.design_outputs
        for select to authenticated
        using (
          public.is_super_admin()
          or (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
        )
    $p$;
    execute $p$
      create policy "design_outputs_owner_insert" on public.design_outputs
        for insert to authenticated
        with check (
          public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid())
        )
    $p$;
    execute $p$
      create policy "design_outputs_owner_update" on public.design_outputs
        for update to authenticated
        using (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
        with check (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
    $p$;
    execute $p$
      create policy "design_outputs_owner_delete" on public.design_outputs
        for delete to authenticated
        using (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
    $p$;
  end if;

  -- design_drafts (event_id required; user_id only if column exists)
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'design_drafts'
  )
  and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'design_drafts' and column_name = 'event_id'
  ) then
    execute 'drop policy if exists "Allow all access to design_drafts" on public.design_drafts';
    execute 'drop policy if exists "design_drafts_owner_select" on public.design_drafts';
    execute 'drop policy if exists "design_drafts_owner_insert" on public.design_drafts';
    execute 'drop policy if exists "design_drafts_owner_update" on public.design_drafts';
    execute 'drop policy if exists "design_drafts_owner_delete" on public.design_drafts';

    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'design_drafts' and column_name = 'user_id'
    ) into has_user_id;

    execute $p$
      create policy "design_drafts_owner_select" on public.design_drafts
        for select to authenticated
        using (
          public.is_super_admin()
          or (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
        )
    $p$;

    if has_user_id then
      execute $p$
        create policy "design_drafts_owner_insert" on public.design_drafts
          for insert to authenticated
          with check (
            public.owns_event(event_id)
            and (user_id is null or user_id = auth.uid())
            and public.organizer_has_billing_access(auth.uid())
          )
      $p$;
    else
      execute $p$
        create policy "design_drafts_owner_insert" on public.design_drafts
          for insert to authenticated
          with check (
            public.owns_event(event_id)
            and public.organizer_has_billing_access(auth.uid())
          )
      $p$;
    end if;

    execute $p$
      create policy "design_drafts_owner_update" on public.design_drafts
        for update to authenticated
        using (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
        with check (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
    $p$;
    execute $p$
      create policy "design_drafts_owner_delete" on public.design_drafts
        for delete to authenticated
        using (public.owns_event(event_id) and public.organizer_has_billing_access(auth.uid()))
    $p$;
  end if;

  -- designs (standalone Design Studio — user_id uuid ownership; no event required)
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'designs'
  )
  and exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'designs'
      and column_name = 'user_id'
      and udt_name = 'uuid'
  ) then
    execute 'drop policy if exists "Users can view their own designs" on public.designs';
    execute 'drop policy if exists "Users can insert their own designs" on public.designs';
    execute 'drop policy if exists "Users can update their own designs" on public.designs';
    execute 'drop policy if exists "Users can delete their own designs" on public.designs';
    execute 'drop policy if exists "Allow all access to designs" on public.designs';
    execute 'drop policy if exists "designs_owner_select" on public.designs';
    execute 'drop policy if exists "designs_owner_insert" on public.designs';
    execute 'drop policy if exists "designs_owner_update" on public.designs';
    execute 'drop policy if exists "designs_owner_delete" on public.designs';

    execute $p$
      create policy "designs_owner_select" on public.designs
        for select to authenticated
        using (
          public.is_super_admin()
          or (
            user_id = auth.uid()
            and public.organizer_has_billing_access(auth.uid())
          )
        )
    $p$;
    execute $p$
      create policy "designs_owner_insert" on public.designs
        for insert to authenticated
        with check (
          user_id = auth.uid()
          and public.organizer_has_billing_access(auth.uid())
        )
    $p$;
    execute $p$
      create policy "designs_owner_update" on public.designs
        for update to authenticated
        using (user_id = auth.uid() and public.organizer_has_billing_access(auth.uid()))
        with check (user_id = auth.uid() and public.organizer_has_billing_access(auth.uid()))
    $p$;
    execute $p$
      create policy "designs_owner_delete" on public.designs
        for delete to authenticated
        using (user_id = auth.uid() and public.organizer_has_billing_access(auth.uid()))
    $p$;
  end if;

  -- email_logs (ownership via event_id)
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'email_logs'
  )
  and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'email_logs' and column_name = 'event_id'
  ) then
    execute 'drop policy if exists "Users can view their own email logs" on public.email_logs';
    execute 'drop policy if exists "Users can insert their own email logs" on public.email_logs';
    execute 'drop policy if exists "Allow all access to email_logs" on public.email_logs';
    execute 'drop policy if exists "email_logs_owner_select" on public.email_logs';
    execute 'drop policy if exists "email_logs_owner_insert" on public.email_logs';

    execute $p$
      create policy "email_logs_owner_select" on public.email_logs
        for select to authenticated
        using (
          public.is_super_admin()
          or (
            event_id is not null
            and public.owns_event(event_id)
            and public.user_has_entitlement('email_automation', auth.uid())
          )
        )
    $p$;
    execute $p$
      create policy "email_logs_owner_insert" on public.email_logs
        for insert to authenticated
        with check (
          event_id is not null
          and public.owns_event(event_id)
          and public.user_has_entitlement('email_automation', auth.uid())
        )
    $p$;
  end if;
end $$;

comment on function public.organizer_is_demo(uuid) is
  'True only when an active is_demo subscription exists. Stale profile/JWT is_demo alone is insufficient.';
comment on function public.organizer_has_legacy_billing_access(uuid) is
  'Legacy organizers keep access until they activate any non-demo plan; expiry/cancel never restores unlimited legacy.';
comment on function public.reserve_email_quota(uuid, int) is
  'Atomically reserves monthly email quota before external delivery. Canonical limit key: emails_per_month.';
comment on function public.plan_limit_value(uuid, text) is
  'Reads canonical subscription_plans.limits keys only: events_per_month, participants, emails_per_month.';

COMMIT;
