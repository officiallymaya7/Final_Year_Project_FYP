/**
 * Post-auth routing: subscription status, legacy access, plan resume, admin/demo.
 */

import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import {
  isDemoAccount,
  isSuperAdmin,
  isAccountSuspended,
  postLoginPath,
} from "@/lib/roles";
import {
  paymentPathForPlan,
  readSelectedPlan,
  resolveSelectedPlanCode,
  type SelectedPlanRef,
} from "@/lib/planSelection";
import type { PlanCode } from "@/lib/entitlements";
import {
  decideOrganizerDestination,
  subscriptionGrantsOrganizerAccess,
} from "@/lib/onboardingAccess";

export type OnboardingDecision = {
  path: string;
  reason:
    | "suspended"
    | "super_admin"
    | "demo"
    | "active_subscription"
    | "resume_checkout"
    | "needs_plan"
    | "legacy_access"
    | "upgrade_checkout";
};

async function hasLegacyOrganizerAccess(userId: string): Promise<boolean> {
  // Prefer explicit flag when migration 005 is applied; ignore unknown-column errors.
  // Once a non-demo plan was activated, the flag is cleared permanently — never
  // restore unlimited access from "has events" after expiry/cancel.
  const withFlag = await supabase
    .from("profiles")
    .select("legacy_billing_access")
    .eq("id", userId)
    .maybeSingle();

  if (!withFlag.error) {
    if (withFlag.data?.legacy_billing_access !== true) {
      return false;
    }
    // Belt-and-suspenders: any historical non-demo subscription ends legacy.
    const { count: paidCount } = await supabase
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("is_demo", false);
    if ((paidCount ?? 0) > 0) return false;
    return true;
  }

  // Pre-005 fallback only: events.user_id is TEXT in production
  const { count, error } = await supabase
    .from("events")
    .select("id", { count: "exact", head: true })
    .eq("user_id", String(userId));

  if (error) {
    return false;
  }

  return (count ?? 0) > 0;
}

/** JWT app_metadata OR profiles.sandbox_billing_allowed (matches server RPC). */
export async function loadSandboxBillingAllowed(user: User): Promise<boolean> {
  if (user.app_metadata?.sandbox_billing_allowed === true) return true;
  const { data, error } = await supabase
    .from("profiles")
    .select("sandbox_billing_allowed")
    .eq("id", user.id)
    .maybeSingle();
  if (error) return false;
  return data?.sandbox_billing_allowed === true;
}

async function loadActiveSubscription(userId: string): Promise<{
  status: string | null;
  planCode: string | null;
  isDemo: boolean;
  isSandbox: boolean;
  periodEnd: string | null;
} | null> {
  // Try with is_sandbox (005); fall back without it.
  let data: Record<string, unknown> | null = null;
  let error: { message?: string } | null = null;

  const full = await supabase
    .from("subscriptions")
    .select(
      "status, current_period_end, is_demo, is_sandbox, subscription_plans(code)"
    )
    .eq("user_id", userId)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (full.error) {
    const basic = await supabase
      .from("subscriptions")
      .select("status, current_period_end, is_demo, subscription_plans(code)")
      .eq("user_id", userId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    data = basic.data as Record<string, unknown> | null;
    error = basic.error;
  } else {
    data = full.data as Record<string, unknown> | null;
    error = full.error;
  }

  if (error || !data) return null;

  const planRel = data.subscription_plans as
    | { code?: string }
    | { code?: string }[]
    | null;
  const planCode = Array.isArray(planRel)
    ? planRel[0]?.code ?? null
    : planRel?.code ?? null;

  const periodEnd = (data.current_period_end as string | null) ?? null;
  if (periodEnd && new Date(periodEnd).getTime() < Date.now()) {
    return {
      status: "expired",
      planCode,
      isDemo: data.is_demo === true,
      isSandbox: data.is_sandbox === true,
      periodEnd,
    };
  }

  return {
    status: data.status as string,
    planCode,
    isDemo: data.is_demo === true,
    isSandbox: data.is_sandbox === true,
    periodEnd,
  };
}

/**
 * Decide where an authenticated user should go after login / OTP / landing CTA.
 * @param explicitUpgrade when landing page upgrade while already authed
 */
export async function resolvePostAuthDestination(
  user: User,
  opts?: {
    selectedPlan?: SelectedPlanRef | null;
    searchParams?: URLSearchParams | null;
    explicitUpgrade?: boolean;
  }
): Promise<OnboardingDecision> {
  if (isAccountSuspended(user)) {
    return { path: "/auth?suspended=1", reason: "suspended" };
  }
  if (isSuperAdmin(user)) {
    return { path: "/admin/dashboard", reason: "super_admin" };
  }
  // Demo dashboard only when an active demo subscription still exists (not stale JWT alone)
  if (isDemoAccount(user)) {
    const demoSub = await loadActiveSubscription(user.id);
    if (demoSub?.isDemo && demoSub.status === "active") {
      return { path: "/dashboard", reason: "demo" };
    }
    // Stale is_demo metadata after cancellation — continue normal onboarding checks
  }

  const selected =
    opts?.selectedPlan ??
    (opts?.searchParams
      ? {
          code:
            resolveSelectedPlanCode({ searchParams: opts.searchParams }) ??
            (readSelectedPlan()?.code as PlanCode),
        }
      : readSelectedPlan());

  const selectedCode = selected?.code
    ? (selected.code as PlanCode)
    : resolveSelectedPlanCode({
        searchParams: opts?.searchParams ?? null,
      });

  const sub = await loadActiveSubscription(user.id);
  const sandboxBillingAllowed = await loadSandboxBillingAllowed(user);
  const accessInput = sub
    ? {
        status: sub.status,
        isDemo: sub.isDemo,
        isSandbox: sub.isSandbox,
        sandboxBillingAllowed,
      }
    : null;

  // Prefer entitlement RPC when available — aligns with get_user_plan_entitlements sandbox filter
  let entitledViaRpc = false;
  try {
    const { data: entRows, error: entErr } = await supabase.rpc(
      "get_user_plan_entitlements",
      { p_user_id: user.id }
    );
    if (!entErr && Array.isArray(entRows) && entRows.length > 0) {
      entitledViaRpc = true;
    } else if (!entErr && entRows && !Array.isArray(entRows)) {
      entitledViaRpc = true;
    }
  } catch {
    /* RPC may be unavailable pre-migration */
  }

  const hasActive =
    entitledViaRpc || subscriptionGrantsOrganizerAccess(accessInput);

  if (opts?.explicitUpgrade && selectedCode && selectedCode !== "free") {
    return {
      path: paymentPathForPlan(selectedCode),
      reason: "upgrade_checkout",
    };
  }

  if (hasActive && !opts?.explicitUpgrade) {
    if (
      selectedCode &&
      selectedCode !== "free" &&
      selectedCode !== sub?.planCode &&
      (selectedCode === "pro" || selectedCode === "enterprise")
    ) {
      return {
        path: paymentPathForPlan(selectedCode),
        reason: "upgrade_checkout",
      };
    }
    return { path: "/dashboard", reason: "active_subscription" };
  }

  const legacy = await hasLegacyOrganizerAccess(user.id);
  const decided = decideOrganizerDestination({
    sub: accessInput,
    planCode: sub?.planCode ?? null,
    selectedCode,
    explicitUpgrade: opts?.explicitUpgrade,
    legacyAccess: legacy,
  });

  // Map decideOrganizerDestination paths through paymentPathForPlan for consistency
  if (decided.reason === "resume_checkout" && selectedCode) {
    return { path: paymentPathForPlan(selectedCode as PlanCode), reason: "resume_checkout" };
  }
  if (decided.reason === "upgrade_checkout" && selectedCode) {
    return { path: paymentPathForPlan(selectedCode as PlanCode), reason: "upgrade_checkout" };
  }
  return { path: decided.path, reason: decided.reason };
}

/** Convenience wrapper used by Auth after successful login/OTP. */
export async function navigateAfterAuth(
  user: User,
  searchParams?: URLSearchParams | null
): Promise<string> {
  const decision = await resolvePostAuthDestination(user, { searchParams });
  return decision.path;
}

/** Keep legacy postLoginPath for admin/demo/suspend; organizers use onboarding. */
export function quickPostLoginPath(user: User): string {
  return postLoginPath(user);
}
