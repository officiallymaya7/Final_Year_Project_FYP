import { describe, it, expect } from "vitest";
import {
  freePlanSnapshot,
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

  it("treats missing RPC as unavailable free-safe snapshot", () => {
    const snap = snapshotFromRpcRow(null);
    expect(snap.planCode).toBe("free");
    expect(snap.source).toBe("unavailable");
  });
});
