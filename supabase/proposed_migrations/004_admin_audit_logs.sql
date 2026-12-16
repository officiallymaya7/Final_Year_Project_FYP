-- ============================================================================
-- PROPOSED — NOT APPLIED
-- Append-oriented admin audit logs
-- Prerequisites: 001 applied (is_super_admin), backup + approval
-- ============================================================================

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
  on public.admin_audit_logs
  for select
  using (public.is_super_admin());

-- No insert/update/delete for authenticated / anon.
-- Service role (Edge Functions) writes audit rows.

create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'admin_audit_logs are immutable';
end;
$$;

drop trigger if exists trg_admin_audit_logs_no_update on public.admin_audit_logs;
create trigger trg_admin_audit_logs_no_update
  before update or delete on public.admin_audit_logs
  for each row
  when (current_setting('role', true) is distinct from 'service_role')
  execute function public.prevent_audit_log_mutation();
