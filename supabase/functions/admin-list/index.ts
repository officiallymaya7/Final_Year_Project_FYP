import { corsHeaders, jsonResponse, requireSuperAdmin } from "../_shared/adminAuth.ts";

const ALLOWED_TABLES = ["profiles", "events", "certificates", "email_logs"] as const;
type AllowedTable = (typeof ALLOWED_TABLES)[number];

const SELECT_COLUMNS: Record<AllowedTable, string> = {
  profiles: "id, full_name, email, account_status, is_demo, created_at",
  events: "id, name, user_id, type, start_date, created_at",
  certificates: "id, event_id, created_at",
  email_logs: "id, event_id, recipient_email, subject, status, created_at",
};

const SEARCH_COLUMNS: Record<AllowedTable, string[]> = {
  profiles: ["full_name", "email"],
  events: ["name"],
  certificates: [],
  email_logs: ["recipient_email", "subject"],
};

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 20;

function isAllowedTable(value: unknown): value is AllowedTable {
  return typeof value === "string" && (ALLOWED_TABLES as readonly string[]).includes(value);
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

  try {
    const body = await req.json().catch(() => ({}));
    const table = body?.table;
    const page = Math.max(1, Number(body?.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(body?.pageSize) || DEFAULT_PAGE_SIZE)
    );
    const search = typeof body?.search === "string" ? body.search.trim().slice(0, 100) : "";

    if (!isAllowedTable(table)) {
      return jsonResponse({ success: false, error: "Invalid or missing table name" }, 400);
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    const columns = SELECT_COLUMNS[table];

    let query = auth.supabaseAdmin
      .from(table)
      .select(columns, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, to);

    if (search && SEARCH_COLUMNS[table].length > 0) {
      const filters = SEARCH_COLUMNS[table]
        .map((col) => `${col}.ilike.%${search.replace(/%/g, "\\%")}%`)
        .join(",");
      query = query.or(filters);
    }

    const { data, error, count } = await query;
    if (error) {
      // Some environments may not have optional columns (e.g. profiles.email).
      // Retry with a safer minimal projection for profiles/events.
      if (table === "profiles") {
        const fallback = await auth.supabaseAdmin
          .from("profiles")
          .select("id, full_name, email, created_at", { count: "exact" })
          .order("created_at", { ascending: false })
          .range(from, to);
        if (fallback.error) throw fallback.error;
        return jsonResponse({
          success: true,
          data: fallback.data ?? [],
          page,
          pageSize,
          total: fallback.count ?? 0,
          warning: "profiles.email column unavailable; returned minimal fields",
        });
      }
      if (table === "events") {
        const fallback = await auth.supabaseAdmin
          .from("events")
          .select("id, name, user_id, created_at", { count: "exact" })
          .order("created_at", { ascending: false })
          .range(from, to);
        if (fallback.error) throw fallback.error;
        return jsonResponse({
          success: true,
          data: fallback.data ?? [],
          page,
          pageSize,
          total: fallback.count ?? 0,
          warning: "Some event columns unavailable; returned minimal fields",
        });
      }
      throw error;
    }

    return jsonResponse({
      success: true,
      data: data ?? [],
      page,
      pageSize,
      total: count ?? 0,
    });
  } catch {
    return jsonResponse({ success: false, error: "Server error" }, 500);
  }
});
