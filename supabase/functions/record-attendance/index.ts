import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Mode = "qr" | "manual";

function parseTokenPayload(raw: unknown): { token: string } | null {
  if (!raw) return null;
  if (typeof raw === "object") {
    const obj = raw as { token?: string };
    if (obj.token && String(obj.token).trim()) return { token: String(obj.token).trim() };
    return null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  try {
    const parsed = JSON.parse(trimmed) as { token?: string };
    if (parsed.token && String(parsed.token).trim()) {
      return { token: String(parsed.token).trim() };
    }
  } catch {
    // Opaque raw token string (hex) allowed.
    if (/^[a-f0-9]{32,}$/i.test(trimmed)) return { token: trimmed };
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ success: false, error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const jwt = authHeader.slice("Bearer ".length).trim();
    const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ success: false, error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const user = userData.user;
    const isAdmin =
      (user.app_metadata?.role === "super_admin" || user.app_metadata?.role === "admin") &&
      user.app_metadata?.is_demo !== true;

    if (!isAdmin) {
      const { data: allowed, error: entErr } = await supabase.rpc("user_has_entitlement", {
        p_flag: "qr_checkin",
        p_user_id: user.id,
      });
      if (entErr) {
        const { data: planRows } = await supabase.rpc("get_user_plan_entitlements", {
          p_user_id: user.id,
        });
        const row = Array.isArray(planRows) ? planRows[0] : planRows;
        const flags = (row?.entitlements ?? {}) as Record<string, boolean>;
        const isActiveDemo = row?.is_demo === true;
        if (!isActiveDemo && flags.qr_checkin !== true) {
          return new Response(
            JSON.stringify({ success: false, error: "Upgrade required for QR check-in." }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      } else if (allowed !== true) {
        return new Response(
          JSON.stringify({ success: false, error: "Upgrade required for QR check-in." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    const body = await req.json();
    const mode = (String(body?.mode || "qr").toLowerCase() === "manual" ? "manual" : "qr") as Mode;
    const expectedEventId = body?.expectedEventId ? String(body.expectedEventId) : "";

    let eventId = body?.eventId ? String(body.eventId) : "";
    let participantId = body?.participantId ? String(body.participantId) : "";
    let qrToken: string | null = null;

    if (mode === "qr") {
      const parsed = parseTokenPayload(body?.payload ?? body?.qr ?? body);
      if (!parsed?.token) {
        return new Response(
          JSON.stringify({
            success: false,
            error:
              "Secure QR token required. Legacy participantId/eventId payloads are not accepted for scan check-in.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      qrToken = parsed.token;

      const { data: cred, error: credErr } = await supabase
        .from("participant_qr_credentials")
        .select("event_id, participant_id, status")
        .eq("token", qrToken)
        .maybeSingle();

      if (credErr) {
        return new Response(
          JSON.stringify({
            success: false,
            error: /relation|does not exist/i.test(credErr.message || "")
              ? "QR credentials are not enabled yet. Apply migration 007."
              : credErr.message,
          }),
          { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (!cred) {
        return new Response(
          JSON.stringify({ success: false, error: "Unknown or invalid QR token." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (cred.status !== "active") {
        return new Response(
          JSON.stringify({ success: false, error: "QR token has been revoked." }),
          { status: 410, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      eventId = String(cred.event_id);
      participantId = String(cred.participant_id);
    } else {
      // Explicit manual check-in — never inferred from legacy QR JSON.
      if (!eventId || !participantId) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Manual check-in requires eventId and participantId.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    if (expectedEventId && expectedEventId !== eventId) {
      return new Response(
        JSON.stringify({ success: false, error: "This QR belongs to a different event." }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: rpcData, error: rpcErr } = await supabase.rpc("record_event_attendance", {
      p_event_id: eventId,
      p_participant_id: participantId,
      p_actor_id: user.id,
      p_is_admin: isAdmin,
      p_mode: mode,
      p_qr_token: qrToken,
    });

    if (rpcErr) {
      const msg = rpcErr.message || "Attendance RPC failed";
      const status = /forbidden|not owned/i.test(msg)
        ? 403
        : /revoked/i.test(msg)
          ? 410
          : /token|legacy|required|invalid/i.test(msg)
            ? 400
            : /not found/i.test(msg)
              ? 404
              : /does not exist|schema cache|function/i.test(msg)
                ? 503
                : 500;
      return new Response(JSON.stringify({ success: false, error: msg }), {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    return new Response(
      JSON.stringify({
        success: true,
        alreadyCheckedIn: Boolean(row?.already_checked_in),
        eventId: row?.event_id ?? eventId,
        eventName: row?.event_name ?? null,
        checkedInAt: row?.checked_in_at ?? null,
        participant: row?.participant ?? null,
        mode: row?.mode ?? mode,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ success: false, error: (err as Error).message || "Server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
