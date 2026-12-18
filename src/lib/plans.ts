/**
 * Public subscription plan catalog — always loaded from subscription_plans.
 * DB code `free` is displayed as Basic for marketing/checkout compatibility.
 */

import { supabase } from "@/lib/supabase";
import type { PlanCode } from "@/lib/entitlements";

export type SubscriptionPlanRow = {
  id: string;
  code: PlanCode;
  name: string;
  price_monthly: number;
  currency: string;
  features: string[];
  limits: Record<string, number | null>;
  entitlements: Record<string, boolean>;
  is_active: boolean;
  sort_order: number;
};

export type DisplayPlan = {
  id: string;
  code: PlanCode;
  /** Marketing/display name (Free → Basic). */
  name: string;
  priceMonthly: number;
  currency: string;
  period: "/month";
  features: string[];
  limits: Record<string, number | null>;
  entitlements: Record<string, boolean>;
  isActive: boolean;
  highlighted: boolean;
  sortOrder: number;
};

const DISPLAY_NAME_BY_CODE: Record<string, string> = {
  free: "Basic",
  basic: "Basic",
  pro: "Pro",
  enterprise: "Enterprise",
};

/** Landing + checkout show exactly these three (free stored as Basic). */
export const MARKETING_PLAN_CODES: PlanCode[] = ["free", "pro", "enterprise"];

export function displayNameForPlanCode(code: string, dbName?: string | null): string {
  if (code === "free" || code === "basic") return "Basic";
  if (DISPLAY_NAME_BY_CODE[code]) return DISPLAY_NAME_BY_CODE[code];
  return dbName?.trim() || code;
}

export function formatPkr(amount: number): string {
  const n = Number(amount) || 0;
  return `₨${n.toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;
}

export function normalizeFeatures(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((f) => String(f)).filter(Boolean);
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return normalizeFeatures(parsed);
    } catch {
      return raw ? [raw] : [];
    }
  }
  return [];
}

function featuresFromLimitsAndFlags(row: SubscriptionPlanRow): string[] {
  const fromDb = normalizeFeatures(row.features);
  if (fromDb.length > 0) return fromDb;

  const lines: string[] = [];
  const lim = row.limits ?? {};
  const ev = lim.events_per_month;
  const parts = lim.participants;
  const emails = lim.emails_per_month;
  lines.push(ev == null ? "Unlimited Events" : `${ev} Event${ev === 1 ? "" : "s"}/month`);
  lines.push(parts == null ? "Unlimited Participants" : `${parts.toLocaleString()} Participants`);
  lines.push(emails == null ? "Unlimited Emails" : `${emails} Emails/month`);
  const ent = row.entitlements ?? {};
  if (ent.qr_checkin) lines.push("QR Check-in");
  if (ent.email_automation) lines.push("Email Automation");
  if (ent.custom_templates) lines.push("Custom Templates");
  if (ent.analytics) lines.push("Analytics");
  if (ent.ai_content) lines.push("AI Content Generation");
  return lines;
}

export function toDisplayPlan(row: SubscriptionPlanRow): DisplayPlan {
  const code = (row.code === "basic" ? "free" : row.code) as PlanCode;
  return {
    id: row.id,
    code,
    name: displayNameForPlanCode(code, row.name),
    priceMonthly: Number(row.price_monthly) || 0,
    currency: row.currency || "PKR",
    period: "/month",
    features: featuresFromLimitsAndFlags({ ...row, code }),
    limits: row.limits ?? {},
    entitlements: row.entitlements ?? {},
    isActive: row.is_active !== false,
    highlighted: code === "pro",
    sortOrder: row.sort_order ?? 0,
  };
}

export async function fetchActiveSubscriptionPlans(): Promise<{
  plans: DisplayPlan[];
  error: string | null;
}> {
  const { data, error } = await supabase
    .from("subscription_plans")
    .select(
      "id, code, name, price_monthly, currency, features, limits, entitlements, is_active, sort_order"
    )
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (error) {
    return { plans: [], error: error.message };
  }

  const rows = (data ?? []) as SubscriptionPlanRow[];
  const byCode = new Map<string, SubscriptionPlanRow>();
  for (const r of rows) {
    byCode.set(r.code === "basic" ? "free" : r.code, r);
  }

  const plans: DisplayPlan[] = [];
  for (const code of MARKETING_PLAN_CODES) {
    const row = byCode.get(code);
    if (!row) continue;
    plans.push(toDisplayPlan(row));
  }

  if (plans.length === 0) {
    return { plans: [], error: "No active plans are available." };
  }

  return { plans, error: null };
}

export function isPaidPlanCode(code: string): boolean {
  return code === "pro" || code === "enterprise";
}

export function isBasicPlanCode(code: string): boolean {
  return code === "free" || code === "basic";
}
