-- ============================================================================
-- READ-ONLY — confirm the failed migration 007 transaction rolled back.
-- Safe to run in Supabase SQL Editor. Does not modify data.
-- Expected after a rolled-back BEGIN…COMMIT failure: all flags false / zero.
-- ============================================================================

select
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'events'
      and column_name = 'status'
  ) as events_status_column_exists,
  to_regclass('public.participant_qr_credentials') is not null as qr_credentials_table_exists,
  to_regclass('public.email_campaigns') is not null as email_campaigns_table_exists,
  to_regclass('public.email_jobs') is not null as email_jobs_table_exists,
  to_regclass('public.certificate_issuances') is not null as certificate_issuances_table_exists,
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'issue_participant_qr_credential'
  ) as issue_qr_rpc_exists,
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'record_event_attendance'
  ) as record_attendance_rpc_exists,
  exists (
    select 1 from pg_constraint where conname = 'events_status_check'
  ) as events_status_check_exists;
