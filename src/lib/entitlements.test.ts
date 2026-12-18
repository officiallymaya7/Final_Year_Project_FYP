import { describe, it, expect } from "vitest";
import {
  freePlanSnapshot,
  enterpriseDemoSnapshot,
  hasEntitlement,
  snapshotFromRpcRow,
} from "./entitlements";

describe("entitlements", () => {
  it("defaults to free without inventing paid features", () => {
    const snap = freePlanSnapshot();
    expect(snap.planCode).toBe("free");
    expect(hasEntitlement(snap, "ai_content")).toBe(false);
    expect(snap.source).toBe("free_default");
  });

  it("maps RPC subscription rows without fabricating flags", () => {
    const snap = snapshotFromRpcRow({
      plan_code: "pro",
      entitlements: { qr_checkin: true, email_automation: true },
      limits: { participants: 1000, events_per_month: null },
      subscription_status: "active",
    });
    expect(snap.planCode).toBe("pro");
    expect(hasEntitlement(snap, "qr_checkin")).toBe(true);
    expect(hasEntitlement(snap, "ai_content")).toBe(false);
    expect(snap.limits.events_per_month).toBeNull();
    expect(snap.source).toBe("subscription");
  });

  it("accepts basic plan code from SaasLanding pricing", () => {
    const snap = snapshotFromRpcRow({
      plan_code: "basic",
      entitlements: {},
      limits: { events_per_month: 5, participants: 100 },
      subscription_status: "active",
    });
    expect(snap.planCode).toBe("basic");
    expect(snap.limits.events_per_month).toBe(5);
  });

  it("treats missing RPC as unavailable free-safe snapshot", () => {
    const snap = snapshotFromRpcRow(null);
    expect(snap.planCode).toBe("free");
    expect(snap.source).toBe("unavailable");
  });

  it("grants full Enterprise features for FYP demo snapshot", () => {
    const snap = enterpriseDemoSnapshot();
    expect(snap.planCode).toBe("enterprise");
    expect(hasEntitlement(snap, "ai_content")).toBe(true);
    expect(hasEntitlement(snap, "qr_checkin")).toBe(true);
    expect(snap.limits.events_per_month).toBeNull();
  });
});
