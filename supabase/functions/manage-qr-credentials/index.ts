import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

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

    const body = await req.json();
    const action = String(body?.action || "issue");
    const eventId = String(body?.eventId || "");
    const participantId = String(body?.participantId || "");
    const participantIds: string[] = Array.isArray(body?.participantIds)
      ? body.participantIds.map((id: unknown) => String(id))
      : participantId
        ? [participantId]
        : [];

    if (!eventId || participantIds.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: "eventId and participantId(s) required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const rpcName =
      action === "regenerate"
        ? "regenerate_participant_qr_credential"
        : action === "revoke"
          ? "revoke_participant_qr_credential"
          : "issue_participant_qr_credential";

    const results: Record<string, unknown>[] = [];
    for (const pid of participantIds) {
      if (action === "revoke") {
        const { data, error } = await supabase.rpc(rpcName, {
          p_event_id: eventId,
          p_participant_id: pid,
          p_actor_id: user.id,
          p_is_admin: isAdmin,
        });
        if (error) {
          results.push({ participantId: pid, success: false, error: error.message });
        } else {
          results.push({ participantId: pid, success: true, revoked: Boolean(data) });
        }
        continue;
      }

      const { data, error } = await supabase.rpc(rpcName, {
        p_event_id: eventId,
        p_participant_id: pid,
        p_actor_id: user.id,
        p_is_admin: isAdmin,
      });
      if (error) {
        results.push({ participantId: pid, success: false, error: error.message });
        continue;
      }
      const row = Array.isArray(data) ? data[0] : data;
      results.push({
        participantId: pid,
        success: true,
        token: row?.token,
        credentialId: row?.credential_id,
        status: row?.status,
        previousCredentialId: row?.previous_credential_id ?? null,
      });
    }

    return new Response(JSON.stringify({ success: true, action, results }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ success: false, error: (err as Error).message || "Server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
