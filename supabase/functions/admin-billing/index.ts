import { corsHeaders, jsonResponse, requireSuperAdmin } from "../_shared/adminAuth.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

async function writeAudit(
  supabaseAdmin: SupabaseClient,
  actorId: string,
  action: string,
  targetType: string,
  targetId: string,
  metadata: Record<string, unknown> = {}
) {
  await supabaseAdmin.from("admin_audit_logs").insert({
    actor_id: actorId,
    action,
    target_type: targetType,
    target_id: targetId,
    metadata,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;

  const { supabaseAdmin, user } = auth;

  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action as string;

    if (action === "list_plans") {
      const { data, error } = await supabaseAdmin
        .from("subscription_plans")
        .select(
          "id, code, name, price_monthly, currency, features, limits, entitlements, is_active, sort_order, updated_at"
        )
        .order("sort_order", { ascending: true });
      if (error) {
        return jsonResponse(
          { success: false, error: "Plans table unavailable. Apply production SQL first.", detail: error.message },
          503
        );
      }
      return jsonResponse({ success: true, data: data ?? [] });
    }

    if (action === "update_plan") {
      const id = body?.id as string;
      if (!id) return jsonResponse({ success: false, error: "id required" }, 400);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      for (const key of [
        "name",
        "price_monthly",
        "currency",
        "features",
        "limits",
        "entitlements",
        "is_active",
        "sort_order",
      ]) {
        if (body[key] !== undefined) patch[key] = body[key];
      }
      const { data, error } = await supabaseAdmin
        .from("subscription_plans")
        .update(patch)
        .eq("id", id)
        .select("*")
        .maybeSingle();
      if (error) return jsonResponse({ success: false, error: error.message }, 400);
      await writeAudit(supabaseAdmin, user.id, "plan.update", "subscription_plans", id, patch);
      return jsonResponse({ success: true, data });
    }

    if (action === "list_subscriptions") {
      const page = Math.max(1, Number(body?.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(body?.pageSize) || 20));
      const status = typeof body?.status === "string" ? body.status : "";
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      let q = supabaseAdmin
        .from("subscriptions")
        .select(
          "id, user_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end, cancelled_at, is_demo, is_sandbox, created_at, updated_at, subscription_plans(code, name, price_monthly)",
          { count: "exact" }
        )
        .order("created_at", { ascending: false })
        .range(from, to);
      if (status) q = q.eq("status", status);

      const { data, error, count } = await q;
      if (error) {
        return jsonResponse(
          { success: false, error: "Subscriptions unavailable. Apply production SQL first.", detail: error.message },
          503
        );
      }
      return jsonResponse({ success: true, data: data ?? [], page, pageSize, total: count ?? 0 });
    }

    if (action === "assign_subscription") {
      const userId = body?.userId as string;
      const isDemo = body?.isDemo === true;
      // FYP demo always receives Enterprise with lifetime access (no payment row).
      const planCode = isDemo ? "enterprise" : (body?.planCode as string);
      const days = Math.max(1, Number(body?.days) || 30);
      if (!userId || !planCode) {
        return jsonResponse({ success: false, error: "userId and planCode required" }, 400);
      }

      const { data: plan, error: planErr } = await supabaseAdmin
        .from("subscription_plans")
        .select("id, code")
        .eq("code", planCode)
        .eq("is_active", true)
        .maybeSingle();
      if (planErr || !plan) {
        return jsonResponse({ success: false, error: "Plan not found or inactive" }, 404);
      }

      const { data: targetUser, error: targetErr } = await supabaseAdmin.auth.admin.getUserById(userId);
      if (targetErr || !targetUser.user) {
        return jsonResponse({ success: false, error: "User not found" }, 404);
      }
      const meta = { ...(targetUser.user.app_metadata ?? {}) };
      if (meta.role === "super_admin" || meta.role === "admin") {
        return jsonResponse(
          { success: false, error: "Cannot assign demo/subscription overrides to a Super Admin this way" },
          403
        );
      }

      // Expire prior active subs for this user (non-destructive status update)
      await supabaseAdmin
        .from("subscriptions")
        .update({ status: "cancelled", cancelled_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        .eq("status", "active");

      const start = new Date();
      // Demo: lifetime (null end). Paid/admin assign: finite period. Never insert payments here.
      const periodEnd = isDemo
        ? null
        : new Date(start.getTime() + days * 24 * 60 * 60 * 1000).toISOString();

      const { data: sub, error: subErr } = await supabaseAdmin
        .from("subscriptions")
        .insert({
          user_id: userId,
          plan_id: plan.id,
          status: "active",
          current_period_start: start.toISOString(),
          current_period_end: periodEnd,
          is_demo: isDemo,
        })
        .select("*")
        .single();
      if (subErr) return jsonResponse({ success: false, error: subErr.message }, 400);

      if (isDemo) {
        meta.is_demo = true;
        // Never grant admin via demo path
        delete meta.role;
        await supabaseAdmin.auth.admin.updateUserById(userId, { app_metadata: meta });
        await supabaseAdmin.from("profiles").update({ is_demo: true }).eq("id", userId);
      }

      await writeAudit(supabaseAdmin, user.id, "subscription.assign", "subscriptions", sub.id, {
        userId,
        planCode,
        isDemo,
        lifetime: isDemo,
        days: isDemo ? null : days,
        paymentCreated: false,
      });
      return jsonResponse({ success: true, data: sub });
    }

    if (action === "cancel_subscription") {
      const id = body?.id as string;
      if (!id) return jsonResponse({ success: false, error: "id required" }, 400);
      const { data, error } = await supabaseAdmin
        .from("subscriptions")
        .update({
          status: "cancelled",
          cancelled_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select("*")
        .maybeSingle();
      if (error) return jsonResponse({ success: false, error: error.message }, 400);

      // Demo cancellation must clear stale profile/JWT demo flags so access ends immediately
      if (data?.is_demo === true && data.user_id) {
        await supabaseAdmin.from("profiles").update({ is_demo: false }).eq("id", data.user_id);
        const { data: targetUser } = await supabaseAdmin.auth.admin.getUserById(data.user_id);
        if (targetUser?.user) {
          const meta = { ...(targetUser.user.app_metadata ?? {}) };
          delete meta.is_demo;
          await supabaseAdmin.auth.admin.updateUserById(data.user_id, { app_metadata: meta });
        }
      }

      await writeAudit(supabaseAdmin, user.id, "subscription.cancel", "subscriptions", id, {
        clearedDemoFlags: data?.is_demo === true,
      });
      return jsonResponse({ success: true, data });
    }

    if (action === "list_payments") {
      const page = Math.max(1, Number(body?.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(body?.pageSize) || 20));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      const { data, error, count } = await supabaseAdmin
        .from("payments")
        .select(
          "id, user_id, subscription_id, plan_id, amount, currency, status, provider, provider_reference, is_demo, is_sandbox, verified_at, created_at",
          { count: "exact" }
        )
        .order("created_at", { ascending: false })
        .range(from, to);
      if (error) {
        // Fallback without is_sandbox if migration 005 not applied
        const fallback = await supabaseAdmin
          .from("payments")
          .select(
            "id, user_id, subscription_id, plan_id, amount, currency, status, provider, provider_reference, is_demo, verified_at, created_at",
            { count: "exact" }
          )
          .order("created_at", { ascending: false })
          .range(from, to);
        if (fallback.error) {
          return jsonResponse(
            {
              success: false,
              error: "Payments table unavailable. Apply production SQL first.",
              providerConfigured: false,
              detail: error.message,
            },
            503
          );
        }
        return jsonResponse({
          success: true,
          data: fallback.data ?? [],
          page,
          pageSize,
          total: fallback.count ?? 0,
          providerConfigured: Boolean(Deno.env.get("SAFEPAY_SECRET_KEY")),
          note: "Safepay checkout + webhook functions are available. Apply 005_safepay_billing_and_sandbox.sql for sandbox flags.",
        });
      }
      return jsonResponse({
        success: true,
        data: data ?? [],
        page,
        pageSize,
        total: count ?? 0,
        providerConfigured: Boolean(Deno.env.get("SAFEPAY_SECRET_KEY")),
        note: "Revenue excludes demo and sandbox payments. Activation requires verified webhook or reporter check.",
      });
    }

    if (action === "list_audit") {
      const page = Math.max(1, Number(body?.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(body?.pageSize) || 20));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      const { data, error, count } = await supabaseAdmin
        .from("admin_audit_logs")
        .select("id, actor_id, action, target_type, target_id, metadata, created_at", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(from, to);
      if (error) {
        return jsonResponse(
          { success: false, error: "Audit logs unavailable. Apply production SQL first.", detail: error.message },
          503
        );
      }
      return jsonResponse({ success: true, data: data ?? [], page, pageSize, total: count ?? 0 });
    }

    if (action === "revenue_summary") {
      let payments: Array<{ amount: number; created_at: string; is_demo?: boolean; is_sandbox?: boolean }> | null =
        null;
      const withSandbox = await supabaseAdmin
        .from("payments")
        .select("amount, created_at, plan_id, status, is_demo, is_sandbox, verified_at")
        .eq("status", "succeeded")
        .eq("is_demo", false)
        .eq("is_sandbox", false)
        .not("verified_at", "is", null);
      if (withSandbox.error) {
        const legacy = await supabaseAdmin
          .from("payments")
          .select("amount, created_at, plan_id, status, is_demo, is_sandbox, verified_at, raw_payload")
          .eq("status", "succeeded")
          .eq("is_demo", false)
          .not("verified_at", "is", null);
        if (legacy.error) {
          return jsonResponse({
            success: true,
            available: false,
            totalRevenue: null,
            byMonth: [],
            note: "Payments schema not applied or empty.",
          });
        }
        payments = (legacy.data ?? []).filter((r) => {
          const row = r as {
            is_sandbox?: boolean;
            raw_payload?: { is_sandbox?: boolean; environment?: string } | null;
          };
          if (row.is_sandbox === true) return false;
          if (row.raw_payload?.is_sandbox === true) return false;
          if (row.raw_payload?.environment === "sandbox") return false;
          return true;
        });
      } else {
        payments = withSandbox.data ?? [];
      }
      const rows = payments ?? [];
      const totalRevenue = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
      const byMonthMap = new Map<string, number>();
      for (const r of rows) {
        const key = (r.created_at || "").slice(0, 7);
        if (!key) continue;
        byMonthMap.set(key, (byMonthMap.get(key) || 0) + (Number(r.amount) || 0));
      }
      const byMonth = [...byMonthMap.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([month, amount]) => ({ month, amount }));
      return jsonResponse({ success: true, available: true, totalRevenue, byMonth });
    }

    return jsonResponse({ success: false, error: "Unknown action" }, 400);
  } catch (e) {
    return jsonResponse({ success: false, error: "Server error" }, 500);
  }
});
