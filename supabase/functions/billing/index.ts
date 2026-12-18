import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  corsHeaders,
  isBillingBlockedUser,
  jsonResponse,
  requireAuthUser,
} from "../_shared/adminAuth.ts";
import {
  activateSubscriptionFromPayment,
  fetchPaymentTracker,
  getEnvConfig,
  markPaymentSucceeded,
  type PaymentRow,
} from "../_shared/safepay.ts";

function isDemoUser(user: { app_metadata?: Record<string, unknown> }): boolean {
  return user.app_metadata?.is_demo === true;
}

async function getEntitlementsSnapshot(supabaseAdmin: SupabaseClient, userId: string) {
  const v2 = await supabaseAdmin.rpc("get_user_plan_entitlements_v2", {
    p_user_id: userId,
  });
  let row: Record<string, unknown> | null = null;
  if (!v2.error && Array.isArray(v2.data) && v2.data.length > 0) {
    row = v2.data[0] as Record<string, unknown>;
  } else {
    const v1 = await supabaseAdmin.rpc("get_user_plan_entitlements", {
      p_user_id: userId,
    });
    if (!v1.error && Array.isArray(v1.data) && v1.data.length > 0) {
      row = v1.data[0] as Record<string, unknown>;
    }
  }
  if (!row) {
    return { available: false, plan: null };
  }
  return {
    available: true,
    plan: {
      plan_code: row.plan_code,
      entitlements: row.entitlements,
      limits: row.limits,
      subscription_status: row.subscription_status,
      is_demo: row.is_demo,
      is_sandbox: row.is_sandbox,
      current_period_end: row.current_period_end,
      billed_price_monthly: row.billed_price_monthly,
      plan_name: row.plan_name,
    },
  };
}

async function verifyAndActivateByTracker(supabaseAdmin: SupabaseClient, userId: string, tracker: string) {
  const config = getEnvConfig();
  if (!config.configured) {
    return { success: false, notConfigured: true, error: "Payment gateway is not configured" };
  }

  const { data: payment, error } = await supabaseAdmin
    .from("payments")
    .select("id, user_id, plan_id, amount, status, subscription_id, is_sandbox, raw_payload")
    .eq("provider", "safepay")
    .eq("provider_reference", tracker)
    .maybeSingle();

  if (error || !payment) {
    return { success: false, error: "Payment not found" };
  }
  if (payment.user_id !== userId) {
    return { success: false, error: "Forbidden" };
  }

  if (payment.status === "succeeded") {
    const act = await activateSubscriptionFromPayment(supabaseAdmin, payment as PaymentRow);
    return {
      success: true,
      payment,
      subscriptionId: act.ok ? act.subscriptionId : payment.subscription_id,
      alreadyVerified: true,
    };
  }

  if (payment.status !== "pending" && payment.status !== "failed") {
    return { success: false, error: "Payment is not eligible for verification" };
  }

  const trackerStatus = await fetchPaymentTracker(config, tracker);
  if (!trackerStatus.ended) {
    return { success: false, error: "Payment not completed yet", trackerState: trackerStatus.state };
  }

  await markPaymentSucceeded(supabaseAdmin, payment.id, {
    raw_payload: {
      ...(typeof payment.raw_payload === "object" && payment.raw_payload ? payment.raw_payload : {}),
      reporter: trackerStatus.raw,
    },
  });

  // Idempotent activation (safe under concurrent webhook + return verification)
  const refreshed = {
    ...payment,
    status: "succeeded",
    id: payment.id,
  } as PaymentRow;
  const act = await activateSubscriptionFromPayment(supabaseAdmin, refreshed);

  return {
    success: true,
    payment: { ...payment, status: "succeeded" },
    subscriptionId: act.ok ? act.subscriptionId : undefined,
    paymentStatus: act.ok ? "succeeded" : "pending",
    activated: act.ok === true,
    verified: true,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const auth = await requireAuthUser(req);
  if (!auth.ok) return auth.response;

  const { user, supabaseAdmin } = auth;
  const body = await req.json().catch(() => ({}));
  const action = body?.action as string;

  if (isDemoUser(user)) {
    if (action === "get_status") {
      return jsonResponse({
        success: true,
        isDemo: true,
        subscription: {
          status: "active",
          plan: { code: "enterprise", name: "Enterprise" },
          current_period_end: null,
          lifetime: true,
        },
        entitlements: await getEntitlementsSnapshot(supabaseAdmin, user.id),
        payments: [],
        note: "Demo accounts use Enterprise lifetime access; payment actions are disabled.",
      });
    }
    return jsonResponse(
      {
        success: false,
        error: "Payment and subscription actions are not available for demo accounts",
        isDemo: true,
      },
      403
    );
  }

  if (isBillingBlockedUser(user)) {
    return jsonResponse({ success: false, error: "Forbidden" }, 403);
  }

  try {
    if (action === "get_status") {
      const { data: sub } = await supabaseAdmin
        .from("subscriptions")
        .select(
          "id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end, cancelled_at, is_demo, created_at, subscription_plans(code, name, price_monthly, currency, entitlements, limits)"
        )
        .eq("user_id", user.id)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const { data: payments } = await supabaseAdmin
        .from("payments")
        .select(
          "id, plan_id, amount, currency, status, provider, provider_reference, basket_id, is_demo, verified_at, created_at"
        )
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);

      const entitlements = await getEntitlementsSnapshot(supabaseAdmin, user.id);

      return jsonResponse({
        success: true,
        subscription: sub ?? null,
        payments: payments ?? [],
        entitlements,
      });
    }

    if (action === "list_payments") {
      const { data: payments, error } = await supabaseAdmin
        .from("payments")
        .select(
          "id, plan_id, amount, currency, status, provider, provider_reference, basket_id, is_demo, verified_at, created_at"
        )
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(100);

      if (error) {
        return jsonResponse({ success: false, error: "Payments unavailable" }, 503);
      }
      return jsonResponse({ success: true, payments: payments ?? [] });
    }

    if (action === "verify_payment") {
      const tracker = typeof body?.tracker === "string" ? body.tracker.trim() : "";
      if (!tracker) {
        return jsonResponse({ success: false, error: "tracker required" }, 400);
      }
      const result = await verifyAndActivateByTracker(supabaseAdmin, user.id, tracker);
      const status = result.success ? 200 : result.notConfigured ? 200 : 400;
      return jsonResponse(result, status);
    }

    if (action === "cancel_subscription") {
      const atPeriodEnd = body?.cancelAtPeriodEnd !== false;

      const { data: sub, error } = await supabaseAdmin
        .from("subscriptions")
        .select("id, status, is_demo, current_period_end, cancel_at_period_end")
        .eq("user_id", user.id)
        .eq("status", "active")
        .eq("is_demo", false)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error || !sub) {
        return jsonResponse({ success: false, error: "No active subscription to cancel" }, 404);
      }

      if (sub.current_period_end === null) {
        return jsonResponse(
          {
            success: false,
            error: "This subscription has no billing period end (ongoing/lifetime). Use plan change instead.",
          },
          400
        );
      }

      const now = new Date().toISOString();
      if (atPeriodEnd) {
        const { data: updated, error: upErr } = await supabaseAdmin
          .from("subscriptions")
          .update({ cancel_at_period_end: true, updated_at: now })
          .eq("id", sub.id)
          .select("*")
          .single();
        if (upErr) return jsonResponse({ success: false, error: "Could not update subscription" }, 400);
        return jsonResponse({ success: true, subscription: updated, cancelAtPeriodEnd: true });
      }

      const { data: updated, error: upErr } = await supabaseAdmin
        .from("subscriptions")
        .update({
          status: "cancelled",
          cancelled_at: now,
          cancel_at_period_end: false,
          updated_at: now,
        })
        .eq("id", sub.id)
        .select("*")
        .single();

      if (upErr) return jsonResponse({ success: false, error: "Could not cancel subscription" }, 400);
      return jsonResponse({ success: true, subscription: updated, cancelledImmediately: true });
    }

    return jsonResponse({ success: false, error: "Unknown action" }, 400);
  } catch {
    return jsonResponse({ success: false, error: "Server error" }, 500);
  }
});