import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
// Use a verified domain sender once you have one; Resend's test sender works out of the box.
const RESEND_FROM = Deno.env.get("RESEND_FROM") ?? "Creovator <onboarding@resend.dev>";

interface Recipient {
  email: string;
  name?: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ success: false, error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Service role client so we can write email_logs regardless of RLS.
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const jwt = authHeader.slice("Bearer ".length).trim();
    const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
    if (userErr || !userData.user) {
      return new Response(
        JSON.stringify({ success: false, error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const user = userData.user;
    const isAdmin =
      (user.app_metadata?.role === "super_admin" || user.app_metadata?.role === "admin") &&
      user.app_metadata?.is_demo !== true;

    // Never trust stale JWT is_demo alone — entitlement helper requires active demo sub
    if (!isAdmin) {
      const { data: allowed, error: entErr } = await supabase.rpc("user_has_entitlement", {
        p_flag: "email_automation",
        p_user_id: user.id,
      });
      if (entErr) {
        const { data: planRows } = await supabase.rpc("get_user_plan_entitlements", {
          p_user_id: user.id,
        });
        const row = Array.isArray(planRows) ? planRows[0] : planRows;
        const flags = (row?.entitlements ?? {}) as Record<string, boolean>;
        const isActiveDemo = row?.is_demo === true;
        if (!isActiveDemo && flags.email_automation !== true) {
          return new Response(
            JSON.stringify({ success: false, error: "Upgrade required for email automation." }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      } else if (allowed !== true) {
        return new Response(
          JSON.stringify({ success: false, error: "Upgrade required for email automation." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    const { recipients, subject, content, eventId } = await req.json() as {
      recipients: Recipient[];
      subject: string;
      content: string;
      eventId?: string;
    };

    if (!Array.isArray(recipients) || recipients.length === 0 || !subject || !content) {
      return new Response(
        JSON.stringify({ success: false, error: "recipients, subject and content are required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (eventId && !isAdmin) {
      const { data: eventRow } = await supabase
        .from("events")
        .select("id, user_id")
        .eq("id", eventId)
        .maybeSingle();
      // events.user_id is TEXT in production
      if (!eventRow || String(eventRow.user_id) !== String(user.id)) {
        return new Response(
          JSON.stringify({ success: false, error: "Forbidden: event not owned by caller" }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    if (!RESEND_API_KEY) {
      return new Response(
        JSON.stringify({ success: false, error: "Email service is not configured (missing RESEND_API_KEY)." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const recipientCount = recipients.filter((r) => r?.email).length;
    if (recipientCount > 0 && !isAdmin) {
      // Atomically reserve monthly email quota before any external delivery.
      const { error: reserveErr } = await supabase.rpc("reserve_email_quota", {
        p_user_id: user.id,
        p_count: recipientCount,
      });
      if (reserveErr) {
        const msg = reserveErr.message || "Email quota exceeded";
        const status = /limit|upgrade|subscription/i.test(msg) ? 403 : 500;
        return new Response(
          JSON.stringify({ success: false, error: msg }),
          { status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // Preserve line breaks from the plain-text content in the HTML body.
    const toHtml = (text: string) =>
      `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111827;white-space:pre-wrap;">${
        text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      }</div>`;

    let sent = 0;
    let failed = 0;
    const logs: any[] = [];

    for (const r of recipients) {
      if (!r?.email) { failed++; continue; }
      let status = "sent";
      let errorMsg: string | null = null;

      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${RESEND_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: RESEND_FROM,
            to: [r.email],
            subject,
            html: toHtml(content),
          }),
        });

        if (!res.ok) {
          status = "failed";
          errorMsg = (await res.text()).slice(0, 500);
          failed++;
        } else {
          sent++;
        }
      } catch (e) {
        status = "failed";
        errorMsg = (e as Error).message;
        failed++;
      }

      logs.push({
        event_id: eventId ?? null,
        recipient_email: r.email,
        recipient_name: r.name ?? null,
        subject,
        status,
        error: errorMsg,
      });
    }

    // Best-effort logging — never fail the request just because logging failed.
    try {
      if (logs.length > 0) await supabase.from("email_logs").insert(logs);
    } catch (_) { /* email_logs table may not exist yet */ }

    return new Response(
      JSON.stringify({ success: true, sent, failed }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ success: false, error: (err as Error).message || "Server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
