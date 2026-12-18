/**
 * Plan entitlements are separate from authentication roles.
 * Until subscriptions exist in the DB, callers get a conservative Free default.
 * Never invent paid access client-side.
 */

export type PlanCode = "free" | "basic" | "pro" | "enterprise";

export type EntitlementFlags = {
  qr_checkin: boolean;
  ai_content: boolean;
  email_automation: boolean;
  custom_templates: boolean;
  analytics: boolean;
};

export type PlanLimits = {
  events_per_month: number | null;
  participants: number | null;
  emails_per_month: number | null;
};

export type UserPlanSnapshot = {
  planCode: PlanCode;
  entitlements: EntitlementFlags;
  limits: PlanLimits;
  subscriptionStatus: string | null;
  source: "subscription" | "free_default" | "unavailable";
};

export const FREE_DEFAULT_ENTITLEMENTS: EntitlementFlags = {
  qr_checkin: false,
  ai_content: false,
  email_automation: false,
  custom_templates: false,
  analytics: false,
};

export const FREE_DEFAULT_LIMITS: PlanLimits = {
  events_per_month: 1,
  participants: 50,
  emails_per_month: 20,
};

/** Full Enterprise feature set for FYP demo accounts (matches seeded enterprise plan). */
export const ENTERPRISE_ENTITLEMENTS: EntitlementFlags = {
  qr_checkin: true,
  ai_content: true,
  email_automation: true,
  custom_templates: true,
  analytics: true,
};

export const ENTERPRISE_LIMITS: PlanLimits = {
  events_per_month: null,
  participants: 5000,
  emails_per_month: null,
};

export function enterpriseDemoSnapshot(): UserPlanSnapshot {
  return {
    planCode: "enterprise",
    entitlements: { ...ENTERPRISE_ENTITLEMENTS },
    limits: { ...ENTERPRISE_LIMITS },
    subscriptionStatus: "active",
    source: "subscription",
  };
}

export function freePlanSnapshot(): UserPlanSnapshot {
  return {
    planCode: "free",
    entitlements: { ...FREE_DEFAULT_ENTITLEMENTS },
    limits: { ...FREE_DEFAULT_LIMITS },
    subscriptionStatus: null,
    source: "free_default",
  };
}

export function hasEntitlement(
  snapshot: UserPlanSnapshot,
  flag: keyof EntitlementFlags
): boolean {
  return snapshot.entitlements[flag] === true;
}

/** Parse a row from get_user_plan_entitlements / future admin APIs. */
export function snapshotFromRpcRow(row: {
  plan_code?: string | null;
  entitlements?: Record<string, unknown> | null;
  limits?: Record<string, unknown> | null;
  subscription_status?: string | null;
  is_demo?: boolean | null;
} | null): UserPlanSnapshot {
  if (!row?.plan_code) {
    return { ...freePlanSnapshot(), source: "unavailable" };
  }

  const rawCode = row.plan_code as PlanCode;
  const code: PlanCode =
    rawCode === "basic" || rawCode === "pro" || rawCode === "enterprise" || rawCode === "free"
      ? rawCode
      : "free";
  const ent = row.entitlements ?? {};
  const lim = row.limits ?? {};

  return {
    planCode: code,
    entitlements: {
      qr_checkin: Boolean(ent.qr_checkin),
      ai_content: Boolean(ent.ai_content),
      email_automation: Boolean(ent.email_automation),
      custom_templates: Boolean(ent.custom_templates),
      analytics: Boolean(ent.analytics),
    },
    limits: {
      events_per_month:
        lim.events_per_month === null || lim.events_per_month === undefined
          ? null
          : Number(lim.events_per_month),
      participants:
        lim.participants === null || lim.participants === undefined
          ? null
          : Number(lim.participants),
      emails_per_month:
        lim.emails_per_month === null || lim.emails_per_month === undefined
          ? null
          : Number(lim.emails_per_month),
    },
    subscriptionStatus: row.subscription_status ?? null,
    source: "subscription",
  };
}
