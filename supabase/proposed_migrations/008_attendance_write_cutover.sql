-- ============================================================================
-- PROPOSED — DO NOT RUN until AFTER migration 007 and Edge Function redeploy.
-- Final attendance write cutover: service_role-only mutations via
-- record_event_attendance. Keeps SELECT for dashboards.
--
-- Prerequisites:
--   1) 007 applied
--   2) record-attendance, manage-qr-credentials, issue-certificate deployed
--   3) Production frontend using Edge Functions for check-in (QrScanPage)
--   4) Smoke-test QR + manual check-in succeeded on 007 soft mode
--
-- Cascade safety: DELETE is allowed for authenticated owners AND service_role
-- so participants/events ON DELETE CASCADE is not blocked. INSERT/UPDATE only
-- via service_role (Edge Function RPC).
-- ============================================================================

begin;

-- Drop soft-mode policies that still allow direct client inserts/updates.
drop policy if exists "attendance_owner_insert" on public.attendance;
drop policy if exists "attendance_owner_update" on public.attendance;
-- Keep delete policy for cascade / owner cleanup if present; recreate below.

drop policy if exists "attendance_owner_delete" on public.attendance;
create policy "attendance_owner_delete" on public.attendance
  for delete to authenticated
  using (
    public.is_super_admin()
    or public.owns_event(event_id)
  );

create or replace function public.trg_attendance_service_role_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Never block DELETE: FK cascades from participants/events must succeed.
  if tg_op = 'DELETE' then
    return old;
  end if;

  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception
      'Attendance inserts/updates must use record_event_attendance via the Edge Function';
  end if;

  if new.participant_id is not null then
    perform public.assert_participant_belongs_to_event(new.event_id, new.participant_id);
  end if;

  return new;
end;
$$;

drop trigger if exists trg_attendance_service_role_write on public.attendance;
-- INSERT/UPDATE only — no BEFORE DELETE trigger.
create trigger trg_attendance_service_role_write
  before insert or update on public.attendance
  for each row execute function public.trg_attendance_service_role_write();

revoke all on function public.trg_attendance_service_role_write() from public, anon, authenticated;

-- Certificate issuance already service_role-only in 007; leave as-is.

commit;

-- Rollback (manual, if cutover breaks check-in before Edge Functions are fixed):
--   drop trigger if exists trg_attendance_service_role_write on public.attendance;
--   Recreate attendance_owner_insert/update from migration 006 ownership policies.
