import { describe, it, expect } from "vitest";
import {
  getAppRole,
  isSuperAdmin,
  isDemoAccount,
  isAccountSuspended,
  postLoginPath,
} from "./roles";

describe("roles (app_metadata RBAC)", () => {
  it("treats missing user as organizer", () => {
    expect(getAppRole(null)).toBe("organizer");
    expect(isSuperAdmin(null)).toBe(false);
    expect(postLoginPath(null)).toBe("/dashboard");
  });

  it("ignores client-writable user_metadata.role for privilege", () => {
    const forged = {
      id: "1",
      email: "x@y.com",
      user_metadata: { role: "super_admin" },
      app_metadata: {},
    };
    expect(isSuperAdmin(forged)).toBe(false);
    expect(postLoginPath(forged)).toBe("/dashboard");
  });

  it("grants super admin only from app_metadata.role", () => {
    const admin = {
      id: "1",
      email: "admin@creovator.test",
      user_metadata: { role: "organizer" },
      app_metadata: { role: "super_admin" },
    };
    expect(isSuperAdmin(admin)).toBe(true);
    expect(postLoginPath(admin)).toBe("/admin/dashboard");
  });

  it("accepts legacy app_metadata.role admin as super admin", () => {
    const admin = {
      id: "1",
      email: "admin@creovator.test",
      user_metadata: {},
      app_metadata: { role: "admin" },
    };
    expect(isSuperAdmin(admin)).toBe(true);
  });

  it("never elevates demo accounts", () => {
    const demo = {
      id: "1",
      email: "demo@creovator.test",
      user_metadata: {},
      app_metadata: { role: "super_admin", is_demo: true },
    };
    expect(isDemoAccount(demo)).toBe(true);
    expect(isSuperAdmin(demo)).toBe(false);
    expect(postLoginPath(demo)).toBe("/dashboard");
  });

  it("routes suspended accounts to auth notice", () => {
    const suspended = {
      id: "1",
      email: "o@creovator.test",
      user_metadata: {},
      app_metadata: { account_status: "suspended" },
    };
    expect(isAccountSuspended(suspended)).toBe(true);
    expect(postLoginPath(suspended)).toBe("/auth?suspended=1");
  });
});
