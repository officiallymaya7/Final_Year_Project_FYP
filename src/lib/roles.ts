import type { User } from "@supabase/supabase-js";

/** Server-controlled privilege roles (app_metadata only). */
export type AppRole = "super_admin" | "organizer";

export type AuthUserLike = Pick<User, "app_metadata" | "user_metadata" | "email" | "id"> | null | undefined;

/**
 * Privileged access is derived only from app_metadata (service-role / Dashboard writable).
 * Never trust user_metadata.role for authorization.
 */
export function getAppRole(user: AuthUserLike): AppRole {
  if (!user) return "organizer";
  if (user.app_metadata?.is_demo === true) return "organizer";
  const role = user.app_metadata?.role;
  if (role === "super_admin" || role === "admin") return "super_admin";
  return "organizer";
}

export function isSuperAdmin(user: AuthUserLike): boolean {
  return getAppRole(user) === "super_admin";
}

export function isDemoAccount(user: AuthUserLike): boolean {
  return user?.app_metadata?.is_demo === true;
}

/** Account suspension flag from server-controlled app_metadata (optional until provisioned). */
export function isAccountSuspended(user: AuthUserLike): boolean {
  return user?.app_metadata?.account_status === "suspended";
}

export function postLoginPath(user: AuthUserLike): string {
  if (isAccountSuspended(user)) return "/auth?suspended=1";
  if (isSuperAdmin(user)) return "/admin/dashboard";
  return "/dashboard";
}
