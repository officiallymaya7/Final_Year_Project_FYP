import { corsHeaders, jsonResponse } from "../_shared/adminAuth.ts";

/**
 * Legacy username/password admin login is retired (Approach B).
 * Use the unified /auth page with Supabase Auth + app_metadata.role.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  return jsonResponse(
    {
      success: false,
      error:
        "Legacy admin-login is disabled. Sign in at /auth with a Super Admin account provisioned via app_metadata.",
      code: "ADMIN_LOGIN_RETIRED",
    },
    410
  );
});
