/**
 * Pure Safepay webhook helpers (no Deno / Supabase imports).
 * Shared by the edge function and Vitest regression tests.
 */

export type ClaimStatus =
  | "claimed"
  | "reclaimed"
  | "already_processed"
  | "busy"
  | "skipped"
  | "unknown";

export type ParsedClaim = {
  status: ClaimStatus;
  leaseToken: string | null;
};

export function normalizeClaimRpcResult(data: unknown): ParsedClaim {
  let value: unknown = data;

  // PostgREST sometimes returns jsonb as a JSON string
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{")) {
      try {
        value = JSON.parse(trimmed);
      } catch {
        /* keep string */
      }
    }
  }

  if (value && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const statusRaw = String(obj.status ?? "").toLowerCase();
    const token =
      typeof obj.lease_token === "string"
        ? obj.lease_token
        : obj.lease_token != null
          ? String(obj.lease_token)
          : null;

    if (statusRaw === "already_processed") {
      return { status: "already_processed", leaseToken: null };
    }
    if (statusRaw === "busy") {
      return { status: "busy", leaseToken: null };
    }
    if (statusRaw === "reclaimed") {
      return { status: "reclaimed", leaseToken: token };
    }
    if (statusRaw === "claimed") {
      return { status: "claimed", leaseToken: token };
    }
    return { status: "unknown", leaseToken: token };
  }

  const legacy = String(value ?? "").toLowerCase();
  if (legacy === "already_processed") {
    return { status: "already_processed", leaseToken: null };
  }
  if (legacy === "busy") return { status: "busy", leaseToken: null };
  if (legacy === "reclaimed") return { status: "reclaimed", leaseToken: null };
  if (legacy === "claimed") return { status: "claimed", leaseToken: null };
  return { status: "skipped", leaseToken: null };
}

/** Safepay v2 event id is `token` (evt_...); fall back to id / hash. */
export function resolveWebhookEventId(
  payload: Record<string, unknown>,
  rawBody: string
): string {
  const candidates = [
    payload.token,
    payload.id,
    payload.event_id,
    payload.request_id,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) return c.trim();
  }
  let hash = 0;
  for (let i = 0; i < rawBody.length; i++) {
    hash = (hash * 31 + rawBody.charCodeAt(i)) >>> 0;
  }
  return `hash-${rawBody.length}-${hash.toString(16)}`;
}

export function resolveWebhookEventType(payload: Record<string, unknown>): string {
  const t = payload.type ?? payload.event ?? payload.name;
  if (typeof t === "string") return t;
  const data = payload.data;
  if (data && typeof data === "object" && typeof (data as Record<string, unknown>).type === "string") {
    return (data as Record<string, unknown>).type as string;
  }
  // Legacy Payments 1.0 style: "payment:created"
  const legacyType = payload.type;
  if (typeof legacyType === "string") return legacyType;
  return "";
}

function pickString(obj: Record<string, unknown> | undefined, ...keys: string[]): string {
  if (!obj) return "";
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "string" && v.trim()) return v.trim();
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
  // Legacy nested notification
  const notification = payload.notification;
  if (notification && typeof notification === "object") {
    const n = notification as Record<string, unknown>;
    const fromNote = pickString(n, "tracker", "token");
    if (fromNote) return fromNote;
  }
  return pickString(payload, "tracker", "token");
}

export function isSuccessEventType(eventType: string): boolean {
  const t = eventType.toLowerCase();
  return (
    t.includes("succeeded") ||
    t.includes("success") ||
    t === "payment.succeeded" ||
    t === "payment:succeeded"
  );
}

export function isFailedEventType(eventType: string): boolean {
  const t = eventType.toLowerCase();
  return (
    t.includes("failed") ||
    t.includes("failure") ||
    t === "payment.failed" ||
    t === "payment:failed"
  );
}

/**
 * Dashboard / API synthetic tests often use placeholder trackers that are not
 * in our payments table. Treat clearly synthetic payloads as non-activating.
 */
export function isSyntheticWebhookEvent(payload: Record<string, unknown>): boolean {
  // Do not treat sandbox livemode=false as synthetic — real sandbox checkouts are valid.
  if (payload.test === true || payload.synthetic === true) {
    return true;
  }
  const meta =
    payload.metadata && typeof payload.metadata === "object"
      ? (payload.metadata as Record<string, unknown>)
      : null;
  if (meta?.test === true || meta?.synthetic === true) return true;

  const data =
    payload.data && typeof payload.data === "object"
      ? (payload.data as Record<string, unknown>)
      : null;
  if (data) {
    if (data.test === true || data.synthetic === true) return true;
    const orderMeta =
      data.metadata && typeof data.metadata === "object"
        ? (data.metadata as Record<string, unknown>)
        : null;
    if (orderMeta?.test === true || orderMeta?.synthetic === true) return true;
    // Safepay dashboard sample often uses AX-09u812312 / example order ids
    const orderId =
      typeof orderMeta?.order_id === "string" ? orderMeta.order_id.toLowerCase() : "";
    if (
      orderId === "ax-09u812312" ||
      orderId.includes("example") ||
      orderId.includes("sample") ||
      orderId.includes("test_order")
    ) {
      return true;
    }
  }

  const tracker = resolveWebhookTracker(payload).toLowerCase();
  if (
    !tracker ||
    tracker.includes("example") ||
    tracker.includes("sample") ||
    tracker === "track_test" ||
    tracker.startsWith("track_test_")
  ) {
    return true;
  }

  return false;
}

/**
 * When no local payment row exists for the tracker:
 * - synthetic / dashboard test → acknowledge (do not activate)
 * - unknown real tracker → also acknowledge without activation (avoid endless 500 retries
 *   for orphaned sandbox tests); real checkouts always insert payment before redirect.
 */
export type MissingPaymentAction = "ack_synthetic" | "ack_unknown" | "retryable_error";

export function decideMissingPaymentAction(opts: {
  synthetic: boolean;
  tracker: string;
}): MissingPaymentAction {
  if (opts.synthetic) return "ack_synthetic";
  if (!opts.tracker.trim()) return "ack_unknown";
  return "ack_unknown";
}

/** Compare Safepay amount (often minor units) to stored major units. */
export function amountsMatch(
  storedMajor: number,
  webhookAmount: number
): boolean {
  const expectedMinor = Math.round(Number(storedMajor) * 100);
  const asMinor =
    webhookAmount >= expectedMinor / 2
      ? Math.round(webhookAmount)
      : Math.round(webhookAmount * 100);
  return asMinor === expectedMinor || Math.abs(asMinor - expectedMinor) <= 1;
}

export type SafeWebhookLog = {
  level: "info" | "warn" | "error";
  msg: string;
  eventId?: string;
  eventType?: string;
  claimStatus?: string;
  hasTracker?: boolean;
  hasLease?: boolean;
  reason?: string;
  durationMs?: number;
};

/** Structured log line — never include secrets, signatures, tokens, or PII. */
export function formatSafeWebhookLog(entry: SafeWebhookLog): string {
  const safe: Record<string, unknown> = {
    level: entry.level,
    msg: entry.msg,
  };
  if (entry.eventId) {
    // Truncate event ids — still useful for correlation without full token dump
    safe.eventIdPrefix = entry.eventId.slice(0, 12);
  }
  if (entry.eventType) safe.eventType = entry.eventType;
  if (entry.claimStatus) safe.claimStatus = entry.claimStatus;
  if (entry.hasTracker !== undefined) safe.hasTracker = entry.hasTracker;
  if (entry.hasLease !== undefined) safe.hasLease = entry.hasLease;
  if (entry.reason) safe.reason = entry.reason;
  if (entry.durationMs !== undefined) safe.durationMs = entry.durationMs;
  return JSON.stringify(safe);
}
