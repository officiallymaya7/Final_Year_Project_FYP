import { supabase } from "@/lib/supabase";

export type AdminAvailability = {
  participants: boolean;
  subscriptions: boolean;
  payments: boolean;
  plans: boolean;
  auditLogs: boolean;
  accountStatus: boolean;
};

export type AdminRecentActivity = {
  type: string;
  summary: string;
  at: string;
};

export type AdminPlatformStats = {
  totalOrganizers: number;
  activeOrganizers: number | null;
  activeOrganizersMetric: string;
  totalEvents: number;
  totalParticipants: number | null;
  certificatesGenerated: number;
  emailsSent: number;
  activeSubscriptions: number | null;
  mrr: number | null;
  totalRevenue: number | null;
  recentActivity?: AdminRecentActivity[];
  availability: AdminAvailability;
  /** @deprecated use totalOrganizers */
  totalManagers?: number;
};

export type AdminListTable = "profiles" | "events" | "certificates" | "email_logs";

export type AdminListParams = {
  table: AdminListTable;
  page?: number;
  pageSize?: number;
  search?: string;
};

export type AdminListResult<T = Record<string, unknown>> = {
  success: boolean;
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  error?: string;
};

function invokeErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: string }).message) || fallback;
  }
  return fallback;
}

export async function fetchAdminStats(): Promise<{
  stats: AdminPlatformStats | null;
  error: string | null;
  status?: number;
}> {
  const { data, error } = await supabase.functions.invoke("admin-stats");
  if (error) {
    return { stats: null, error: invokeErrorMessage(error, "Failed to load platform stats") };
  }
  if (data?.success === false) {
    return {
      stats: null,
      error: data.error ?? "Failed to load platform stats",
      status: data.status,
    };
  }
  if (!data?.stats) {
    return { stats: null, error: "Unexpected stats response" };
  }
  const stats = data.stats as AdminPlatformStats;
  if (stats.totalOrganizers == null && stats.totalManagers != null) {
    stats.totalOrganizers = stats.totalManagers;
  }
  return { stats, error: null };
}

export async function fetchAdminList<T = Record<string, unknown>>(
  params: AdminListParams
): Promise<AdminListResult<T> & { httpError?: string }> {
  const { data, error } = await supabase.functions.invoke("admin-list", {
    body: {
      table: params.table,
      page: params.page ?? 1,
      pageSize: params.pageSize ?? 20,
      search: params.search ?? "",
    },
  });

  if (error) {
    return {
      success: false,
      data: [],
      page: params.page ?? 1,
      pageSize: params.pageSize ?? 20,
      total: 0,
      error: invokeErrorMessage(error, "Failed to load list"),
      httpError: invokeErrorMessage(error, "Failed to load list"),
    };
  }

  if (!data?.success) {
    return {
      success: false,
      data: [],
      page: params.page ?? 1,
      pageSize: params.pageSize ?? 20,
      total: 0,
      error: data?.error ?? "Failed to load list",
    };
  }

  return {
    success: true,
    data: (data.data ?? []) as T[],
    page: data.page ?? 1,
    pageSize: data.pageSize ?? 20,
    total: data.total ?? 0,
  };
}

export async function setOrganizerAccountStatus(
  userId: string,
  action: "suspend" | "reactivate"
): Promise<{ success: boolean; error?: string }> {
  const { data, error } = await supabase.functions.invoke("admin-account", {
    body: { userId, action },
  });
  if (error) {
    return { success: false, error: invokeErrorMessage(error, "Account update failed") };
  }
  if (!data?.success) {
    return { success: false, error: data?.error ?? "Account update failed" };
  }
  return { success: true };
}

async function invokeBilling<T = unknown>(
  action: string,
  body: Record<string, unknown> = {}
): Promise<{ data: T | null; error: string | null; raw?: Record<string, unknown> }> {
  const { data, error } = await supabase.functions.invoke("admin-billing", {
    body: { action, ...body },
  });
  if (error) {
    return { data: null, error: invokeErrorMessage(error, "Billing request failed") };
  }
  if (!data?.success) {
    return { data: null, error: data?.error ?? "Billing request failed", raw: data };
  }
  return { data: (data.data ?? data) as T, error: null, raw: data };
}

export const adminBilling = {
  listPlans: () => invokeBilling("list_plans"),
  updatePlan: (id: string, patch: Record<string, unknown>) =>
    invokeBilling("update_plan", { id, ...patch }),
  listSubscriptions: (page = 1, pageSize = 20, status = "") =>
    invokeBilling("list_subscriptions", { page, pageSize, status }),
  assignSubscription: (userId: string, planCode: string, opts?: { isDemo?: boolean; days?: number }) =>
    invokeBilling("assign_subscription", {
      userId,
      planCode,
      isDemo: opts?.isDemo === true,
      days: opts?.days ?? 30,
    }),
  cancelSubscription: (id: string) => invokeBilling("cancel_subscription", { id }),
  listPayments: (page = 1, pageSize = 20) => invokeBilling("list_payments", { page, pageSize }),
  listAudit: (page = 1, pageSize = 20) => invokeBilling("list_audit", { page, pageSize }),
  revenueSummary: () => invokeBilling("revenue_summary"),
};
