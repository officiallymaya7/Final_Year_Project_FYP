import { corsHeaders, jsonResponse, requireSuperAdmin } from "../_shared/adminAuth.ts";

const ACTIVE_DAYS = 30;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;

  const { supabaseAdmin } = auth;

  try {
    const availability = {
      participants: false,
      subscriptions: false,
      payments: false,
      plans: false,
      auditLogs: false,
      accountStatus: false,
    };

    const [managersRes, eventsRes, certificatesRes, emailsRes] = await Promise.all([
      supabaseAdmin.from("profiles").select("id", { count: "exact", head: true }),
      supabaseAdmin.from("events").select("id", { count: "exact", head: true }),
      supabaseAdmin.from("certificates").select("id", { count: "exact", head: true }),
      supabaseAdmin.from("email_logs").select("id", { count: "exact", head: true }),
    ]);

    let totalParticipants: number | null = null;
    const participantsRes = await supabaseAdmin
      .from("participants")
      .select("id", { count: "exact", head: true });
    if (!participantsRes.error) {
      availability.participants = true;
      totalParticipants = participantsRes.count ?? 0;
    }

    // Optional tables — honest unavailable until migrations are approved and applied.
    let activeSubscriptions: number | null = null;
    let mrr: number | null = null;
    let totalRevenue: number | null = null;

    let subsProbe = await supabaseAdmin
      .from("subscriptions")
      .select("id, plan_id, is_demo, is_sandbox, status")
      .eq("status", "active");
    if (subsProbe.error) {
      subsProbe = await supabaseAdmin
        .from("subscriptions")
        .select("id, plan_id, is_demo, status")
        .eq("status", "active");
    }
    if (!subsProbe.error) {
      availability.subscriptions = true;
      const activeRows = subsProbe.data ?? [];
      activeSubscriptions = activeRows.length;

      // MRR excludes demo (FYP) and sandbox — never count test charges as real revenue
      const paidRows = activeRows.filter((r) => {
        const row = r as { is_demo?: boolean; is_sandbox?: boolean };
        if (row.is_demo === true) return false;
        if (row.is_sandbox === true) return false;
        return true;
      });
      const planIds = [...new Set(paidRows.map((r) => r.plan_id).filter(Boolean))];
      if (planIds.length > 0) {
        const { data: plans, error: plansErr } = await supabaseAdmin
          .from("subscription_plans")
          .select("id, price_monthly")
          .in("id", planIds);
        if (!plansErr && plans) {
          const priceById = new Map(plans.map((p) => [p.id, Number(p.price_monthly) || 0]));
          mrr = paidRows.reduce((sum, row) => sum + (priceById.get(row.plan_id) ?? 0), 0);
        }
      } else {
        mrr = 0;
      }
    }

    let paymentsProbe = await supabaseAdmin
      .from("payments")
      .select("amount, is_demo, is_sandbox, raw_payload")
      .eq("status", "succeeded")
      .eq("is_demo", false)
      .eq("is_sandbox", false)
      .not("verified_at", "is", null);
    if (paymentsProbe.error) {
      // Degraded path: still exclude sandbox via column or raw_payload when possible
      paymentsProbe = await supabaseAdmin
        .from("payments")
        .select("amount, is_demo, is_sandbox, raw_payload")
        .eq("status", "succeeded")
        .eq("is_demo", false)
        .not("verified_at", "is", null);
      if (paymentsProbe.error) {
        paymentsProbe = await supabaseAdmin
          .from("payments")
          .select("amount, is_demo, raw_payload")
          .eq("status", "succeeded")
          .eq("is_demo", false)
          .not("verified_at", "is", null);
      }
    }
    if (!paymentsProbe.error) {
      availability.payments = true;
      totalRevenue = (paymentsProbe.data ?? [])
        .filter((row) => {
          const r = row as {
            is_demo?: boolean;
            is_sandbox?: boolean;
            raw_payload?: { is_sandbox?: boolean; environment?: string } | null;
          };
          if (r.is_demo === true) return false;
          if (r.is_sandbox === true) return false;
          if (r.raw_payload?.is_sandbox === true) return false;
          if (r.raw_payload?.environment === "sandbox") return false;
          return true;
        })
        .reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
    }

    // Recent platform activity from real tables only (no fabricated events)
    const recentActivity: Array<{ type: string; summary: string; at: string }> = [];
    const [recentEvents, recentEmails] = await Promise.all([
      supabaseAdmin
        .from("events")
        .select("id, name, created_at")
        .order("created_at", { ascending: false })
        .limit(5),
      supabaseAdmin
        .from("email_logs")
        .select("id, recipient_email, subject, status, created_at")
        .order("created_at", { ascending: false })
        .limit(5),
    ]);
    if (!recentEvents.error) {
      for (const ev of recentEvents.data ?? []) {
        recentActivity.push({
          type: "event",
          summary: `Event created: ${ev.name ?? ev.id}`,
          at: ev.created_at,
        });
      }
    }
    if (!recentEmails.error) {
      for (const em of recentEmails.data ?? []) {
        recentActivity.push({
          type: "email",
          summary: `Email ${em.status}: ${em.subject ?? em.recipient_email}`,
          at: em.created_at,
        });
      }
    }
    recentActivity.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    const recentActivityTrimmed = recentActivity.slice(0, 8);

    const statusProbe = await supabaseAdmin
      .from("profiles")
      .select("account_status")
      .limit(1);
    if (!statusProbe.error) availability.accountStatus = true;

    const plansProbe = await supabaseAdmin.from("subscription_plans").select("id", { count: "exact", head: true });
    if (!plansProbe.error) availability.plans = true;

    const auditProbe = await supabaseAdmin.from("admin_audit_logs").select("id", { count: "exact", head: true });
    if (!auditProbe.error) availability.auditLogs = true;

    // Active organizers: Auth users with last_sign_in within ACTIVE_DAYS (excludes demo).
    let activeOrganizers: number | null = null;
    let activeOrganizersMetric = `Users with last sign-in within ${ACTIVE_DAYS} days (Auth Admin API)`;
    try {
      const since = Date.now() - ACTIVE_DAYS * 24 * 60 * 60 * 1000;
      let page = 1;
      let active = 0;
      for (;;) {
        const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
        if (error) throw error;
        const users = data.users ?? [];
        for (const u of users) {
          if (u.app_metadata?.is_demo === true) continue;
          if (u.app_metadata?.role === "super_admin" || u.app_metadata?.role === "admin") continue;
          if (!u.last_sign_in_at) continue;
          if (new Date(u.last_sign_in_at).getTime() >= since) active += 1;
        }
        if (users.length < 200) break;
        page += 1;
        if (page > 50) break;
      }
      activeOrganizers = active;
    } catch {
      activeOrganizers = null;
      activeOrganizersMetric = "unavailable (Auth Admin listUsers failed)";
    }

    const totalOrganizers = managersRes.count ?? 0;

    return jsonResponse({
      success: true,
      stats: {
        totalOrganizers,
        totalManagers: totalOrganizers,
        activeOrganizers,
        activeOrganizersMetric,
        totalEvents: eventsRes.count ?? 0,
        totalParticipants,
        certificatesGenerated: certificatesRes.count ?? 0,
        emailsSent: emailsRes.count ?? 0,
        activeSubscriptions,
        mrr,
        totalRevenue,
        recentActivity: recentActivityTrimmed,
        availability,
      },
    });
  } catch {
    return jsonResponse({ success: false, error: "Server error" }, 500);
  }
});
