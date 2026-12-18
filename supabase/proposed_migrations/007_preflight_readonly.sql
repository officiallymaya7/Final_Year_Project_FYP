-- ============================================================================
-- READ-ONLY production preflight for proposed migration 007
-- Safe to run against production. Does NOT modify data.
-- Review results before approving 007_organizer_qr_credentials_and_email_queue.sql
-- ============================================================================

-- A) Attendance duplicate groups that would block the unique index
select
  'attendance_duplicate_groups' as check_name,
  a.participant_id,
  a.event_id,
  count(*) as row_count,
  min(a.checked_in_at) as earliest_check_in,
  max(a.checked_in_at) as latest_check_in
from public.attendance a
group by a.participant_id, a.event_id
having count(*) > 1
order by row_count desc, a.event_id, a.participant_id;

-- B) Summary: can unique index be created safely?
select
  'attendance_unique_index_ready' as check_name,
  not exists (
    select 1
    from public.attendance
    group by participant_id, event_id
    having count(*) > 1
  ) as ready,
  (
    select count(*)::int
    from (
      select 1
      from public.attendance
      group by participant_id, event_id
      having count(*) > 1
    ) d
  ) as duplicate_group_count;

-- C) certificates.id type (FK target for certificate_issuances)
select
  'certificates_id_type' as check_name,
  c.udt_name as id_udt,
  (c.udt_name = 'uuid') as ok_for_fk
from information_schema.columns c
where c.table_schema = 'public'
  and c.table_name = 'certificates'
  and c.column_name = 'id';

-- D) events.user_id type (ownership compares use ::text)
select
  'events_user_id_type' as check_name,
  c.data_type,
  c.udt_name
from information_schema.columns c
where c.table_schema = 'public'
  and c.table_name = 'events'
  and c.column_name = 'user_id';

-- E) pgcrypto availability (Supabase usually installs into schema "extensions")
select
  'pgcrypto_extension' as check_name,
  e.extname,
  n.nspname as schema_name,
  (n.nspname in ('extensions', 'public')) as usable
from pg_extension e
join pg_namespace n on n.oid = e.extnamespace
where e.extname = 'pgcrypto';

select
  'gen_random_bytes_candidates' as check_name,
  n.nspname as schema_name,
  p.proname
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where p.proname = 'gen_random_bytes'
order by n.nspname;

-- F) Existing email quota primitives from migration 006
select
  'reserve_email_quota_exists' as check_name,
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'reserve_email_quota'
  ) as ok;

-- G) Legacy QR risk: printed cards using participantId/eventId or creavator: payloads
--    cannot be scanned after 007. Regenerate via manage-qr-credentials / IdCardPage.
select
  'legacy_qr_regeneration_required' as check_name,
  'Any previously printed ID cards encoding {participantId,eventId} JSON or creavator:participant:event colon payloads will fail secure QR scan after 007. Re-issue opaque tokens and reprint/re-export via IdCardPage or Design Studio generateDesignsForAll (both call manage-qr-credentials).'
    as note;

-- H) Confirm admin / subscriptions / billing objects are untouched by this preflight
select
  'billing_objects_present' as check_name,
  to_regclass('public.subscriptions') is not null as subscriptions,
  to_regclass('public.subscription_plans') is not null as subscription_plans,
  to_regclass('public.payments') is not null as payments,
  to_regclass('public.email_quota_usage') is not null as email_quota_usage;
