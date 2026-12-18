-- ============================================================================
-- TARGETED FIX — APPROVAL REQUIRED — NOT AUTO-EXECUTED
-- Sets current_period_end = NULL on active FYP demo subscriptions only
-- (lifetime Enterprise access). Does not touch non-demo rows.
-- Also ensures demo rows point at the Enterprise plan when that plan exists.
-- ============================================================================

BEGIN;

-- 1) Lifetime access for all active demo subscriptions
update public.subscriptions
set
  current_period_end = null,
  updated_at = now()
where is_demo = true
  and status = 'active'
  and current_period_end is not null;

-- 2) Point active demo subscriptions at Enterprise (full feature set)
update public.subscriptions s
set
  plan_id = p.id,
  updated_at = now()
from public.subscription_plans p
where p.code = 'enterprise'
  and s.is_demo = true
  and s.status = 'active'
  and s.plan_id is distinct from p.id;

COMMIT;

-- Verify (run separately if desired):
-- select id, user_id, status, is_demo, current_period_end, plan_id
-- from public.subscriptions
-- where is_demo = true;
