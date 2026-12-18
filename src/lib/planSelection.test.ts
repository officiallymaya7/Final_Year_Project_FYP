import { beforeEach, describe, expect, it } from "vitest";
import {
  authPathForPlan,
  clearSelectedPlan,
  paymentPathForPlan,
  readSelectedPlan,
  resolveSelectedPlanCode,
  saveSelectedPlan,
} from "@/lib/planSelection";

describe("planSelection persistence", () => {
  beforeEach(() => {
    clearSelectedPlan();
    sessionStorage.clear();
  });

  it("saves and reads selected plan", () => {
    saveSelectedPlan("pro", "Pro");
    expect(readSelectedPlan()).toEqual({ code: "pro", name: "Pro" });
  });

  it("normalizes basic/free", () => {
    saveSelectedPlan("basic");
    expect(readSelectedPlan()?.code).toBe("free");
  });

  it("resolves from query param", () => {
    const params = new URLSearchParams("plan=enterprise");
    expect(resolveSelectedPlanCode({ searchParams: params })).toBe("enterprise");
    expect(readSelectedPlan()?.code).toBe("enterprise");
  });

  it("builds auth and payment paths", () => {
    expect(authPathForPlan("signup", "free")).toContain("mode=signup");
    expect(authPathForPlan("signup", "free")).toContain("plan=basic");
    expect(paymentPathForPlan("pro")).toBe("/payment?plan=pro");
  });
});
