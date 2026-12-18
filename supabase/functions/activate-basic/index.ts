import {
  corsHeaders,
  isBillingBlockedUser,
  jsonResponse,
  requireAuthUser,
} from "../_shared/adminAuth.ts";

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

  if (isBillingBlockedUser(user)) {
    return jsonResponse({ success: false, error: "This account cannot change subscription plans" }, 403);
  }

  try {
    const { data: plan, error: planErr } = await supabaseAdmin
      .from("subscription_plans")
      .select("id, code, name, price_monthly, is_active")
      .eq("code", "free")
      .eq("is_active", true)
      .maybeSingle();

    if (planErr || !plan) {
      return jsonResponse({ success: false, error: "Basic plan not available" }, 503);
    }

    const { data: existing } = await supabaseAdmin
      .from("subscriptions")
      .select("id, plan_id, status, current_period_start, current_period_end, is_demo")
      .eq("user_id", user.id)
      .eq("status", "active")
      .eq("plan_id", plan.id)
      .eq("is_demo", false)
      .maybeSingle();

    if (existing) {
      return jsonResponse({ success: true, subscription: existing, alreadyActive: true });
    }

    const { data: subId, error: transitionErr } = await supabaseAdmin.rpc(
      "transition_user_subscription",
      {
        p_user_id: user.id,
        p_plan_id: plan.id,
        p_period_end: null,
        p_is_demo: false,
        p_is_sandbox: false,
        p_billed_price_monthly: 0,
        p_provider: null,
        p_provider_subscription_id: null,
        p_provider_customer_id: null,
      }
    );

    if (!transitionErr && subId) {
      const { data: sub } = await supabaseAdmin
        .from("subscriptions")
        .select("*")
        .eq("id", subId)
        .maybeSingle();
      return jsonResponse({ success: true, subscription: sub ?? { id: subId } });
    }

    // Fallback before 005 applied
    const now = new Date().toISOString();
    await supabaseAdmin
      .from("subscriptions")
      .update({
        status: "cancelled",
        cancelled_at: now,
        updated_at: now,
      })
      .eq("user_id", user.id)
      .eq("status", "active")
      .eq("is_demo", false);

    const { data: sub, error: subErr } = await supabaseAdmin
      .from("subscriptions")
      .insert({
        user_id: user.id,
        plan_id: plan.id,
        status: "active",
        current_period_start: now,
        current_period_end: null,
        is_demo: false,
        updated_at: now,
      })
      .select("*")
      .single();

    if (subErr || !sub) {
      return jsonResponse({
        success: false,
        error: subErr?.message ?? "Could not activate Basic plan",
      }, 400);
    }

    return jsonResponse({ success: true, subscription: sub });
  } catch {
    return jsonResponse({ success: false, error: "Server error" }, 500);
  }
});
