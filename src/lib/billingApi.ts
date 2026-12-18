import { supabase } from "@/lib/supabase";
import type { PlanCode } from "@/lib/entitlements";
import { displayNameForPlanCode } from "@/lib/plans";

function invokeErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const msg = String((error as { message: string }).message) || fallback;
    // supabase-js wraps non-2xx as "Edge Function returned a non-2xx status code"
    if (/non-2xx/i.test(msg)) return fallback;
    return msg;
  }
  return fallback;
}

/** Prefer JSON error body from Edge Function responses over generic invoke errors. */
async function readFunctionErrorBody(error: unknown): Promise<Record<string, unknown> | null> {
  if (!error || typeof error !== "object") return null;
  const ctx = (error as { context?: Response }).context;
  if (!ctx || typeof ctx.json !== "function") return null;
  try {
    const cloned = typeof ctx.clone === "function" ? ctx.clone() : ctx;
    const body = await cloned.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export type BillingStatus = {
  planCode: PlanCode | null;
  planName: string | null;
  status: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  isDemo: boolean;
  isSandbox: boolean;
  isLifetime: boolean;
  billedPriceMonthly: number | null;
  currency: string;
  legacyAccess: boolean;
  needsOnboarding: boolean;
  entitlements?: Record<string, boolean>;
  limits?: Record<string, number | null>;
  payments?: Array<Record<string, unknown>>;
};

function mapBillingStatus(raw: Record<string, unknown>): BillingStatus {
  if (raw.isDemo === true) {
    const sub = raw.subscription as Record<string, unknown> | undefined;
    return {
      planCode: "enterprise",
      planName: "Enterprise",
      status: "active",
      currentPeriodStart: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      isDemo: true,
      isSandbox: false,
      isLifetime: true,
      billedPriceMonthly: null,
      currency: "PKR",
      legacyAccess: false,
      needsOnboarding: false,
      entitlements: ((raw.entitlements as { plan?: { entitlements?: Record<string, boolean> } })
        ?.plan?.entitlements) as Record<string, boolean> | undefined,
      payments: [],
    };
  }

  const sub = raw.subscription as Record<string, unknown> | null;
  const planRel = sub?.subscription_plans as
    | Record<string, unknown>
    | Record<string, unknown>[]
    | null
    | undefined;
  const plan = Array.isArray(planRel) ? planRel[0] : planRel;
  const code = (plan?.code as string) || null;
  const periodEnd = (sub?.current_period_end as string | null) ?? null;

  return {
    planCode: (code as PlanCode) || null,
    planName: code
      ? displayNameForPlanCode(code, (plan?.name as string) || null)
      : null,
    status: (sub?.status as string) || null,
    currentPeriodStart: (sub?.current_period_start as string | null) ?? null,
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: sub?.cancel_at_period_end === true,
    isDemo: sub?.is_demo === true,
    isSandbox: sub?.is_sandbox === true,
    isLifetime: periodEnd == null && sub?.status === "active",
    billedPriceMonthly:
      sub?.billed_price_monthly != null
        ? Number(sub.billed_price_monthly)
        : plan?.price_monthly != null
          ? Number(plan.price_monthly)
          : null,
    currency: (plan?.currency as string) || "PKR",
    legacyAccess: false,
    needsOnboarding: !sub,
    entitlements: (plan?.entitlements as Record<string, boolean>) || undefined,
    limits: (plan?.limits as Record<string, number | null>) || undefined,
    payments: (raw.payments as Array<Record<string, unknown>>) || [],
  };
}

export async function fetchBillingStatus(): Promise<{
  status: BillingStatus | null;
  error: string | null;
}> {
  const { data, error } = await supabase.functions.invoke("billing", {
    body: { action: "get_status" },
  });
  if (error) {
    return { status: null, error: invokeErrorMessage(error, "Billing request failed") };
  }
  if (!data?.success) {
    return { status: null, error: data?.error ?? "Billing request failed" };
  }
  return { status: mapBillingStatus(data as Record<string, unknown>), error: null };
}

export async function activateBasicPlan(): Promise<{
  success: boolean;
  error: string | null;
  notConfigured?: boolean;
}> {
  const { data, error } = await supabase.functions.invoke("activate-basic", {
    body: {},
  });
  if (error) {
    return { success: false, error: invokeErrorMessage(error, "Activation failed") };
  }
  if (!data?.success) {
    return {
      success: false,
      error: data?.error ?? "Activation failed",
      notConfigured: data?.notConfigured === true,
    };
  }
  return { success: true, error: null };
}

export async function startSafepayCheckout(opts: {
  planCode: "pro" | "enterprise";
  redirectUrl: string;
  cancelUrl: string;
}): Promise<{
  checkoutUrl: string | null;
  error: string | null;
  notConfigured?: boolean;
  isSandbox?: boolean;
  raw?: Record<string, unknown>;
}> {
  const { data, error } = await supabase.functions.invoke("create-payment", {
    body: {
      planCode: opts.planCode,
      redirectUrl: opts.redirectUrl,
      cancelUrl: opts.cancelUrl,
    },
  });

  // On non-2xx, supabase-js may put JSON in error.context and leave data null.
  const errorBody = error ? await readFunctionErrorBody(error) : null;
  const payload = (data && typeof data === "object" ? data : errorBody) as
    | Record<string, unknown>
    | null;

  if (payload?.notConfigured) {
    return {
      checkoutUrl: null,
      error:
        (typeof payload.error === "string" && payload.error) ||
        "Payment gateway is not configured yet.",
      notConfigured: true,
      raw: payload,
    };
  }

  if (payload?.success && typeof payload.checkoutUrl === "string" && payload.checkoutUrl) {
    return {
      checkoutUrl: payload.checkoutUrl,
      error: null,
      isSandbox: payload.isSandbox === true,
      raw: payload,
    };
  }

  if (payload && typeof payload.error === "string" && payload.error.trim()) {
    return {
      checkoutUrl: null,
      error: payload.error,
      raw: payload,
    };
  }

  if (error) {
    return {
      checkoutUrl: null,
      error: invokeErrorMessage(error, "Could not start secure checkout."),
    };
  }

  return {
    checkoutUrl: null,
    error: "Could not start secure checkout.",
    raw: payload ?? undefined,
  };
}

export async function verifySafepayPayment(tracker: string): Promise<{
  status: "succeeded" | "pending" | "failed" | "unknown";
  activated: boolean;
  error: string | null;
}> {
  const { data, error } = await supabase.functions.invoke("billing", {
    body: { action: "verify_payment", tracker },
  });
  if (error) {
    return { status: "unknown", activated: false, error: invokeErrorMessage(error, "Verify failed") };
  }
  if (data?.success) {
    const activated = Boolean(data.subscriptionId || data.verified || data.alreadyVerified);
    return { status: "succeeded", activated, error: null };
  }
  if (typeof data?.trackerState === "string" || data?.error?.includes?.("not completed")) {
    return { status: "pending", activated: false, error: data?.error ?? null };
  }
  return {
    status: "failed",
    activated: false,
    error: data?.error ?? "Verification failed",
  };
}

export async function cancelOwnSubscription(): Promise<{
  success: boolean;
  error: string | null;
}> {
  const { data, error } = await supabase.functions.invoke("billing", {
    body: { action: "cancel_subscription" },
  });
  if (error) {
    return { success: false, error: invokeErrorMessage(error, "Cancel failed") };
  }
  if (!data?.success) {
    return { success: false, error: data?.error ?? "Cancel failed" };
  }
  return { success: true, error: null };
}

export async function listOwnPayments(): Promise<{
  payments: Array<Record<string, unknown>>;
  error: string | null;
}> {
  const { data, error } = await supabase.functions.invoke("billing", {
    body: { action: "list_payments" },
  });
  if (error) {
    return { payments: [], error: invokeErrorMessage(error, "Failed to load payments") };
  }
  if (!data?.success) {
    return { payments: [], error: data?.error ?? "Failed to load payments" };
  }
  return { payments: (data.payments as Array<Record<string, unknown>>) ?? [], error: null };
}
