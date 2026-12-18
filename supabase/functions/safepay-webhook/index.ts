import { corsHeaders, createServiceClient, jsonResponse } from "../_shared/adminAuth.ts";
import {
  activateSubscriptionFromPayment,
  getEnvConfig,
  markPaymentSucceeded,
  verifyWebhookSignature,
  type PaymentRow,
} from "../_shared/safepay.ts";
import {
  amountsMatch,
  decideMissingPaymentAction,
  formatSafeWebhookLog,
  isFailedEventType,
  isSuccessEventType,
  isSyntheticWebhookEvent,
  normalizeClaimRpcResult,
  resolveWebhookEventId,
  resolveWebhookEventType,
  resolveWebhookTracker,
  type ParsedClaim,
} from "../_shared/safepayWebhookGuards.ts";

function logSafe(
  level: "info" | "warn" | "error",
  msg: string,
  extra?: Omit<Parameters<typeof formatSafeWebhookLog>[0], "level" | "msg">
): void {
  const line = formatSafeWebhookLog({ level, msg, ...extra });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

async function claimEvent(
  supabaseAdmin: ReturnType<typeof createServiceClient>,
  eventId: string,
  eventType: string,
  tracker: string,
  payload: Record<string, unknown>
): Promise<ParsedClaim> {
  const { data, error } = await supabaseAdmin.rpc("claim_safepay_webhook_event", {
    p_event_id: eventId,
    p_event_type: eventType || null,
    p_tracker: tracker || null,
    p_payload: payload,
    p_lease_seconds: 120,
  });
  if (error) {
    logSafe("warn", "claim_rpc_unavailable", {
      reason: error.message?.slice(0, 120) || "rpc_error",
      eventId,
      eventType,
    });
    // Table/RPC not applied yet — proceed without durable dedupe
    return { status: "skipped", leaseToken: null };
  }
  return normalizeClaimRpcResult(data);
}

async function completeEvent(
  supabaseAdmin: ReturnType<typeof createServiceClient>,
  eventId: string,
  leaseToken: string | null
): Promise<void> {
  if (!leaseToken) {
    logSafe("warn", "complete_skipped_missing_lease", { eventId, hasLease: false });
    return;
  }
  const { error } = await supabaseAdmin.rpc("complete_safepay_webhook_event", {
    p_event_id: eventId,
    p_lease_token: leaseToken,
  });
  if (error) {
    logSafe("warn", "complete_rpc_failed", {
      eventId,
      hasLease: true,
      reason: error.message?.slice(0, 120) || "rpc_error",
    });
  }
}

async function failEvent(
  supabaseAdmin: ReturnType<typeof createServiceClient>,
  eventId: string,
  message: string,
  leaseToken: string | null
): Promise<void> {
  if (!leaseToken) return;
  const { error } = await supabaseAdmin.rpc("fail_safepay_webhook_event", {
    p_event_id: eventId,
    p_error: message.slice(0, 500),
    p_lease_token: leaseToken,
  });
  if (error) {
    logSafe("warn", "fail_rpc_failed", {
      eventId,
      hasLease: true,
      reason: error.message?.slice(0, 120) || "rpc_error",
    });
  }
}

type ProcessResult =
  | { outcome: "activated" | "already_done" | "marked_failed" | "ignored" }
  | { outcome: "ack_no_payment"; reason: string };

async function processPaymentSuccess(
  supabaseAdmin: ReturnType<typeof createServiceClient>,
  tracker: string,
  payload: Record<string, unknown>,
  synthetic: boolean
): Promise<ProcessResult> {
  const { data: payment, error } = await supabaseAdmin
    .from("payments")
    .select("id, user_id, plan_id, amount, status, subscription_id, is_sandbox, raw_payload, verified_at")
    .eq("provider", "safepay")
    .eq("provider_reference", tracker)
    .maybeSingle();

  if (error) {
    throw new Error(`payment_lookup_failed:${error.message?.slice(0, 80) || "db"}`);
  }

  if (!payment) {
    const action = decideMissingPaymentAction({ synthetic, tracker });
    return {
      outcome: "ack_no_payment",
      reason: action === "ack_synthetic" ? "synthetic_or_test" : "unknown_tracker",
    };
  }

  if (payment.status === "succeeded" && payment.subscription_id) {
    return { outcome: "already_done" };
  }

  if (payment.status === "succeeded" && payment.verified_at) {
    const act = await activateSubscriptionFromPayment(supabaseAdmin, payment as PaymentRow);
    if (!act.ok) throw new Error(act.error);
    return { outcome: "activated" };
  }

  if (payment.status !== "pending" && payment.status !== "failed") {
    throw new Error(`Payment status not eligible: ${payment.status}`);
  }

  const data = payload.data;
  let webhookAmount: number | undefined;
  if (data && typeof data === "object") {
    const amt = (data as Record<string, unknown>).amount;
    if (typeof amt === "number") webhookAmount = amt;
    else if (typeof amt === "string" && amt.trim()) webhookAmount = Number(amt);
  }

  if (webhookAmount !== undefined && Number.isFinite(webhookAmount)) {
    if (!amountsMatch(Number(payment.amount), webhookAmount)) {
      await supabaseAdmin
        .from("payments")
        .update({
          status: "failed",
          raw_payload: {
            ...(typeof payment.raw_payload === "object" && payment.raw_payload
              ? payment.raw_payload
              : {}),
            webhook_mismatch: true,
            webhook_event_type: resolveWebhookEventType(payload),
          },
        })
        .eq("id", payment.id);
      throw new Error("Payment amount mismatch");
    }
  }

  await markPaymentSucceeded(supabaseAdmin, payment.id, {
    raw_payload: {
      ...(typeof payment.raw_payload === "object" && payment.raw_payload ? payment.raw_payload : {}),
      webhook_event_type: resolveWebhookEventType(payload),
      webhook_received_at: new Date().toISOString(),
    },
  });

  const refreshed = {
    ...payment,
    status: "succeeded",
    verified_at: new Date().toISOString(),
  } as PaymentRow;
  const act = await activateSubscriptionFromPayment(supabaseAdmin, refreshed);
  if (!act.ok) throw new Error(act.error);
  return { outcome: "activated" };
}

async function processPaymentFailed(
  supabaseAdmin: ReturnType<typeof createServiceClient>,
  tracker: string,
  payload: Record<string, unknown>,
  synthetic: boolean
): Promise<ProcessResult> {
  const { data: payment, error } = await supabaseAdmin
    .from("payments")
    .select("id, status, raw_payload")
    .eq("provider", "safepay")
    .eq("provider_reference", tracker)
    .maybeSingle();

  if (error) {
    throw new Error(`payment_lookup_failed:${error.message?.slice(0, 80) || "db"}`);
  }

  if (!payment) {
    const action = decideMissingPaymentAction({ synthetic, tracker });
    return {
      outcome: "ack_no_payment",
      reason: action === "ack_synthetic" ? "synthetic_or_test" : "unknown_tracker",
    };
  }

  if (payment.status === "succeeded") return { outcome: "already_done" };
  if (payment.status !== "pending" && payment.status !== "failed") {
    return { outcome: "ignored" };
  }

  await supabaseAdmin
    .from("payments")
    .update({
      status: "failed",
      raw_payload: {
        ...(typeof payment.raw_payload === "object" && payment.raw_payload ? payment.raw_payload : {}),
        webhook_event_type: resolveWebhookEventType(payload),
        webhook_received_at: new Date().toISOString(),
      },
    })
    .eq("id", payment.id);

  return { outcome: "marked_failed" };
}

Deno.serve(async (req) => {
  const started = Date.now();
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ received: true }, 200);
  }

  let eventId = "";
  let leaseToken: string | null = null;
  let eventType = "";
  let claimStatus = "";

  try {
    const config = getEnvConfig();
    const supabaseAdmin = createServiceClient();
    const rawBody = await req.text();
    const signature = req.headers.get("X-SFPY-SIGNATURE") ?? req.headers.get("x-sfpy-signature");

    if (!config.configured || !config.webhookSecret) {
      logSafe("warn", "webhook_not_configured", { durationMs: Date.now() - started });
      return jsonResponse({ received: true, note: "webhook not configured" }, 200);
    }

    const valid = await verifyWebhookSignature(rawBody, signature, config.webhookSecret);
    if (!valid) {
      logSafe("warn", "invalid_signature", { durationMs: Date.now() - started });
      return jsonResponse({ error: "Invalid signature" }, 401);
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      logSafe("warn", "invalid_json", { durationMs: Date.now() - started });
      return jsonResponse({ error: "Invalid JSON" }, 400);
    }

    eventId = resolveWebhookEventId(payload, rawBody);
    eventType = resolveWebhookEventType(payload);
    const tracker = resolveWebhookTracker(payload);
    const synthetic = isSyntheticWebhookEvent(payload);

    const claim = await claimEvent(supabaseAdmin, eventId, eventType, tracker, payload);
    leaseToken = claim.leaseToken;
    claimStatus = claim.status;

    logSafe("info", "webhook_claimed", {
      eventId,
      eventType,
      claimStatus,
      hasTracker: Boolean(tracker),
      hasLease: Boolean(leaseToken),
      reason: synthetic ? "synthetic_candidate" : undefined,
    });

    if (claim.status === "already_processed") {
      return jsonResponse({ received: true, duplicate: true }, 200);
    }
    if (claim.status === "busy") {
      return jsonResponse({ received: true, busy: true, retryable: true }, 409);
    }

    try {
      let result: ProcessResult = { outcome: "ignored" };

      if (tracker && isSuccessEventType(eventType)) {
        result = await processPaymentSuccess(supabaseAdmin, tracker, payload, synthetic);
      } else if (tracker && isFailedEventType(eventType)) {
        result = await processPaymentFailed(supabaseAdmin, tracker, payload, synthetic);
      } else {
        logSafe("info", "event_ignored", {
          eventId,
          eventType,
          hasTracker: Boolean(tracker),
          reason: !tracker ? "missing_tracker" : "unhandled_type",
        });
      }

      if (result.outcome === "ack_no_payment") {
        logSafe("info", "ack_without_activation", {
          eventId,
          eventType,
          claimStatus,
          hasTracker: Boolean(tracker),
          reason: result.reason,
          durationMs: Date.now() - started,
        });
      }

      if (claim.status !== "skipped" && eventId) {
        await completeEvent(supabaseAdmin, eventId, leaseToken);
      }

      return jsonResponse(
        {
          received: true,
          outcome: result.outcome,
          ...(result.outcome === "ack_no_payment" ? { note: result.reason } : {}),
        },
        200
      );
    } catch (procErr) {
      const reason =
        procErr instanceof Error ? procErr.message.slice(0, 160) : "processing_failed";
      logSafe("error", "processing_failed", {
        eventId,
        eventType,
        claimStatus,
        hasTracker: Boolean(tracker),
        hasLease: Boolean(leaseToken),
        reason,
        durationMs: Date.now() - started,
      });

      if (claim.status !== "skipped" && eventId) {
        await failEvent(supabaseAdmin, eventId, reason, leaseToken);
      }

      // Amount mismatch / eligibility are permanent for this delivery — still 500 so
      // Safepay retries briefly; claim is marked failed and reclaimable.
      return jsonResponse({ error: "Processing failed", retryable: true }, 500);
    }
  } catch (outerErr) {
    const reason =
      outerErr instanceof Error ? outerErr.message.slice(0, 160) : "unhandled_webhook_error";
    logSafe("error", "unhandled_webhook_error", {
      eventId: eventId || undefined,
      eventType: eventType || undefined,
      claimStatus: claimStatus || undefined,
      hasLease: Boolean(leaseToken),
      reason,
      durationMs: Date.now() - started,
    });

    if (eventId && leaseToken) {
      try {
        const supabaseAdmin = createServiceClient();
        await failEvent(supabaseAdmin, eventId, reason, leaseToken);
      } catch {
        /* ignore */
      }
    }
    return jsonResponse({ error: "Webhook handler error", retryable: true }, 500);
  }
});
