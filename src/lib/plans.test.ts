import { describe, expect, it } from "vitest";
import {
  displayNameForPlanCode,
  formatPkr,
  isBasicPlanCode,
  isPaidPlanCode,
  normalizeFeatures,
  toDisplayPlan,
} from "@/lib/plans";

describe("plans helpers", () => {
  it("maps free code to Basic display name", () => {
    expect(displayNameForPlanCode("free", "Free")).toBe("Basic");
    expect(displayNameForPlanCode("basic")).toBe("Basic");
    expect(displayNameForPlanCode("pro", "Pro")).toBe("Pro");
  });

  it("formats PKR amounts", () => {
    expect(formatPkr(8120)).toContain("8");
    expect(formatPkr(0)).toMatch(/₨0|₨/);
  });

  it("classifies plan codes", () => {
    expect(isBasicPlanCode("free")).toBe(true);
    expect(isBasicPlanCode("basic")).toBe(true);
    expect(isPaidPlanCode("pro")).toBe(true);
    expect(isPaidPlanCode("free")).toBe(false);
  });

  it("builds display plan from DB row", () => {
    const plan = toDisplayPlan({
      id: "1",
      code: "free",
      name: "Free",
      price_monthly: 0,
      currency: "PKR",
      features: ["Core tools"],
      limits: { events_per_month: 1, participants: 50, emails_per_month: 20 },
      entitlements: {
        qr_checkin: false,
        ai_content: false,
        email_automation: false,
        custom_templates: false,
        analytics: false,
      },
      is_active: true,
      sort_order: 0,
    });
    expect(plan.name).toBe("Basic");
    expect(plan.code).toBe("free");
    expect(plan.priceMonthly).toBe(0);
    expect(plan.features).toContain("Core tools");
  });

  it("normalizes feature arrays", () => {
    expect(normalizeFeatures(["A", "B"])).toEqual(["A", "B"]);
    expect(normalizeFeatures('["X"]')).toEqual(["X"]);
  });
});
