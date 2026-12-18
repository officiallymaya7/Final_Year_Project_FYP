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
    const eventId = String(body?.eventId || "");
    const participantId = String(body?.participantId || "");
    const fileUrl = String(body?.fileUrl || "");
    const certificateId = body?.certificateId ? String(body.certificateId) : null;

    if (!eventId || !participantId || !fileUrl) {
      return new Response(
        JSON.stringify({ success: false, error: "eventId, participantId and fileUrl are required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data, error } = await supabase.rpc("issue_certificate_for_participant", {
      p_event_id: eventId,
      p_participant_id: participantId,
      p_actor_id: user.id,
      p_file_url: fileUrl,
      p_certificate_id: certificateId,
      p_is_admin: isAdmin,
    });

    if (error) {
      const msg = error.message || "Certificate issuance failed";
      const status = /eligible|attendance/i.test(msg)
        ? 403
        : /not found|not registered/i.test(msg)
          ? 404
          : /forbidden|owned/i.test(msg)
            ? 403
            : /does not exist|function/i.test(msg)
              ? 503
              : 500;
      return new Response(JSON.stringify({ success: false, error: msg }), {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const row = Array.isArray(data) ? data[0] : data;
    return new Response(
      JSON.stringify({
        success: true,
        alreadyIssued: Boolean(row?.already_issued),
        issuanceId: row?.issuance_id,
        fileUrl: row?.file_url,
        eventId: row?.event_id,
        participantId: row?.participant_id,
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
