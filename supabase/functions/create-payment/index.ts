// Safepay Payments 2.0 hosted checkout for organizer plan upgrades.
//
// Recurring Safepay Subscriptions API is NOT wired (no Safepay plan_id in our DB).
// Each checkout grants ~30 days of verified access; renew by calling create-payment again.
//
// Required Edge secrets (values never logged):
//   SAFEPAY_PUBLIC_KEY  (or SAFEPAY_API_KEY) — merchant API key (typically sec_…)
//   SAFEPAY_SECRET_KEY                       — X-SFPY-MERCHANT-SECRET
//   SAFEPAY_ENVIRONMENT                      — sandbox | production (default sandbox)
//   SAFEPAY_INTENT                           — CYBERSOURCE | MPGS (default CYBERSOURCE)
//   SAFEPAY_WEBHOOK_SECRET                   — used by safepay-webhook (optional here)

import {
  corsHeaders,
  isBillingBlockedUser,
  jsonResponse,
  requireAuthUser,
} from "../_shared/adminAuth.ts";
import {
  buildCheckoutUrl,
  createPassportToken,
  createPaymentSession,
  getEnvConfig,
  SafepayProviderError,
  toMinorUnits,
  userHasSandboxBillingAllowed,
} from "../_shared/safepay.ts";
import { formatSafeCheckoutLog } from "../_shared/safepayCheckoutGuards.ts";

type PlanCode = "pro" | "enterprise";

function logSafe(
  level: "info" | "warn" | "error",
  msg: string,
  extra: Omit<Parameters<typeof formatSafeCheckoutLog>[0], "level" | "msg"> = {}
): void {
  const line = formatSafeCheckoutLog({ level, msg, ...extra });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

Deno.serve(async (req) => {
  const started = Date.now();
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const auth = await requireAuthUser(req);
  if (!auth.ok) return auth.response;

  const { user, supabaseAdmin } = auth;

  if (isBillingBlockedUser(user)) {
    return jsonResponse(
      { success: false, error: "This account cannot purchase a subscription" },
      403
    );
  }

  const config = getEnvConfig();
  if (!config.configured) {
    logSafe("warn", "checkout_not_configured", {
      step: "config",
      env: config.env,
      durationMs: Date.now() - started,
    });
    return jsonResponse({
      success: false,
      notConfigured: true,
      error: "Payment gateway is not configured yet.",
      hint:
        "Set Edge secrets SAFEPAY_PUBLIC_KEY (API key) and SAFEPAY_SECRET_KEY, with SAFEPAY_ENVIRONMENT=sandbox for testing.",
    });
  }

  if (!config.env.publicKeyLooksLikeApiKey) {
    logSafe("warn", "public_key_format_unexpected", {
      step: "config",
      env: config.env,
    });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const planCode = body?.planCode as string;
    const redirectUrl = typeof body?.redirectUrl === "string" ? body.redirectUrl : "";
    const cancelUrl = typeof body?.cancelUrl === "string" ? body.cancelUrl : "";

    if (planCode !== "pro" && planCode !== "enterprise") {
      return jsonResponse({ success: false, error: "planCode must be pro or enterprise" }, 400);
    }

    const { data: plan, error: planErr } = await supabaseAdmin
      .from("subscription_plans")
      .select("id, code, name, price_monthly, currency, is_active")
      .eq("code", planCode)
      .eq("is_active", true)
      .maybeSingle();

    if (planErr || !plan) {
      return jsonResponse({ success: false, error: "Plan not found or inactive" }, 404);
    }

    if (plan.code === "free" || Number(plan.price_monthly) <= 0) {
      return jsonResponse(
        {
          success: false,
          error: "Free/Basic plan does not require payment. Use activate-basic instead.",
        },
        400
      );
    }

    // Sandbox checkout is allowed for integration testing. Paid entitlements from
    // sandbox charges only apply when profiles.sandbox_billing_allowed (or app_metadata) is true.
    const isSandbox = config.environment === "sandbox";
    const sandboxEntitlementsAllowed = isSandbox
      ? await userHasSandboxBillingAllowed(supabaseAdmin, user.id, user.app_metadata)
      : true;

    const amountMajor = Number(plan.price_monthly);
    const currency = String((plan.currency as string) || "PKR").toUpperCase();
    const basketId = `creo-${user.id.slice(0, 8)}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

    const basePayment: Record<string, unknown> = {
      user_id: user.id,
      plan_id: plan.id,
      amount: amountMajor,
      currency,
      status: "pending",
      provider: "safepay",
      basket_id: basketId,
      is_demo: false,
      raw_payload: {
        plan_code: planCode,
        environment: config.environment,
        is_sandbox: isSandbox,
        sandbox_entitlements_allowed: sandboxEntitlementsAllowed,
      },
    };

    let paymentId: string;
    const withSandbox = { ...basePayment, is_sandbox: isSandbox };
    let ins = await supabaseAdmin.from("payments").insert(withSandbox).select("id").single();
    if (ins.error) {
      ins = await supabaseAdmin.from("payments").insert(basePayment).select("id").single();
    }
    if (ins.error || !ins.data) {
      logSafe("error", "payment_row_insert_failed", {
        step: "unknown",
        detail: ins.error?.message?.slice(0, 120) || "insert_failed",
        durationMs: Date.now() - started,
      });
      return jsonResponse({ success: false, error: "Could not create payment record" }, 500);
    }
    paymentId = ins.data.id;

    const amountMinor = toMinorUnits(amountMajor);
    logSafe("info", "checkout_start", {
      step: "session",
      environment: config.environment,
      currency,
      amountMinor,
      env: config.env,
    });

    const { tracker } = await createPaymentSession(config, {
      orderId: basketId,
      userId: user.id,
      planCode: planCode as PlanCode,
      amountMinor,
      currency,
    });

    const { tbt } = await createPassportToken(config, tracker);

    const checkoutUrl = buildCheckoutUrl({
      checkoutBase: config.checkoutBase,
      environment: config.environment,
      tracker,
      tbt,
      redirectUrl,
      cancelUrl,
      orderId: basketId,
    });

    await supabaseAdmin
      .from("payments")
      .update({
        provider_reference: tracker,
        raw_payload: {
          plan_code: planCode,
          environment: config.environment,
          is_sandbox: isSandbox,
          sandbox_entitlements_allowed: sandboxEntitlementsAllowed,
          // Do not persist passport tbt or full provider payloads with secrets
          safepay_session_ok: true,
        },
      })
      .eq("id", paymentId);

    logSafe("info", "checkout_ready", {
      step: "session",
      environment: config.environment,
      currency,
      amountMinor,
      hasTracker: true,
      hasTbt: true,
      durationMs: Date.now() - started,
    });

    return jsonResponse({
      success: true,
      checkoutUrl,
      tracker,
      paymentId,
      environment: config.environment,
      isSandbox,
      sandboxEntitlementsAllowed,
      amount: amountMajor,
      currency,
      planCode,
      note: isSandbox
        ? "Sandbox test mode. Paid feature access requires sandbox_billing_allowed on the organizer."
        : undefined,
    });
  } catch (err) {
    if (err instanceof SafepayProviderError) {
      logSafe("error", "checkout_provider_failed", {
        step: err.step,
        httpStatus: err.httpStatus,
        detail: err.detail,
        environment: config.configured ? config.environment : undefined,
        env: config.env,
        durationMs: Date.now() - started,
      });
      return jsonResponse(
        {
          success: false,
          error: err.message,
          code: `safepay_${err.step}_failed`,
          providerStatus: err.httpStatus ?? null,
          environment: config.configured ? config.environment : null,
        },
        err.clientStatus
      );
    }

    logSafe("error", "checkout_unhandled_error", {
      step: "unknown",
      detail: err instanceof Error ? err.message.slice(0, 160) : "unknown",
      env: config.env,
      durationMs: Date.now() - started,
    });
    return jsonResponse(
      {
        success: false,
        error: "Could not start checkout",
        code: "checkout_unhandled",
      },
      502
    );
  }
});
