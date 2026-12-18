import { describe, expect, it } from "vitest";
import {
  decideOrganizerDestination,
  subscriptionGrantsOrganizerAccess,
} from "./onboardingAccess";

describe("subscriptionGrantsOrganizerAccess", () => {
  it("grants access for live (non-sandbox) active subscriptions", () => {
    expect(
      subscriptionGrantsOrganizerAccess({
        status: "active",
        isDemo: false,
        isSandbox: false,
        sandboxBillingAllowed: false,
      })
    ).toBe(true);
  });

  it("grants access for lifetime demo subscriptions", () => {
    expect(
      subscriptionGrantsOrganizerAccess({
        status: "active",
        isDemo: true,
        isSandbox: false,
        sandboxBillingAllowed: false,
      })
    ).toBe(true);
  });

  it("denies sandbox subscriptions without sandbox_billing_allowed", () => {
    expect(
      subscriptionGrantsOrganizerAccess({
        status: "active",
        isDemo: false,
        isSandbox: true,
        sandboxBillingAllowed: false,
      })
    ).toBe(false);
  });

  it("grants dashboard access for authorized sandbox Pro subscriptions", () => {
    expect(
      subscriptionGrantsOrganizerAccess({
        status: "active",
        isDemo: false,
        isSandbox: true,
        sandboxBillingAllowed: true,
      })
    ).toBe(true);
  });

  it("denies expired or missing subscriptions", () => {
    expect(
      subscriptionGrantsOrganizerAccess({
        status: "expired",
        isDemo: false,
        isSandbox: false,
        sandboxBillingAllowed: true,
      })
    ).toBe(false);
    expect(subscriptionGrantsOrganizerAccess(null)).toBe(false);
  });
});

describe("decideOrganizerDestination — post-payment redirect", () => {
  it("sends authorized sandbox subscribers to the dashboard", () => {
    const decided = decideOrganizerDestination({
      sub: {
        status: "active",
        isDemo: false,
        isSandbox: true,
        sandboxBillingAllowed: true,
      },
      planCode: "pro",
      selectedCode: null,
      legacyAccess: false,
    });
    expect(decided).toEqual({ path: "/dashboard", reason: "active_subscription" });
  });

  it("does not send unauthorized sandbox subscribers to the dashboard", () => {
    const decided = decideOrganizerDestination({
      sub: {
        status: "active",
        isDemo: false,
        isSandbox: true,
        sandboxBillingAllowed: false,
      },
      planCode: "pro",
      selectedCode: null,
      legacyAccess: false,
    });
    expect(decided.reason).toBe("needs_plan");
    expect(decided.path).toBe("/payment");
  });

  it("preserves legacy organizer dashboard access", () => {
    const decided = decideOrganizerDestination({
      sub: null,
      planCode: null,
      selectedCode: null,
      legacyAccess: true,
    });
    expect(decided).toEqual({ path: "/dashboard", reason: "legacy_access" });
  });

  it("returns subscribed organizers to dashboard even if a stale selected plan matches", () => {
    const decided = decideOrganizerDestination({
      sub: {
        status: "active",
        isDemo: false,
        isSandbox: false,
        sandboxBillingAllowed: false,
      },
      planCode: "pro",
      selectedCode: "pro",
      legacyAccess: false,
    });
    expect(decided).toEqual({ path: "/dashboard", reason: "active_subscription" });
  });
});
