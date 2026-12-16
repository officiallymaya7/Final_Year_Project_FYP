import { corsHeaders, jsonResponse, requireSuperAdmin } from "../_shared/adminAuth.ts";

/**
 * Suspend / reactivate organizers (non-destructive).
 * Requires profiles.account_status from proposed migration 001.
 * Mirrors status into Auth app_metadata.account_status when possible.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => ({}));
    const userId = typeof body?.userId === "string" ? body.userId : "";
    const action = body?.action;

    if (!userId || !["suspend", "reactivate"].includes(action)) {
      return jsonResponse(
        { success: false, error: "userId and action (suspend|reactivate) are required" },
        400
      );
    }

    if (userId === auth.user.id) {
      return jsonResponse({ success: false, error: "Cannot change your own account status" }, 400);
    }

    const { data: userData, error: getUserError } = await auth.supabaseAdmin.auth.admin.getUserById(
      userId
    );
    if (getUserError || !userData.user) {
      return jsonResponse({ success: false, error: "Auth user not found" }, 404);
    }

    const existingMeta = userData.user.app_metadata ?? {};
    if (existingMeta.role === "super_admin" || existingMeta.role === "admin") {
      return jsonResponse(
        { success: false, error: "Refusing to change status of a Super Admin account" },
        403
      );
    }

    const nextStatus = action === "suspend" ? "suspended" : "active";

    const { data: profile, error: profileError } = await auth.supabaseAdmin
      .from("profiles")
      .update({ account_status: nextStatus })
      .eq("id", userId)
      .select("id, full_name, account_status")
      .maybeSingle();

    if (profileError) {
      return jsonResponse(
        {
          success: false,
          error:
            "Could not update profiles.account_status. Apply proposed migration 001 before using this API.",
          detail: profileError.message,
        },
        503
      );
    }

    if (!profile) {
      return jsonResponse({ success: false, error: "Organizer profile not found" }, 404);
    }

    await auth.supabaseAdmin.auth.admin.updateUserById(userId, {
      app_metadata: { ...existingMeta, account_status: nextStatus },
    });

    await auth.supabaseAdmin.from("admin_audit_logs").insert({
      actor_id: auth.user.id,
      action: action === "suspend" ? "organizer.suspend" : "organizer.reactivate",
      target_type: "profile",
      target_id: userId,
      metadata: { account_status: nextStatus },
    });

    return jsonResponse({
      success: true,
      profile: {
        id: profile.id,
        full_name: profile.full_name,
        account_status: profile.account_status,
      },
    });
  } catch {
    return jsonResponse({ success: false, error: "Server error" }, 500);
  }
});
