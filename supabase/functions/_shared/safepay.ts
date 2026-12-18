import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  buildHostedCheckoutUrl,
  buildPaymentSessionMetadata,
  describeEnvPresence,
  extractPassportToken,
  extractSafepayStatusErrors,
  extractTrackerToken,
  formatSafeCheckoutLog,
  resolvePublicKeyFromEnv,
  toMinorUnits as toMinorUnitsPure,
  userSafeCheckoutMessage,
  type EnvPresence,
} from "./safepayCheckoutGuards.ts";

export type SafepayEnvironment = "sandbox" | "production";

export type SafepayConfig =
  | { configured: false; notConfigured: true; env: EnvPresence }
  | {
      configured: true;
      environment: SafepayEnvironment;
      apiBase: string;
      checkoutBase: string;
      publicKey: string;
      secretKey: string;
      webhookSecret: string;
      intent: string;
      env: EnvPresence;
    };

export class SafepayProviderError extends Error {
  readonly step: "session" | "passport" | "config" | "unknown";
  readonly httpStatus?: number;
  readonly detail?: string;
  readonly clientStatus: number;

  constructor(opts: {
    step: "session" | "passport" | "config" | "unknown";
    httpStatus?: number;
    detail?: string;
    clientStatus?: number;
  }) {
    super(
      userSafeCheckoutMessage({
        step: opts.step,
        httpStatus: opts.httpStatus,
        detail: opts.detail,
      })
    );
    this.name = "SafepayProviderError";
    this.step = opts.step;
    this.httpStatus = opts.httpStatus;
    this.detail = opts.detail;
    this.clientStatus =
      opts.clientStatus ??
      (opts.httpStatus === 401 || opts.httpStatus === 403
        ? 502
        : opts.httpStatus != null && opts.httpStatus >= 500
          ? 502
          : 502);
  }
}

function logCheckout(
  level: "info" | "warn" | "error",
  msg: string,
  extra?: Parameters<typeof formatSafeCheckoutLog>[0] extends infer T
    ? Omit<T & object, "level" | "msg">
    : never
): void {
  const line = formatSafeCheckoutLog({ level, msg, ...extra });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function getEnvConfig(): SafepayConfig {
  const publicKey = resolvePublicKeyFromEnv({
    SAFEPAY_PUBLIC_KEY: Deno.env.get("SAFEPAY_PUBLIC_KEY") ?? undefined,
    SAFEPAY_API_KEY: Deno.env.get("SAFEPAY_API_KEY") ?? undefined,
  });
  const secretKey = Deno.env.get("SAFEPAY_SECRET_KEY")?.trim() ?? "";
  const webhookSecret = Deno.env.get("SAFEPAY_WEBHOOK_SECRET")?.trim() ?? "";
  const envRaw = (Deno.env.get("SAFEPAY_ENVIRONMENT") ?? "sandbox").trim().toLowerCase();
  const environment: SafepayEnvironment = envRaw === "production" ? "production" : "sandbox";
  const intent = (Deno.env.get("SAFEPAY_INTENT") ?? "CYBERSOURCE").trim() || "CYBERSOURCE";

  const env = describeEnvPresence({
    publicKey,
    secretKey,
    webhookSecret,
    environment,
    intent,
  });

  if (!publicKey || !secretKey) {
    return { configured: false, notConfigured: true, env };
  }

  const apiBase =
    environment === "production" ? "https://api.getsafepay.com" : "https://sandbox.api.getsafepay.com";
  // Hosted checkout: sandbox shares API host; production uses getsafepay.com (official SDK).
  const checkoutBase =
    environment === "production" ? "https://getsafepay.com" : "https://sandbox.api.getsafepay.com";

  return {
    configured: true,
    environment,
    apiBase,
    checkoutBase,
    publicKey,
    secretKey,
    webhookSecret,
    intent,
    env,
  };
}

export function toMinorUnits(amountMajor: number): number {
  return toMinorUnitsPure(amountMajor);
}

function pickString(obj: Record<string, unknown> | undefined, ...keys: string[]): string {
  if (!obj) return "";
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

export type PaymentSessionResult = {
  tracker: string;
  session: unknown;
};

export async function createPaymentSession(
  config: Extract<SafepayConfig, { configured: true }>,
  params: {
    orderId: string;
    userId: string;
    planCode: string;
    amountMinor: number;
    currency?: string;
  }
): Promise<PaymentSessionResult> {
  const url = `${config.apiBase}/order/payments/v3/`;
  const currency = (params.currency ?? "PKR").toUpperCase();
  const body = {
    merchant_api_key: config.publicKey,
    intent: config.intent,
    mode: "payment",
    // Official Express Checkout examples include entry_mode=raw for hosted checkout.
    entry_mode: "raw",
    currency,
    amount: Math.trunc(params.amountMinor),
    include_fees: false,
    // Only official metadata keys — local payments row maps user/plan via basket_id + tracker.
    metadata: buildPaymentSessionMetadata(params.orderId),
  };

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-SFPY-MERCHANT-SECRET": config.secretKey,
      },
      body: JSON.stringify(body),
    });
  } catch (netErr) {
    logCheckout("error", "safepay_session_network_error", {
      step: "session",
      environment: config.environment,
      currency,
      amountMinor: params.amountMinor,
      detail: netErr instanceof Error ? netErr.message.slice(0, 120) : "network_error",
      env: config.env,
    });
    throw new SafepayProviderError({
      step: "session",
      detail: "network error reaching Safepay",
    });
  }

  const session = await res.json().catch(() => ({}));
  const detail = extractSafepayStatusErrors(session);

  if (!res.ok) {
    logCheckout("error", "safepay_session_http_error", {
      step: "session",
      httpStatus: res.status,
      environment: config.environment,
      currency,
      amountMinor: params.amountMinor,
      detail,
      env: config.env,
    });
    throw new SafepayProviderError({
      step: "session",
      httpStatus: res.status,
      detail: detail || undefined,
    });
  }

  const tracker = extractTrackerToken(session);
  if (!tracker) {
    logCheckout("error", "safepay_session_missing_tracker", {
      step: "session",
      httpStatus: res.status,
      environment: config.environment,
      currency,
      amountMinor: params.amountMinor,
      detail: detail || "missing tracker.token",
      env: config.env,
    });
    throw new SafepayProviderError({
      step: "session",
      httpStatus: res.status,
      detail: detail || "missing tracker token in response",
    });
  }

  logCheckout("info", "safepay_session_created", {
    step: "session",
    httpStatus: res.status,
    environment: config.environment,
    currency,
    amountMinor: params.amountMinor,
    hasTracker: true,
  });

  return { tracker, session };
}

export type PassportTokenResult = {
  tbt: string;
  raw: unknown;
};

export async function createPassportToken(
  config: Extract<SafepayConfig, { configured: true }>,
  _tracker?: string
): Promise<PassportTokenResult> {
  const url = `${config.apiBase}/client/passport/v1/token`;

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-SFPY-MERCHANT-SECRET": config.secretKey,
      },
      body: JSON.stringify({}),
    });
  } catch (netErr) {
    logCheckout("error", "safepay_passport_network_error", {
      step: "passport",
      environment: config.environment,
      detail: netErr instanceof Error ? netErr.message.slice(0, 120) : "network_error",
      env: config.env,
    });
    throw new SafepayProviderError({
      step: "passport",
      detail: "network error reaching Safepay",
    });
  }

  const raw = await res.json().catch(() => ({}));
  const detail = extractSafepayStatusErrors(raw);

  if (!res.ok) {
    logCheckout("error", "safepay_passport_http_error", {
      step: "passport",
      httpStatus: res.status,
      environment: config.environment,
      detail,
      env: config.env,
    });
    throw new SafepayProviderError({
      step: "passport",
      httpStatus: res.status,
      detail: detail || undefined,
    });
  }

  const tbt = extractPassportToken(raw);
  if (!tbt) {
    logCheckout("error", "safepay_passport_missing_tbt", {
      step: "passport",
      httpStatus: res.status,
      environment: config.environment,
      detail: detail || "missing passport data token",
      env: config.env,
    });
    throw new SafepayProviderError({
      step: "passport",
      httpStatus: res.status,
      detail: detail || "missing passport token in response",
    });
  }

  logCheckout("info", "safepay_passport_created", {
    step: "passport",
    httpStatus: res.status,
    environment: config.environment,
    hasTbt: true,
  });

  return { tbt, raw };
}

export function buildCheckoutUrl(params: {
  checkoutBase: string;
  environment: SafepayEnvironment;
  tracker: string;
  tbt: string;
  redirectUrl: string;
  cancelUrl: string;
  orderId?: string;
}): string {
  return buildHostedCheckoutUrl(params);
}

export type TrackerStatus = {
  ended: boolean;
  raw: unknown;
  state?: string;
};

export async function fetchPaymentTracker(
  config: Extract<SafepayConfig, { configured: true }>,
  tracker: string
): Promise<TrackerStatus> {
  const url = `${config.apiBase}/reporter/api/v1/payments/${encodeURIComponent(tracker)}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "X-SFPY-MERCHANT-SECRET": config.secretKey,
    },
  });

  const raw = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error("Could not fetch payment tracker status");
  }

  const text = JSON.stringify(raw).toUpperCase();
  const state =
    pickString(raw as Record<string, unknown>, "state", "status") ||
    (raw && typeof raw === "object" && (raw as Record<string, unknown>).data
      ? pickString((raw as Record<string, unknown>).data as Record<string, unknown>, "state", "status")
      : "");

  const ended = text.includes("TRACKER_ENDED") || state.toUpperCase() === "TRACKER_ENDED";
  return { ended, raw, state: state || undefined };
}

function timingSafeEqualHex(a: string, b: string): boolean {
  const aa = a.trim().toLowerCase();
  const bb = b.trim().toLowerCase();
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) {
    diff |= aa.charCodeAt(i) ^ bb.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha512Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * X-SFPY-SIGNATURE: HMAC-SHA512 hex of the exact raw request body (Payments 2.0).
 * Do not parse+re-serialize — key order / whitespace must match what Safepay signed.
 */
export async function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string
): Promise<boolean> {
  if (!signatureHeader?.trim() || !webhookSecret.trim()) return false;
  // Strip optional algorithm prefixes if present (e.g. "sha512=...")
  const provided = signatureHeader.trim().replace(/^sha512=/i, "");
  const expected = await hmacSha512Hex(webhookSecret, rawBody);
  if (timingSafeEqualHex(expected, provided)) return true;

  // Legacy fallback: some older emitters signed JSON.stringify(parsed).
  // Keep as secondary only so valid v2 raw-body signatures still win first.
  try {
    const parsed = JSON.parse(rawBody);
    const canonical = JSON.stringify(parsed);
    if (canonical !== rawBody) {
      const legacyExpected = await hmacSha512Hex(webhookSecret, canonical);
      return timingSafeEqualHex(legacyExpected, provided);
    }
  } catch {
    /* ignore */
  }
  return false;
}

export type PaymentRow = {
  id: string;
  user_id: string | null;
  plan_id: string | null;
  amount: number;
  status: string;
  subscription_id?: string | null;
  is_sandbox?: boolean | null;
  raw_payload?: Record<string, unknown> | null;
};

function paymentIsSandbox(payment: PaymentRow): boolean {
  if (payment.is_sandbox === true) return true;
  const rp = payment.raw_payload;
  return rp?.is_sandbox === true || rp?.environment === "sandbox";
}

/**
 * After a verified sandbox payment, authorize that organizer for sandbox entitlements.
 * Not a global bypass — only the paying user; production (non-sandbox) unchanged.
 */
export async function authorizeSandboxBillingAfterVerifiedPayment(
  supabaseAdmin: SupabaseClient,
  userId: string
): Promise<void> {
  if (!userId) return;

  await supabaseAdmin
    .from("profiles")
    .update({ sandbox_billing_allowed: true })
    .eq("id", userId);

  try {
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
    const existing = (data.user?.app_metadata ?? {}) as Record<string, unknown>;
    if (existing.sandbox_billing_allowed === true) return;
    await supabaseAdmin.auth.admin.updateUserById(userId, {
      app_metadata: {
        ...existing,
        sandbox_billing_allowed: true,
      },
    });
  } catch {
    // Profile flag alone is enough for RPCs; JWT refresh picks up metadata when available.
  }
}

/** One-month paid access; renew by starting checkout again (no Safepay recurring plans). */
export async function activateSubscriptionFromPayment(
  supabaseAdmin: SupabaseClient,
  payment: PaymentRow
): Promise<{ ok: true; subscriptionId: string } | { ok: false; error: string; skipped?: boolean }> {
  if (!payment.id && (!payment.user_id || !payment.plan_id)) {
    return { ok: false, error: "Payment missing id/user/plan" };
  }

  const isSandbox = paymentIsSandbox(payment);

  const finishOk = async (subscriptionId: string) => {
    if (isSandbox && payment.user_id) {
      await authorizeSandboxBillingAfterVerifiedPayment(supabaseAdmin, payment.user_id);
    }
    return { ok: true as const, subscriptionId };
  };

  if (payment.subscription_id) {
    return finishOk(payment.subscription_id);
  }

  // Idempotent path: DB locks payment row and activates once by payment id / provider_reference
  if (payment.id) {
    const { data: subId, error } = await supabaseAdmin.rpc("activate_verified_payment", {
      p_payment_id: payment.id,
    });
    if (!error && typeof subId === "string" && subId) {
      return finishOk(subId);
    }
    // RPC exists but rejected/failed — do not fall through to ad-hoc inserts (fake revenue risk)
    if (error) {
      const msg = error.message || "activate_verified_payment failed";
      // Missing function → allow legacy fallback below; other errors are hard failures
      if (!/could not find|does not exist|PGRST202/i.test(msg)) {
        return { ok: false, error: msg };
      }
    } else if (subId != null) {
      return { ok: false, error: "activate_verified_payment returned empty subscription id" };
    }
  }

  // Fallback only when 005 RPC is not deployed yet
  if (!payment.user_id || !payment.plan_id) {
    return { ok: false, error: "Payment missing user or plan" };
  }

  const start = new Date();
  const periodEnd = new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

  await supabaseAdmin
    .from("subscriptions")
    .update({
      status: "cancelled",
      cancelled_at: start.toISOString(),
      updated_at: start.toISOString(),
    })
    .eq("user_id", payment.user_id)
    .eq("status", "active")
    .eq("is_demo", false);

  const withExtras: Record<string, unknown> = {
    user_id: payment.user_id,
    plan_id: payment.plan_id,
    status: "active",
    current_period_start: start.toISOString(),
    current_period_end: periodEnd,
    is_demo: false,
    is_sandbox: isSandbox,
    billed_price_monthly: payment.amount,
    provider: "safepay",
    updated_at: start.toISOString(),
  };

  let insertRes = await supabaseAdmin.from("subscriptions").insert(withExtras).select("id").single();
  if (insertRes.error) {
    const { is_sandbox: _s, billed_price_monthly: _b, provider: _p, ...baseSub } = withExtras;
    insertRes = await supabaseAdmin.from("subscriptions").insert(baseSub).select("id").single();
  }
  if (insertRes.error || !insertRes.data) {
    return { ok: false, error: "Could not activate subscription" };
  }

  await supabaseAdmin
    .from("payments")
    .update({ subscription_id: insertRes.data.id })
    .eq("id", payment.id);

  return finishOk(insertRes.data.id);
}

export async function markPaymentSucceeded(
  supabaseAdmin: SupabaseClient,
  paymentId: string,
  extra?: { raw_payload?: Record<string, unknown> }
): Promise<void> {
  const patch: Record<string, unknown> = {
    status: "succeeded",
    verified_at: new Date().toISOString(),
  };
  if (extra?.raw_payload) patch.raw_payload = extra.raw_payload;

  await supabaseAdmin.from("payments").update(patch).eq("id", paymentId);
}

export async function userHasSandboxBillingAllowed(
  supabaseAdmin: SupabaseClient,
  userId: string,
  appMetadata: Record<string, unknown> | undefined
): Promise<boolean> {
  if (appMetadata?.sandbox_billing_allowed === true) return true;
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("sandbox_billing_allowed")
    .eq("id", userId)
    .maybeSingle();
  if (error) return false;
  return (data as { sandbox_billing_allowed?: boolean } | null)?.sandbox_billing_allowed === true;
}

export function resolveWebhookEventType(payload: Record<string, unknown>): string {
  const t = payload.type ?? payload.event ?? payload.name;
  if (typeof t === "string") return t;
  const data = payload.data;
  if (data && typeof data === "object" && typeof (data as Record<string, unknown>).type === "string") {
    return (data as Record<string, unknown>).type as string;
  }
  return "";
}

export function resolveWebhookTracker(payload: Record<string, unknown>): string {
  const data = payload.data;
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    const fromData = pickString(d, "tracker", "token", "payment_id");
    if (fromData) return fromData;
    const trackerObj = d.tracker;
    if (trackerObj && typeof trackerObj === "object") {
      return pickString(trackerObj as Record<string, unknown>, "token", "tracker", "id");
    }
  }
  return pickString(payload, "tracker", "token");
}