import { describe, expect, it } from "vitest";
import { isCountableMrrSubscription, isCountableRevenuePayment } from "./adminMetrics";

describe("adminMetrics — sandbox never counts as live revenue", () => {
  it("excludes demo and sandbox from MRR", () => {
    expect(
      isCountableMrrSubscription({ is_demo: false, is_sandbox: false })
    ).toBe(true);
    expect(isCountableMrrSubscription({ is_demo: true, is_sandbox: false })).toBe(false);
    expect(isCountableMrrSubscription({ is_demo: false, is_sandbox: true })).toBe(false);
  });

  it("excludes sandbox payments via column or raw_payload", () => {
    expect(
      isCountableRevenuePayment({ is_demo: false, is_sandbox: false })
    ).toBe(true);
    expect(
      isCountableRevenuePayment({ is_demo: false, is_sandbox: true })
    ).toBe(false);
    expect(
      isCountableRevenuePayment({
        is_demo: false,
        raw_payload: { environment: "sandbox" },
      })
    ).toBe(false);
  });
});
