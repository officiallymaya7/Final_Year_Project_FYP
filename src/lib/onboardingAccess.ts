/**
 * Pure onboarding access rules (no Supabase). Used by onboarding.ts + Vitest.
 */

export type SubscriptionAccessInput = {
  status: string | null;
  isDemo: boolean;
  isSandbox: boolean;
  /** JWT app_metadata OR profiles.sandbox_billing_allowed */
  sandboxBillingAllowed: boolean;
};

/** Whether an active subscription row grants dashboard / plan access. */
export function subscriptionGrantsOrganizerAccess(
  sub: SubscriptionAccessInput | null | undefined
): boolean {
  if (!sub || sub.status !== "active") return false;
  if (sub.isDemo) return true;
  if (!sub.isSandbox) return true;
  // Sandbox subs require explicit authorization — never globally bypass.
  return sub.sandboxBillingAllowed === true;
}

export type OnboardingAccessReason =
  | "active_subscription"
  | "needs_plan"
  | "resume_checkout"
  | "upgrade_checkout"
  | "legacy_access";

/**
 * Core routing decision after auth/suspend/admin/demo short-circuits.
 * Returning subscribed organizers (including authorized sandbox) → dashboard.
 */
export function decideOrganizerDestination(opts: {
  sub: SubscriptionAccessInput | null;
  planCode: string | null;
  selectedCode: string | null | undefined;
  explicitUpgrade?: boolean;
  legacyAccess: boolean;
}): { path: string; reason: OnboardingAccessReason } {
  const hasActive = subscriptionGrantsOrganizerAccess(opts.sub);
  const selectedCode = opts.selectedCode || null;

  if (opts.explicitUpgrade && selectedCode && selectedCode !== "free") {
    return {
      path: `/payment?plan=${encodeURIComponent(selectedCode === "basic" ? "basic" : selectedCode)}`,
      reason: "upgrade_checkout",
    };
  }

  if (hasActive && !opts.explicitUpgrade) {
    if (
      selectedCode &&
      selectedCode !== "free" &&
      selectedCode !== "basic" &&
      selectedCode !== opts.planCode &&
      (selectedCode === "pro" || selectedCode === "enterprise")
    ) {
      return {
        path: `/payment?plan=${encodeURIComponent(selectedCode)}`,
        reason: "upgrade_checkout",
      };
    }
    return { path: "/dashboard", reason: "active_subscription" };
  }

  if (selectedCode) {
    const plan = selectedCode === "free" ? "basic" : selectedCode;
    return {
      path: `/payment?plan=${encodeURIComponent(plan)}`,
      reason: "resume_checkout",
    };
  }

  if (opts.sub?.status === "expired" || opts.sub?.status === "cancelled") {
    return { path: "/payment", reason: "needs_plan" };
  }

  if (opts.legacyAccess) {
    return { path: "/dashboard", reason: "legacy_access" };
  }

  return { path: "/payment", reason: "needs_plan" };
}
