-- ============================================================================
-- PROPOSED — DO NOT RUN without explicit project-owner approval.
-- CREOVATOR Phase 2 CORRECTED (final targeted): QR credentials, atomic attendance,
-- email queue, certificate ledger, event lifecycle
--
-- Production compatibility (FYP project):
--   • events.user_id is TEXT — ownership uses auth.uid()::text
--   • participants / attendance / certificates / email_logs already exist
--   • subscriptions / admin / demo entitlement paths untouched
--   • Additive only — no DROP TABLE / TRUNCATE / DELETE of user rows
--   • Attendance duplicates: read-only preflight + abort (never DELETE/ctid)
--   • New automations stay draft until server-controlled approval
--   • Run 007_preflight_readonly.sql first
-- ============================================================================

begin;

-- pgcrypto: Supabase usually installs into schema "extensions"; older DBs may use public.
-- Functions set search_path = public, extensions so gen_random_bytes resolves either way.
create schema if not exists extensions;
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto with schema extensions;
  end if;
end $$;

-- ============================================================================
-- 0) Event lifecycle
-- Compatible with enforce_organizer_event_guards(): that trigger requires auth.uid()
-- on UPDATE/INSERT for non-service_role sessions. Do NOT mass-UPDATE events here
-- (SQL Editor has no JWT → "Authentication required"). Prefer ADD COLUMN ... DEFAULT
-- so existing rows inherit 'active' via catalog default (PG11+) without row UPDATEs.
-- ============================================================================
do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'events'
      and column_name = 'status'
  ) then
    -- New column: constant default fills existing rows without firing row UPDATE triggers.
    alter table public.events
      add column status text default 'active';
  else
    -- Pre-existing column: set default for future inserts only; leave existing values.
    -- RPCs already use coalesce(e.status, 'active'). Avoid NULL backfill UPDATE.
    alter table public.events
      alter column status set default 'active';
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'events_status_check'
  ) then
    alter table public.events
      add constraint events_status_check
      check (
        status is null
        or status in ('draft', 'active', 'completed', 'cancelled', 'archived')
      );
  end if;
end $$;

-- ============================================================================
-- 1) Attendance uniqueness — NO destructive dedupe
-- Read-only conflict report; abort if duplicates would break the unique index.
-- ============================================================================
do $$
declare
  v_dup_groups int;
begin
  if not exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'attendance'
  ) then
    raise exception 'attendance table missing';
  end if;

  select count(*)::int into v_dup_groups
  from (
    select a.participant_id, a.event_id
    from public.attendance a
    group by a.participant_id, a.event_id
    having count(*) > 1
  ) d;

  if v_dup_groups > 0 then
    raise exception
      'Refusing unique index: % duplicate attendance (participant_id,event_id) group(s). Run 007_preflight_readonly.sql and resolve manually — no automatic DELETE.',
      v_dup_groups;
  end if;
end $$;

create unique index if not exists attendance_participant_event_uidx
  on public.attendance (participant_id, event_id);

-- ============================================================================
-- 2) Shared helpers: ownership + participant-event consistency
-- ============================================================================
create or replace function public.assert_event_owner(
  p_event_id uuid,
  p_actor_id uuid,
  p_is_admin boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner text;
  v_status text;
begin
  select e.user_id::text, coalesce(e.status, 'active')
    into v_owner, v_status
  from public.events e
  where e.id = p_event_id;

  if not found then
    raise exception 'Event not found';
  end if;

  if not p_is_admin and v_owner <> p_actor_id::text then
    raise exception 'Forbidden: event not owned by caller';
  end if;
end;
$$;

create or replace function public.assert_participant_belongs_to_event(
  p_event_id uuid,
  p_participant_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_id uuid;
begin
  select p.event_id into v_event_id
  from public.participants p
  where p.id = p_participant_id;

  if not found then
    raise exception 'Participant not found';
  end if;

  if v_event_id is distinct from p_event_id then
    raise exception 'Participant is not registered for this event';
  end if;
end;
$$;

create or replace function public.trg_enforce_participant_event_match()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.participant_id is null then
    return new;
  end if;
  perform public.assert_participant_belongs_to_event(new.event_id, new.participant_id);
  return new;
end;
$$;

revoke all on function public.assert_event_owner(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.assert_participant_belongs_to_event(uuid, uuid) from public, anon, authenticated;
grant execute on function public.assert_event_owner(uuid, uuid, boolean) to service_role;
grant execute on function public.assert_participant_belongs_to_event(uuid, uuid) to service_role;

-- ============================================================================
-- 3) Secure QR credentials
-- ============================================================================
create table if not exists public.participant_qr_credentials (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  token text not null,
  status text not null default 'active'
    check (status in ('active', 'revoked')),
  revoked_at timestamptz,
  regenerated_from uuid references public.participant_qr_credentials(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (token)
);

create unique index if not exists participant_qr_credentials_active_unique
  on public.participant_qr_credentials (event_id, participant_id)
  where status = 'active';

create index if not exists participant_qr_credentials_token_idx
  on public.participant_qr_credentials (token);

drop trigger if exists trg_qr_credentials_participant_event on public.participant_qr_credentials;
create trigger trg_qr_credentials_participant_event
  before insert or update of event_id, participant_id
  on public.participant_qr_credentials
  for each row execute function public.trg_enforce_participant_event_match();

alter table public.participant_qr_credentials enable row level security;

-- Organizers may READ authorized credentials; mutations are service_role / Edge Functions only.
drop policy if exists "Owners manage participant_qr_credentials" on public.participant_qr_credentials;
drop policy if exists "Owners read participant_qr_credentials" on public.participant_qr_credentials;
create policy "Owners read participant_qr_credentials"
  on public.participant_qr_credentials for select
  to authenticated
  using (exists (
    select 1 from public.events e
    where e.id = participant_qr_credentials.event_id
      and e.user_id::text = auth.uid()::text
  ));

revoke all on table public.participant_qr_credentials from public, anon;
revoke insert, update, delete on table public.participant_qr_credentials from authenticated;
grant select on table public.participant_qr_credentials to authenticated;
grant all on table public.participant_qr_credentials to service_role;

-- Issue or return the active opaque token (serialized per participant).
create or replace function public.issue_participant_qr_credential(
  p_event_id uuid,
  p_participant_id uuid,
  p_actor_id uuid,
  p_is_admin boolean default false
)
returns table (
  credential_id uuid,
  event_id uuid,
  participant_id uuid,
  token text,
  status text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_existing public.participant_qr_credentials%rowtype;
  v_token text;
begin
  perform public.assert_event_owner(p_event_id, p_actor_id, p_is_admin);
  perform public.assert_participant_belongs_to_event(p_event_id, p_participant_id);

  -- Serialize concurrent first issuance / regenerate / revoke for this participant.
  perform pg_advisory_xact_lock(
    hashtext('creo:qr:' || p_event_id::text || ':' || p_participant_id::text)
  );

  select c.* into v_existing
  from public.participant_qr_credentials c
  where c.event_id = p_event_id
    and c.participant_id = p_participant_id
    and c.status = 'active'
  for update;

  if found then
    return query
      select v_existing.id, v_existing.event_id, v_existing.participant_id,
             v_existing.token, v_existing.status;
    return;
  end if;

  v_token := encode(gen_random_bytes(32), 'hex');

  begin
    insert into public.participant_qr_credentials as q
      (event_id, participant_id, token, status)
    values (p_event_id, p_participant_id, v_token, 'active')
    returning q.* into v_existing;
  exception
    when unique_violation then
      -- Concurrent first issuance lost the race; return the winner's active row.
      select c.* into v_existing
      from public.participant_qr_credentials c
      where c.event_id = p_event_id
        and c.participant_id = p_participant_id
        and c.status = 'active';
      if not found then
        raise;
      end if;
  end;

  return query
    select v_existing.id, v_existing.event_id, v_existing.participant_id,
           v_existing.token, v_existing.status;
end;
$$;

create or replace function public.regenerate_participant_qr_credential(
  p_event_id uuid,
  p_participant_id uuid,
  p_actor_id uuid,
  p_is_admin boolean default false
)
returns table (
  credential_id uuid,
  event_id uuid,
  participant_id uuid,
  token text,
  status text,
  previous_credential_id uuid
)
language plpgsql
security definer
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_old public.participant_qr_credentials%rowtype;
  v_new public.participant_qr_credentials%rowtype;
  v_token text;
begin
  perform public.assert_event_owner(p_event_id, p_actor_id, p_is_admin);
  perform public.assert_participant_belongs_to_event(p_event_id, p_participant_id);

  perform pg_advisory_xact_lock(
    hashtext('creo:qr:' || p_event_id::text || ':' || p_participant_id::text)
  );

  select c.* into v_old
  from public.participant_qr_credentials c
  where c.event_id = p_event_id
    and c.participant_id = p_participant_id
    and c.status = 'active'
  for update;

  if found then
    update public.participant_qr_credentials as q
      set status = 'revoked',
          revoked_at = now(),
          updated_at = now()
    where q.id = v_old.id;
  end if;

  v_token := encode(gen_random_bytes(32), 'hex');

  insert into public.participant_qr_credentials as q (
    event_id, participant_id, token, status, regenerated_from
  ) values (
    p_event_id, p_participant_id, v_token, 'active', v_old.id
  )
  returning q.* into v_new;

  return query
    select v_new.id, v_new.event_id, v_new.participant_id, v_new.token, v_new.status, v_old.id;
end;
$$;

create or replace function public.revoke_participant_qr_credential(
  p_event_id uuid,
  p_participant_id uuid,
  p_actor_id uuid,
  p_is_admin boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_count int;
begin
  perform public.assert_event_owner(p_event_id, p_actor_id, p_is_admin);

  perform pg_advisory_xact_lock(
    hashtext('creo:qr:' || p_event_id::text || ':' || p_participant_id::text)
  );

  update public.participant_qr_credentials as q
    set status = 'revoked',
        revoked_at = now(),
        updated_at = now()
  where q.event_id = p_event_id
    and q.participant_id = p_participant_id
    and q.status = 'active';

  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

revoke all on function public.issue_participant_qr_credential(uuid, uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.regenerate_participant_qr_credential(uuid, uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.revoke_participant_qr_credential(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.issue_participant_qr_credential(uuid, uuid, uuid, boolean) to service_role;
grant execute on function public.regenerate_participant_qr_credential(uuid, uuid, uuid, boolean) to service_role;
grant execute on function public.revoke_participant_qr_credential(uuid, uuid, uuid, boolean) to service_role;

-- ============================================================================
-- 4) Atomic attendance — QR token required OR explicit manual mode
-- ============================================================================
create or replace function public.record_event_attendance(
  p_event_id uuid,
  p_participant_id uuid,
  p_actor_id uuid,
  p_is_admin boolean default false,
  p_mode text default 'qr',
  p_qr_token text default null
)
returns table (
  success boolean,
  already_checked_in boolean,
  event_id uuid,
  event_name text,
  checked_in_at timestamptz,
  participant jsonb,
  mode text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_event record;
  v_participant record;
  v_cred record;
  v_now timestamptz := now();
  v_inserted timestamptz;
  v_existing timestamptz;
  v_mode text := lower(coalesce(p_mode, 'qr'));
begin
  if v_mode not in ('qr', 'manual') then
    raise exception 'Invalid attendance mode';
  end if;

  select e.id, e.name, e.user_id, coalesce(e.status, 'active') as status
    into v_event
  from public.events e
  where e.id = p_event_id;

  if not found then
    raise exception 'Event not found';
  end if;

  if not p_is_admin and v_event.user_id::text <> p_actor_id::text then
    raise exception 'Forbidden: event not owned by caller';
  end if;

  select p.id, p.name, p.email, p.phone, p.organization, p.category, p.list_name, p.event_id
    into v_participant
  from public.participants p
  where p.id = p_participant_id;

  if not found then
    raise exception 'Participant not found';
  end if;

  if v_participant.event_id is distinct from p_event_id then
    raise exception 'Participant is not registered for this event';
  end if;

  if v_mode = 'qr' then
    if p_qr_token is null or length(trim(p_qr_token)) = 0 then
      raise exception 'QR token required. Legacy participant/event payloads are not accepted.';
    end if;

    select c.id, c.event_id, c.participant_id, c.status
      into v_cred
    from public.participant_qr_credentials c
    where c.token = trim(p_qr_token)
    for update;

    if not found then
      raise exception 'Unknown or invalid QR token';
    end if;

    if v_cred.status <> 'active' then
      raise exception 'QR token has been revoked';
    end if;

    if v_cred.event_id <> p_event_id or v_cred.participant_id <> p_participant_id then
      raise exception 'QR token does not match this participant/event';
    end if;
  end if;

  insert into public.attendance as a (participant_id, event_id, checked_in_at)
  values (p_participant_id, p_event_id, v_now)
  on conflict (participant_id, event_id) do nothing
  returning a.checked_in_at into v_inserted;

  if v_inserted is null then
    select a.checked_in_at into v_existing
    from public.attendance a
    where a.participant_id = p_participant_id
      and a.event_id = p_event_id;

    return query
      select
        true,
        true,
        p_event_id,
        v_event.name::text,
        v_existing,
        jsonb_build_object(
          'id', v_participant.id,
          'name', v_participant.name,
          'email', v_participant.email,
          'phone', v_participant.phone,
          'organization', v_participant.organization,
          'category', v_participant.category,
          'list_name', v_participant.list_name
        ),
        v_mode;
    return;
  end if;

  return query
    select
      true,
      false,
      p_event_id,
      v_event.name::text,
      v_inserted,
      jsonb_build_object(
        'id', v_participant.id,
        'name', v_participant.name,
        'email', v_participant.email,
        'phone', v_participant.phone,
        'organization', v_participant.organization,
        'category', v_participant.category,
        'list_name', v_participant.list_name
      ),
      v_mode;
end;
$$;

drop function if exists public.record_event_attendance(uuid, uuid, uuid, boolean);

revoke all on function public.record_event_attendance(uuid, uuid, uuid, boolean, text, text)
  from public, anon, authenticated;
grant execute on function public.record_event_attendance(uuid, uuid, uuid, boolean, text, text)
  to service_role;

-- Backward-compatible rollout:
-- Keep existing attendance_owner_insert/update/delete policies so the currently
-- deployed frontend + Edge Function path keeps working after 007.
-- Restrictive service_role-only writes live in 008_attendance_write_cutover.sql
-- (apply only after record-attendance + manage-qr-credentials are redeployed).
--
-- Cascade-safe consistency: validate participant↔ event on INSERT/UPDATE only.
-- Do NOT attach BEFORE DELETE triggers that could block ON DELETE CASCADE from
-- participants/events cleanup.
create or replace function public.trg_attendance_participant_event_match()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.participant_id is not null then
    perform public.assert_participant_belongs_to_event(new.event_id, new.participant_id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_attendance_participant_event_match on public.attendance;
drop trigger if exists trg_attendance_service_role_write on public.attendance;
create trigger trg_attendance_participant_event_match
  before insert or update of event_id, participant_id on public.attendance
  for each row execute function public.trg_attendance_participant_event_match();

revoke all on function public.trg_attendance_participant_event_match() from public, anon, authenticated;

-- ============================================================================
-- 5) Email campaigns + jobs
-- ============================================================================
create table if not exists public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  organizer_id uuid not null,
  name text not null,
  campaign_type text not null default 'manual'
    check (campaign_type in ('manual', 'registration', 'reminder', 'thank_you', 'certificate')),
  subject text not null,
  body text not null,
  recipient_filter text not null default 'selected'
    check (recipient_filter in ('selected', 'all_registered', 'checked_in', 'not_arrived', 'eligible')),
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'scheduled', 'processing', 'completed', 'cancelled')),
  scheduled_for timestamptz,
  approved_at timestamptz,
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.email_jobs (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.email_campaigns(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  participant_id uuid references public.participants(id) on delete set null,
  recipient_email text not null,
  recipient_name text,
  subject text not null,
  body text not null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'accepted', 'delivered', 'bounced', 'failed', 'cancelled', 'uncertain')),
  attempt_count int not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_owner text,
  lease_expires_at timestamptz,
  provider text,
  provider_message_id text,
  last_error text,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (idempotency_key)
);

alter table public.email_jobs
  add column if not exists lease_owner text;
alter table public.email_jobs
  add column if not exists lease_expires_at timestamptz;

create index if not exists email_jobs_pending_idx
  on public.email_jobs (status, next_attempt_at)
  where status in ('pending', 'processing');

create index if not exists email_campaigns_event_idx
  on public.email_campaigns (event_id, status);

drop trigger if exists trg_email_jobs_participant_event on public.email_jobs;
create trigger trg_email_jobs_participant_event
  before insert or update of event_id, participant_id
  on public.email_jobs
  for each row execute function public.trg_enforce_participant_event_match();

-- Protect approval / activation / status transitions from direct client writes.
create or replace function public.trg_email_campaigns_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner text;
  v_status text;
  v_role text := coalesce(auth.role(), '');
begin
  select e.user_id::text, coalesce(e.status, 'active')
    into v_owner, v_status
  from public.events e
  where e.id = new.event_id;

  if not found then
    raise exception 'Campaign event not found';
  end if;

  if new.organizer_id::text <> v_owner then
    raise exception 'Campaign organizer must own the event';
  end if;

  -- Clients may only create/edit draft content. Approval is server-controlled.
  if v_role <> 'service_role' then
    if tg_op = 'INSERT' then
      new.status := 'draft';
      new.approved_at := null;
      new.activated_at := null;
    elsif tg_op = 'UPDATE' then
      if new.status is distinct from old.status
         or new.approved_at is distinct from old.approved_at
         or new.activated_at is distinct from old.activated_at then
        raise exception
          'Campaign approval, activation and protected status fields require server-controlled RPC';
      end if;
      -- Keep protected fields immutable for clients even if omitted in patch payloads.
      new.status := old.status;
      new.approved_at := old.approved_at;
      new.activated_at := old.activated_at;
    end if;
  end if;

  -- Approved / scheduled / processing campaigns: content + schedule locked until
  -- explicitly reset to draft (clears approval) via server RPC.
  if tg_op = 'UPDATE'
     and old.status in ('approved', 'scheduled', 'processing')
     and old.status is not distinct from new.status then
    if new.subject is distinct from old.subject
       or new.body is distinct from old.body
       or new.scheduled_for is distinct from old.scheduled_for
       or new.recipient_filter is distinct from old.recipient_filter
       or new.name is distinct from old.name
       or new.campaign_type is distinct from old.campaign_type then
      raise exception
        'Approved campaign content/scheduling is locked. Reset to draft and re-approve to change.';
    end if;
  end if;

  if tg_op = 'UPDATE'
     and new.status is distinct from old.status
     and new.status in ('approved', 'scheduled', 'processing') then
    if v_status in ('cancelled', 'archived') then
      raise exception 'Cancelled/archived events cannot activate email automation';
    end if;
    if new.approved_at is null then
      raise exception 'Campaign approval timestamp required';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_email_campaigns_guard on public.email_campaigns;
create trigger trg_email_campaigns_guard
  before insert or update on public.email_campaigns
  for each row execute function public.trg_email_campaigns_guard();

-- Server-controlled approval (Edge Function / service_role only).
create or replace function public.approve_email_campaign(
  p_campaign_id uuid,
  p_actor_id uuid,
  p_scheduled_for timestamptz default null,
  p_is_admin boolean default false
)
returns public.email_campaigns
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_row public.email_campaigns%rowtype;
  v_event_status text;
begin
  select c.* into v_row
  from public.email_campaigns c
  where c.id = p_campaign_id
  for update;

  if not found then
    raise exception 'Campaign not found';
  end if;

  perform public.assert_event_owner(v_row.event_id, p_actor_id, p_is_admin);

  select coalesce(e.status, 'active') into v_event_status
  from public.events e
  where e.id = v_row.event_id;

  if v_event_status in ('cancelled', 'archived') then
    raise exception 'Cancelled/archived events cannot activate email automation';
  end if;

  update public.email_campaigns as c
    set status = case
          when coalesce(p_scheduled_for, c.scheduled_for) is not null
               and coalesce(p_scheduled_for, c.scheduled_for) > now()
            then 'scheduled'
          else 'approved'
        end,
        scheduled_for = coalesce(p_scheduled_for, c.scheduled_for),
        approved_at = coalesce(c.approved_at, now()),
        activated_at = now(),
        updated_at = now()
  where c.id = p_campaign_id
  returning c.* into v_row;

  return v_row;
end;
$$;

revoke all on function public.approve_email_campaign(uuid, uuid, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.approve_email_campaign(uuid, uuid, timestamptz, boolean)
  to service_role;

-- Reset approved campaign to draft so content/schedule can be edited, then re-approved.
create or replace function public.reset_email_campaign_to_draft(
  p_campaign_id uuid,
  p_actor_id uuid,
  p_is_admin boolean default false
)
returns public.email_campaigns
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_row public.email_campaigns%rowtype;
begin
  select c.* into v_row
  from public.email_campaigns c
  where c.id = p_campaign_id
  for update;

  if not found then
    raise exception 'Campaign not found';
  end if;

  perform public.assert_event_owner(v_row.event_id, p_actor_id, p_is_admin);

  if v_row.status = 'processing' then
    raise exception 'Cannot reset campaign while jobs are processing';
  end if;

  update public.email_campaigns as c
    set status = 'draft',
        approved_at = null,
        activated_at = null,
        updated_at = now()
  where c.id = p_campaign_id
  returning c.* into v_row;

  return v_row;
end;
$$;

revoke all on function public.reset_email_campaign_to_draft(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.reset_email_campaign_to_draft(uuid, uuid, boolean)
  to service_role;

-- Plan quota is enforced at SEND time (send-email + process-email-jobs), not enqueue.
-- Enqueue only validates campaign↔ event consistency.
do $$
begin
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'reserve_email_quota'
  ) then
    raise exception 'reserve_email_quota missing — apply migration 006 before 007';
  end if;
end $$;

create or replace function public.trg_email_jobs_campaign_event_match()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.email_campaigns c
    where c.id = new.campaign_id
      and c.event_id = new.event_id
  ) then
    raise exception 'email_jobs.event_id must match campaign.event_id';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_email_jobs_reserve_quota on public.email_jobs;
drop trigger if exists trg_email_jobs_campaign_event_match on public.email_jobs;
create trigger trg_email_jobs_campaign_event_match
  before insert or update of campaign_id, event_id on public.email_jobs
  for each row execute function public.trg_email_jobs_campaign_event_match();

alter table public.email_campaigns enable row level security;
alter table public.email_jobs enable row level security;

-- Organizers manage draft content only (trigger blocks protected fields).
drop policy if exists "Owners manage email_campaigns" on public.email_campaigns;
create policy "Owners manage email_campaigns"
  on public.email_campaigns for all
  to authenticated
  using (
    organizer_id = auth.uid()
    and exists (
      select 1 from public.events e
      where e.id = email_campaigns.event_id
        and e.user_id::text = auth.uid()::text
    )
  )
  with check (
    organizer_id = auth.uid()
    and exists (
      select 1 from public.events e
      where e.id = email_campaigns.event_id
        and e.user_id::text = auth.uid()::text
    )
  );

drop policy if exists "Owners read email_jobs" on public.email_jobs;
create policy "Owners read email_jobs"
  on public.email_jobs for select
  to authenticated
  using (exists (
    select 1 from public.email_campaigns c
    join public.events e on e.id = c.event_id
    where c.id = email_jobs.campaign_id
      and c.organizer_id = auth.uid()
      and e.user_id::text = auth.uid()::text
  ));

revoke insert, update, delete on table public.email_jobs from authenticated, anon, public;
grant select on table public.email_jobs to authenticated;
grant all on table public.email_jobs to service_role;
grant all on table public.email_campaigns to service_role;

-- Expired processing leases: provider acceptance is UNKNOWN — park as uncertain.
-- Never reclaim them for another send (prevents blind duplicate delivery).
create or replace function public.park_expired_email_job_leases()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  update public.email_jobs as j
    set status = 'uncertain',
        last_error = coalesce(j.last_error, 'lease_expired_provider_outcome_unknown'),
        lease_owner = null,
        lease_expires_at = null,
        updated_at = now()
  where j.status = 'processing'
    and j.lease_expires_at is not null
    and j.lease_expires_at < now()
    and j.provider_message_id is null;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.park_expired_email_job_leases() from public, anon, authenticated;
grant execute on function public.park_expired_email_job_leases() to service_role;

-- Claim: pending only. NEVER reclaim processing/uncertain for resend.
create or replace function public.claim_email_jobs(
  p_limit int default 20,
  p_lease_owner text default null,
  p_lease_seconds int default 120,
  p_max_attempts int default 5
)
returns setof public.email_jobs
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_owner text := coalesce(nullif(p_lease_owner, ''), 'worker');
  v_lease_until timestamptz := now() + make_interval(secs => greatest(p_lease_seconds, 30));
  v_max int := greatest(coalesce(p_max_attempts, 5), 1);
begin
  -- Park crashed workers first (no blind resend).
  perform public.park_expired_email_job_leases();

  return query
  with candidates as (
    select j.id
    from public.email_jobs j
    join public.email_campaigns c on c.id = j.campaign_id
    join public.events e on e.id = j.event_id
    where j.event_id = c.event_id
      and j.status = 'pending'
      and j.provider_message_id is null
      and j.attempt_count < v_max
      and j.next_attempt_at <= now()
      and (j.lease_expires_at is null or j.lease_expires_at < now())
      and c.approved_at is not null
      and c.status in ('approved', 'scheduled', 'processing')
      and (c.scheduled_for is null or c.scheduled_for <= now())
      and coalesce(e.status, 'active') not in ('cancelled', 'archived')
      -- processing / uncertain intentionally excluded (no blind reclaim / resend)
    order by j.next_attempt_at asc
    for update of j skip locked
    limit greatest(p_limit, 1)
  ),
  claimed as (
    update public.email_jobs j
      set status = 'processing',
          lease_owner = v_owner,
          lease_expires_at = v_lease_until,
          attempt_count = j.attempt_count + 1,
          updated_at = now()
    from candidates c
    where j.id = c.id
    returning j.*
  )
  select * from claimed;
end;
$$;

-- Drop older 3-arg overload if a previous draft created it.
drop function if exists public.claim_email_jobs(int, text, int);

revoke all on function public.claim_email_jobs(int, text, int, int) from public, anon, authenticated;
grant execute on function public.claim_email_jobs(int, text, int, int) to service_role;

-- Lease-owner verified completion / failure / uncertain marking.
create or replace function public.complete_email_job(
  p_job_id uuid,
  p_lease_owner text,
  p_provider text,
  p_provider_message_id text
)
returns public.email_jobs
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_row public.email_jobs%rowtype;
begin
  if p_provider_message_id is null or length(trim(p_provider_message_id)) = 0 then
    raise exception 'provider_message_id required for completion';
  end if;

  update public.email_jobs as j
    set status = 'accepted',
        provider = p_provider,
        provider_message_id = p_provider_message_id,
        last_error = null,
        lease_owner = null,
        lease_expires_at = null,
        updated_at = now()
  where j.id = p_job_id
    and j.status = 'processing'
    and j.lease_owner is not distinct from p_lease_owner
  returning j.* into v_row;

  if not found then
    raise exception 'complete_email_job denied: lease owner mismatch or job not processing';
  end if;

  return v_row;
end;
$$;

create or replace function public.fail_email_job(
  p_job_id uuid,
  p_lease_owner text,
  p_last_error text,
  p_give_up boolean default false,
  p_backoff_seconds int default 120
)
returns public.email_jobs
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_row public.email_jobs%rowtype;
begin
  update public.email_jobs as j
    set status = case when p_give_up then 'failed' else 'pending' end,
        last_error = p_last_error,
        next_attempt_at = case
          when p_give_up then now()
          else now() + make_interval(secs => greatest(p_backoff_seconds, 30))
        end,
        lease_owner = null,
        lease_expires_at = null,
        updated_at = now()
  where j.id = p_job_id
    and j.status = 'processing'
    and j.lease_owner is not distinct from p_lease_owner
  returning j.* into v_row;

  if not found then
    raise exception 'fail_email_job denied: lease owner mismatch or job not processing';
  end if;

  return v_row;
end;
$$;

create or replace function public.mark_email_job_uncertain(
  p_job_id uuid,
  p_lease_owner text,
  p_last_error text,
  p_provider text default 'brevo'
)
returns public.email_jobs
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_row public.email_jobs%rowtype;
begin
  -- Terminal-ish holding state: never auto-reclaimed by claim_email_jobs.
  update public.email_jobs as j
    set status = 'uncertain',
        provider = p_provider,
        last_error = p_last_error,
        lease_owner = null,
        lease_expires_at = null,
        updated_at = now()
  where j.id = p_job_id
    and j.status = 'processing'
    and j.lease_owner is not distinct from p_lease_owner
  returning j.* into v_row;

  if not found then
    raise exception 'mark_email_job_uncertain denied: lease owner mismatch or job not processing';
  end if;

  return v_row;
end;
$$;

create or replace function public.release_email_job_lease(
  p_job_id uuid,
  p_lease_owner text,
  p_next_attempt_at timestamptz default null,
  p_last_error text default null,
  p_attempt_count int default null
)
returns public.email_jobs
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_row public.email_jobs%rowtype;
begin
  -- Used for dry-run / soft release back to pending without sending.
  update public.email_jobs as j
    set status = 'pending',
        lease_owner = null,
        lease_expires_at = null,
        next_attempt_at = coalesce(p_next_attempt_at, j.next_attempt_at),
        last_error = coalesce(p_last_error, j.last_error),
        attempt_count = coalesce(p_attempt_count, j.attempt_count),
        updated_at = now()
  where j.id = p_job_id
    and j.status = 'processing'
    and j.lease_owner is not distinct from p_lease_owner
  returning j.* into v_row;

  if not found then
    raise exception 'release_email_job_lease denied: lease owner mismatch or job not processing';
  end if;

  return v_row;
end;
$$;

revoke all on function public.complete_email_job(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.fail_email_job(uuid, text, text, boolean, int) from public, anon, authenticated;
revoke all on function public.mark_email_job_uncertain(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.release_email_job_lease(uuid, text, timestamptz, text, int) from public, anon, authenticated;
grant execute on function public.complete_email_job(uuid, text, text, text) to service_role;
grant execute on function public.fail_email_job(uuid, text, text, boolean, int) to service_role;
grant execute on function public.mark_email_job_uncertain(uuid, text, text, text) to service_role;
grant execute on function public.release_email_job_lease(uuid, text, timestamptz, text, int) to service_role;

-- ============================================================================
-- 6) Certificate issuance ledger + eligibility RPC
-- ============================================================================
create table if not exists public.certificate_issuances (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  certificate_id uuid,
  file_url text,
  issued_at timestamptz not null default now(),
  unique (event_id, participant_id)
);

drop trigger if exists trg_certificate_issuances_participant_event on public.certificate_issuances;
create trigger trg_certificate_issuances_participant_event
  before insert or update of event_id, participant_id
  on public.certificate_issuances
  for each row execute function public.trg_enforce_participant_event_match();

do $$
declare
  v_id_udt text;
begin
  if not exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'certificates'
  ) then
    raise exception 'certificates table missing — cannot attach certificate_issuances.certificate_id FK';
  end if;

  select c.udt_name into v_id_udt
  from information_schema.columns c
  where c.table_schema = 'public'
    and c.table_name = 'certificates'
    and c.column_name = 'id';

  if v_id_udt is null then
    raise exception 'certificates.id column missing';
  end if;

  if v_id_udt <> 'uuid' then
    raise exception 'certificates.id type is % — expected uuid for certificate_issuances FK', v_id_udt;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'certificate_issuances_certificate_id_fkey'
  ) then
    alter table public.certificate_issuances
      add constraint certificate_issuances_certificate_id_fkey
      foreign key (certificate_id) references public.certificates(id) on delete set null;
  end if;
end $$;

alter table public.certificate_issuances enable row level security;

-- Organizers may read issuances; mutations only via service_role RPC.
drop policy if exists "Owners manage certificate_issuances" on public.certificate_issuances;
drop policy if exists "Owners read certificate_issuances" on public.certificate_issuances;
create policy "Owners read certificate_issuances"
  on public.certificate_issuances for select
  to authenticated
  using (exists (
    select 1 from public.events e
    where e.id = certificate_issuances.event_id
      and e.user_id::text = auth.uid()::text
  ));

revoke all on table public.certificate_issuances from public, anon;
revoke insert, update, delete on table public.certificate_issuances from authenticated;
grant select on table public.certificate_issuances to authenticated;
grant all on table public.certificate_issuances to service_role;

-- No service_role write trigger: table privileges + RLS already block direct
-- client mutations (SELECT-only for authenticated). A BEFORE INSERT/UPDATE/DELETE
-- trigger would break participant/event ON DELETE CASCADE and certificates
-- ON DELETE SET NULL when auth.role() is not service_role.
drop trigger if exists trg_certificate_issuances_service_role_write on public.certificate_issuances;
drop function if exists public.trg_certificate_issuances_service_role_write();

create or replace function public.issue_certificate_for_participant(
  p_event_id uuid,
  p_participant_id uuid,
  p_actor_id uuid,
  p_file_url text,
  p_certificate_id uuid default null,
  p_is_admin boolean default false
)
returns table (
  issuance_id uuid,
  already_issued boolean,
  event_id uuid,
  participant_id uuid,
  file_url text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_attended boolean;
  v_row public.certificate_issuances%rowtype;
begin
  perform public.assert_event_owner(p_event_id, p_actor_id, p_is_admin);
  perform public.assert_participant_belongs_to_event(p_event_id, p_participant_id);

  if p_certificate_id is not null then
    if not exists (
      select 1
      from public.certificates c
      where c.id = p_certificate_id
        and c.event_id = p_event_id
    ) then
      raise exception 'certificate_id does not belong to this event';
    end if;
  end if;

  select exists (
    select 1 from public.attendance a
    where a.event_id = p_event_id
      and a.participant_id = p_participant_id
  ) into v_attended;

  if not v_attended then
    raise exception 'Participant is not eligible: verified attendance required';
  end if;

  insert into public.certificate_issuances as ci (event_id, participant_id, certificate_id, file_url)
  values (p_event_id, p_participant_id, p_certificate_id, p_file_url)
  on conflict (event_id, participant_id) do nothing
  returning ci.* into v_row;

  if v_row.id is null then
    select ci.* into v_row
    from public.certificate_issuances ci
    where ci.event_id = p_event_id
      and ci.participant_id = p_participant_id;

    return query
      select v_row.id, true, v_row.event_id, v_row.participant_id, v_row.file_url;
    return;
  end if;

  return query
    select v_row.id, false, v_row.event_id, v_row.participant_id, v_row.file_url;
end;
$$;

revoke all on function public.issue_certificate_for_participant(uuid, uuid, uuid, text, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.issue_certificate_for_participant(uuid, uuid, uuid, text, uuid, boolean)
  to service_role;

commit;

-- End corrected proposed migration 007 (final targeted)
