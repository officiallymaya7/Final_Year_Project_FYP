/**
 * Pure Safepay checkout helpers (no Deno / fetch). Used by edge functions + Vitest.
 */

export type EnvPresence = {
  hasPublicKey: boolean;
  hasSecretKey: boolean;
  hasWebhookSecret: boolean;
  environment: "sandbox" | "production";
  /** Official API keys are typically sec_… */
  publicKeyLooksLikeApiKey: boolean;
  intent: string;
};

export function resolvePublicKeyFromEnv(env: {
  SAFEPAY_PUBLIC_KEY?: string;
  SAFEPAY_API_KEY?: string;
}): string {
  return (env.SAFEPAY_PUBLIC_KEY ?? env.SAFEPAY_API_KEY ?? "").trim();
}

export function describeEnvPresence(opts: {
  publicKey: string;
  secretKey: string;
  webhookSecret: string;
  environment: string;
  intent: string;
}): EnvPresence {
  const envRaw = (opts.environment || "sandbox").trim().toLowerCase();
  return {
    hasPublicKey: Boolean(opts.publicKey),
    hasSecretKey: Boolean(opts.secretKey),
    hasWebhookSecret: Boolean(opts.webhookSecret),
    environment: envRaw === "production" ? "production" : "sandbox",
    publicKeyLooksLikeApiKey: /^sec_/i.test(opts.publicKey),
    intent: (opts.intent || "CYBERSOURCE").trim() || "CYBERSOURCE",
  };
}

/** Strip secrets / long tokens from provider error payloads for logs and clients. */
export function sanitizeProviderErrorDetail(raw: unknown): string {
  if (raw == null) return "";
  let text = "";
  if (typeof raw === "string") {
    text = raw;
  } else if (Array.isArray(raw)) {
    text = raw
      .map((e) => {
        if (typeof e === "string") return e;
        if (e && typeof e === "object") {
          const o = e as Record<string, unknown>;
          return String(o.message ?? o.code ?? o.error ?? JSON.stringify(o));
        }
        return String(e);
      })
      .join("; ");
  } else if (typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    if (Array.isArray(o.errors)) return sanitizeProviderErrorDetail(o.errors);
    text = String(o.message ?? o.error ?? o.code ?? "");
  } else {
    text = String(raw);
  }

  return text
    .replace(/sec_[A-Za-z0-9-]+/gi, "sec_[redacted]")
    .replace(/track_[A-Za-z0-9-]+/gi, "track_[redacted]")
    .replace(/evt_[A-Za-z0-9-]+/gi, "evt_[redacted]")
    .replace(/Bearer\s+[^\s]+/gi, "Bearer [redacted]")
    .replace(/[A-Fa-f0-9]{32,}/g, "[redacted]")
    .slice(0, 240);
}

export function extractSafepayStatusErrors(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const root = body as Record<string, unknown>;
  const status = root.status;
  if (status && typeof status === "object") {
    const s = status as Record<string, unknown>;
    const fromErrors = sanitizeProviderErrorDetail(s.errors);
    if (fromErrors) return fromErrors;
    if (typeof s.message === "string" && s.message.toLowerCase() !== "success") {
      return sanitizeProviderErrorDetail(s.message);
    }
  }
  return sanitizeProviderErrorDetail(root.message ?? root.error ?? "");
}

export function extractTrackerToken(session: unknown): string {
  if (!session || typeof session !== "object") return "";
  const root = session as Record<string, unknown>;

  const pick = (obj: Record<string, unknown> | undefined, ...keys: string[]): string => {
    if (!obj) return "";
    for (const k of keys) {
      const v = obj[k];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
    return "";
  };

  // Unwrapped SDK shape: { tracker: { token } }
  if (root.tracker && typeof root.tracker === "object") {
    const t = pick(root.tracker as Record<string, unknown>, "token", "tracker", "id");
    if (t) return t;
  }

  const nested = root.data;
  if (nested && typeof nested === "object") {
    const d = nested as Record<string, unknown>;
    if (d.tracker && typeof d.tracker === "object") {
      const t = pick(d.tracker as Record<string, unknown>, "token", "tracker", "id");
      if (t) return t;
    }
    const direct = pick(d, "tracker", "token");
    if (direct) return direct;
  }

  return pick(root, "tracker", "token");
}

export function extractPassportToken(raw: unknown): string {
  if (!raw || typeof raw !== "object") {
    return typeof raw === "string" && raw.trim() ? raw.trim() : "";
  }
  const root = raw as Record<string, unknown>;
  if (typeof root.data === "string" && root.data.trim()) return root.data.trim();
  if (root.data && typeof root.data === "object") {
    const d = root.data as Record<string, unknown>;
    const nested = [d.token, d.access_token, d.tbt].find(
      (v) => typeof v === "string" && v.trim()
    );
    if (typeof nested === "string") return nested.trim();
  }
  const top = [root.token, root.access_token, root.tbt].find(
    (v) => typeof v === "string" && v.trim()
  );
  return typeof top === "string" ? top.trim() : "";
}

export function buildHostedCheckoutUrl(params: {
  checkoutBase: string;
  environment: "sandbox" | "production";
  tracker: string;
  tbt: string;
  redirectUrl: string;
  cancelUrl: string;
  orderId?: string;
}): string {
  const base = params.checkoutBase.replace(/\/$/, "");
  // checkoutBase may already end with /embedded
  const embedded = /\/embedded$/i.test(base) ? base : `${base}/embedded`;
  const url = new URL(`${embedded}/`);
  url.searchParams.set("environment", params.environment);
  url.searchParams.set("tracker", params.tracker);
  url.searchParams.set("tbt", params.tbt);
  url.searchParams.set("source", "hosted");
  if (params.orderId) url.searchParams.set("order_id", params.orderId);
  if (params.redirectUrl) url.searchParams.set("redirect_url", params.redirectUrl);
  if (params.cancelUrl) url.searchParams.set("cancel_url", params.cancelUrl);
  return url.toString();
}

export function toMinorUnits(amountMajor: number): number {
  const n = Number(amountMajor);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error("Invalid amount");
  }
  return Math.round(n * 100);
}

/**
 * Safepay Payments 2.0 session metadata.
 * Official Express Checkout requires `source`; `order_id` is the documented custom field.
 * Unsupported keys (e.g. creovator_user, plan_code) cause provider HTTP 500.
 * User/plan mapping stays in local `payments` via basket_id + provider_reference (tracker).
 */
export const SAFEPAY_SESSION_METADATA_KEYS = ["source", "order_id"] as const;

export function buildPaymentSessionMetadata(orderId: string): {
  source: "hosted";
  order_id: string;
} {
  return {
    source: "hosted",
    order_id: orderId,
  };
}

export function assertOnlySupportedSessionMetadata(
  metadata: Record<string, unknown>
): string[] {
  const allowed = new Set<string>(SAFEPAY_SESSION_METADATA_KEYS);
  return Object.keys(metadata).filter((k) => !allowed.has(k));
}

export function userSafeCheckoutMessage(opts: {
  httpStatus?: number;
  detail?: string;
  step: "session" | "passport" | "config" | "unknown";
}): string {
  if (opts.step === "config") {
    return "Payment gateway is not configured yet.";
  }
  if (opts.httpStatus === 401 || opts.httpStatus === 403) {
    return "Safepay rejected the API credentials. Confirm sandbox API key + secret are set for SAFEPAY_PUBLIC_KEY and SAFEPAY_SECRET_KEY.";
  }
  if (opts.httpStatus === 404) {
    return "Safepay endpoint not found. Check SAFEPAY_ENVIRONMENT (sandbox vs production).";
  }
  if (opts.httpStatus != null && opts.httpStatus >= 500) {
    return "Safepay is temporarily unavailable. Please try again shortly.";
  }
  const detail = (opts.detail || "").trim();
  if (detail) {
    return `Could not start Safepay checkout (${opts.step}): ${detail}`;
  }
  if (opts.step === "session") {
    return "Could not create a Safepay payment session. Check plan amount, currency, and API keys.";
  }
  if (opts.step === "passport") {
    return "Could not create a Safepay checkout token. Check SAFEPAY_SECRET_KEY.";
  }
  return "Could not start checkout.";
}

export type SafeCheckoutLog = {
  level: "info" | "warn" | "error";
  msg: string;
  step?: string;
  httpStatus?: number;
  environment?: string;
  currency?: string;
  amountMinor?: number;
  hasTracker?: boolean;
  hasTbt?: boolean;
  detail?: string;
  env?: Partial<EnvPresence>;
  durationMs?: number;
};

export function formatSafeCheckoutLog(entry: SafeCheckoutLog): string {
  const safe: Record<string, unknown> = {
    level: entry.level,
    msg: entry.msg,
  };
  if (entry.step) safe.step = entry.step;
  if (entry.httpStatus != null) safe.httpStatus = entry.httpStatus;
  if (entry.environment) safe.environment = entry.environment;
  if (entry.currency) safe.currency = entry.currency;
  if (entry.amountMinor != null) safe.amountMinor = entry.amountMinor;
  if (entry.hasTracker != null) safe.hasTracker = entry.hasTracker;
  if (entry.hasTbt != null) safe.hasTbt = entry.hasTbt;
  if (entry.detail) safe.detail = sanitizeProviderErrorDetail(entry.detail);
  if (entry.durationMs != null) safe.durationMs = entry.durationMs;
  if (entry.env) {
    safe.env = {
      hasPublicKey: entry.env.hasPublicKey,
      hasSecretKey: entry.env.hasSecretKey,
      hasWebhookSecret: entry.env.hasWebhookSecret,
      environment: entry.env.environment,
      publicKeyLooksLikeApiKey: entry.env.publicKeyLooksLikeApiKey,
      intent: entry.env.intent,
    };
  }
  return JSON.stringify(safe);
}
