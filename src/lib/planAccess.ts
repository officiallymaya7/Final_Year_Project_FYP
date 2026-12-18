import { supabase } from "@/lib/supabase";
import {
  freePlanSnapshot,
  enterpriseDemoSnapshot,
  snapshotFromRpcRow,
  type UserPlanSnapshot,
} from "@/lib/entitlements";
import { isAccountSuspended } from "@/lib/roles";

/** Load active plan entitlements for the signed-in user (RPC after SQL applied). */
export async function loadCurrentUserPlan(): Promise<UserPlanSnapshot> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return freePlanSnapshot();
  if (isAccountSuspended(user)) {
    return { ...freePlanSnapshot(), source: "unavailable", subscriptionStatus: "suspended" };
  }

  // Prefer v2 (sandbox/period fields) when 005 applied; fall back to original contract.
  let row: Record<string, unknown> | null = null;
  const v2 = await supabase.rpc("get_user_plan_entitlements_v2", {
    p_user_id: user.id,
  });
  if (!v2.error && v2.data && (Array.isArray(v2.data) ? v2.data.length > 0 : true)) {
    row = (Array.isArray(v2.data) ? v2.data[0] : v2.data) as Record<string, unknown>;
  } else {
    const v1 = await supabase.rpc("get_user_plan_entitlements", {
      p_user_id: user.id,
    });
    if (!v1.error && v1.data && (Array.isArray(v1.data) ? v1.data.length > 0 : true)) {
      row = (Array.isArray(v1.data) ? v1.data[0] : v1.data) as Record<string, unknown>;
    }
  }

  if (!row) {
    // Stale JWT/profile is_demo must NOT grant Enterprise after demo subscription cancellation.
    // Demo access comes only from an active is_demo subscription row (RPC).
    return freePlanSnapshot();
  }

  const snap = snapshotFromRpcRow(row);
  // Only elevate when the subscription row itself is demo (server-controlled)
  if (row?.is_demo === true) {
    return {
      ...enterpriseDemoSnapshot(),
      subscriptionStatus: snap.subscriptionStatus ?? "active",
    };
  }
  return snap;
}
