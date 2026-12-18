/**
 * Pure billing/entitlement guards mirrored by migrations 005/006.
 * Kept client-side for regression tests; DB remains source of truth.
 */

export const CANONICAL_PLAN_LIMIT_KEYS = [
  "events_per_month",
  "participants",
  "emails_per_month",
] as const;

export type CanonicalPlanLimitKey = (typeof CANONICAL_PLAN_LIMIT_KEYS)[number];

export function isCanonicalPlanLimitKey(key: string): key is CanonicalPlanLimitKey {
  return (CANONICAL_PLAN_LIMIT_KEYS as readonly string[]).includes(key);
}

export function readPlanLimit(
  limits: Record<string, unknown> | null | undefined,
  key: string
): number | null {
  if (!isCanonicalPlanLimitKey(key)) {
    throw new Error(`Invalid plan limit key: ${key}`);
  }
  if (!limits || !(key in limits)) return null;
  const raw = limits[key];
  if (raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Payment must be succeeded + verified before activation. */
export function isPaymentEligibleForActivation(payment: {
  status: string;
  verified_at?: string | null;
  subscription_id?: string | null;
}): { ok: true } | { ok: false; reason: string } {
  if (payment.subscription_id) {
    return { ok: true }; // already activated — idempotent retry
  }
  if (payment.status !== "succeeded") {
    return { ok: false, reason: `unverified_status:${payment.status}` };
  }
  if (!payment.verified_at) {
    return { ok: false, reason: "missing_verified_at" };
  }
  return { ok: true };
}

export type PaymentIdentity = {
  user_id: string | null;
  plan_id: string | null;
  amount: number;
  currency: string;
  is_sandbox?: boolean | null;
};

/** Same provider_reference may only link payments with identical identity. */
export function providerReferencesMatchIdentity(
  a: PaymentIdentity,
  b: PaymentIdentity
): boolean {
  return (
    a.user_id === b.user_id &&
    a.plan_id === b.plan_id &&
    Number(a.amount) === Number(b.amount) &&
    a.currency === b.currency &&
    Boolean(a.is_sandbox) === Boolean(b.is_sandbox)
  );
}

/**
 * New verified renewal extends from max(existingEnd, now) + 30d.
 * Retries of an already-linked payment must not call this.
 */
export function nextRenewalPeriodEnd(
  existingPeriodEnd: Date | null,
  now: Date = new Date()
): Date {
  const base =
    existingPeriodEnd && existingPeriodEnd.getTime() > now.getTime()
      ? existingPeriodEnd
      : now;
  return new Date(base.getTime() + 30 * 24 * 60 * 60 * 1000);
}

/**
 * Legacy unlimited access ends permanently once any non-demo subscription exists,
 * even if the profile flag was not cleared.
 */
export function hasPermanentLegacyAccess(opts: {
  legacyFlag: boolean;
  hadNonDemoSubscription: boolean;
}): boolean {
  return opts.legacyFlag === true && opts.hadNonDemoSubscription === false;
}

export function parseWebhookClaim(data: unknown): {
  status: string;
  leaseToken: string | null;
} {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    const status = String(obj.status ?? "");
    const leaseToken =
      typeof obj.lease_token === "string"
        ? obj.lease_token
        : obj.lease_token != null
          ? String(obj.lease_token)
          : null;
    return { status, leaseToken };
  }
  return { status: String(data ?? ""), leaseToken: null };
}

/** Expired worker must not complete/fail without matching lease token. */
export function canCompleteWebhookLease(opts: {
  workerToken: string | null | undefined;
  currentToken: string | null | undefined;
  status: string;
}): boolean {
  if (opts.status !== "processing") return false;
  if (!opts.workerToken || !opts.currentToken) return false;
  return opts.workerToken === opts.currentToken;
}
