/**
 * Persist selected plan across auth, verification redirects, and refreshes.
 * Prefer sessionStorage; also mirror into URL ?plan= when navigating.
 */

import type { PlanCode } from "@/lib/entitlements";
import { isBasicPlanCode, isPaidPlanCode } from "@/lib/plans";

const STORAGE_KEY = "creovator_selected_plan";

export type SelectedPlanRef = {
  code: PlanCode;
  name?: string;
};

function normalizeCode(raw: string | null | undefined): PlanCode | null {
  if (!raw) return null;
  const c = raw.trim().toLowerCase();
  if (c === "basic" || c === "free") return "free";
  if (c === "pro") return "pro";
  if (c === "enterprise") return "enterprise";
  return null;
}

export function saveSelectedPlan(code: string, name?: string): void {
  const normalized = normalizeCode(code);
  if (!normalized) return;
  const payload: SelectedPlanRef = { code: normalized, name };
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore quota / private mode */
  }
}

export function clearSelectedPlan(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function readSelectedPlan(): SelectedPlanRef | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SelectedPlanRef;
    const code = normalizeCode(parsed?.code);
    if (!code) return null;
    return { code, name: parsed.name };
  } catch {
    return null;
  }
}

/** Resolve plan from router state, query param, then sessionStorage. */
export function resolveSelectedPlanCode(opts: {
  statePlanCode?: string | null;
  statePlanName?: string | null;
  searchParams?: URLSearchParams | null;
}): PlanCode | null {
  const fromState = normalizeCode(opts.statePlanCode);
  if (fromState) {
    saveSelectedPlan(fromState, opts.statePlanName ?? undefined);
    return fromState;
  }

  const fromName = normalizeCode(opts.statePlanName ?? undefined);
  if (fromName) {
    saveSelectedPlan(fromName, opts.statePlanName ?? undefined);
    return fromName;
  }

  const q = opts.searchParams?.get("plan");
  const fromQuery = normalizeCode(q);
  if (fromQuery) {
    saveSelectedPlan(fromQuery);
    return fromQuery;
  }

  return readSelectedPlan()?.code ?? null;
}

export function paymentPathForPlan(code: PlanCode | null): string {
  if (!code) return "/payment";
  return `/payment?plan=${encodeURIComponent(code === "free" ? "basic" : code)}`;
}

export function authPathForPlan(
  mode: "login" | "signup",
  code: PlanCode | null
): string {
  const base = mode === "signup" ? "/auth?mode=signup" : "/auth";
  if (!code) return base;
  const plan = code === "free" ? "basic" : code;
  return `${base}&plan=${encodeURIComponent(plan)}`;
}

export function planRequiresCheckout(code: PlanCode): boolean {
  return isPaidPlanCode(code);
}

export function planIsBasic(code: PlanCode): boolean {
  return isBasicPlanCode(code);
}
