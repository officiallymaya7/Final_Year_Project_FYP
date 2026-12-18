import { createClient, type SupabaseClient, type User } from "https://esm.sh/@supabase/supabase-js@2";

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-sfpy-signature",
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function createServiceClient(): SupabaseClient {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
  );
}

function isPrivilegedAdmin(user: User): boolean {
  if (user.app_metadata?.is_demo === true) return false;
  const role = user.app_metadata?.role;
  return role === "super_admin" || role === "admin";
}

export type AdminAuthOk = {
  ok: true;
  user: User;
  supabaseAdmin: SupabaseClient;
};

export type AdminAuthFail = {
  ok: false;
  response: Response;
};

/**
 * Fail closed by default for privilege. Optional containment:
 * set Edge secret ADMIN_API_CONTAINMENT=fail_closed to refuse all admin API traffic (503).
 */
export async function requireSuperAdmin(req: Request): Promise<AdminAuthOk | AdminAuthFail> {
  if (Deno.env.get("ADMIN_API_CONTAINMENT") === "fail_closed") {
    return {
      ok: false,
      response: jsonResponse(
        {
          success: false,
          error: "Admin APIs are temporarily unavailable (containment mode).",
          containment: true,
        },
        503
      ),
    };
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return {
      ok: false,
      response: jsonResponse({ success: false, error: "Unauthorized" }, 401),
    };
  }

  const jwt = authHeader.slice("Bearer ".length).trim();
  if (!jwt) {
    return {
      ok: false,
      response: jsonResponse({ success: false, error: "Unauthorized" }, 401),
    };
  }

  const supabaseAdmin = createServiceClient();
  const { data, error } = await supabaseAdmin.auth.getUser(jwt);

  if (error || !data.user) {
    return {
      ok: false,
      response: jsonResponse({ success: false, error: "Unauthorized" }, 401),
    };
  }

  if (!isPrivilegedAdmin(data.user)) {
    return {
      ok: false,
      response: jsonResponse({ success: false, error: "Forbidden" }, 403),
    };
  }

  return { ok: true, user: data.user, supabaseAdmin };
}

/** Organizer billing: block demo accounts and platform super admins. */
export function isBillingBlockedUser(user: User): boolean {
  if (user.app_metadata?.is_demo === true) return true;
  return user.app_metadata?.role === "super_admin";
}

export async function requireAuthUser(req: Request): Promise<AdminAuthOk | AdminAuthFail> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return {
      ok: false,
      response: jsonResponse({ success: false, error: "Unauthorized" }, 401),
    };
  }

  const jwt = authHeader.slice("Bearer ".length).trim();
  if (!jwt) {
    return {
      ok: false,
      response: jsonResponse({ success: false, error: "Unauthorized" }, 401),
    };
  }

  const supabaseAdmin = createServiceClient();
  const { data, error } = await supabaseAdmin.auth.getUser(jwt);

  if (error || !data.user) {
    return {
      ok: false,
      response: jsonResponse({ success: false, error: "Unauthorized" }, 401),
    };
  }

  return { ok: true, user: data.user, supabaseAdmin };
}
