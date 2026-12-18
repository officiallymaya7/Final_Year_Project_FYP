import { describe, expect, it } from "vitest";
import {
  amountsMatch,
  decideMissingPaymentAction,
  formatSafeWebhookLog,
  isFailedEventType,
  isSuccessEventType,
  isSyntheticWebhookEvent,
  normalizeClaimRpcResult,
  resolveWebhookEventId,
  resolveWebhookEventType,
  resolveWebhookTracker,
} from "../../supabase/functions/_shared/safepayWebhookGuards";

const v2Succeeded = {
  token: "evt_64b3218e-f65c-45a9-96b0-fe4e293bb879",
  version: "2.0.0",
  type: "payment.succeeded",
  data: {
    tracker: "track_06ee38cb-981d-4158-819f-7231f28314e4",
    intent: "CYBERSOURCE",
    state: "TRACKER_ENDED",
    amount: 45000,
    currency: "PKR",
    metadata: { order_id: "order-live-abc" },
  },
};

const v2SampleTest = {
  token: "evt_test_sample",
  version: "2.0.0",
  type: "payment.succeeded",
  data: {
    tracker: "track_06ee38cb-981d-4158-819f-7231f28314e4",
    amount: 45000,
    currency: "PKR",
    metadata: { order_id: "AX-09u812312" },
  },
};

describe("safepayWebhookGuards — v2 payload parsing", () => {
  it("prefers token as event id for v2 events", () => {
    const raw = JSON.stringify(v2Succeeded);
    expect(resolveWebhookEventId(v2Succeeded, raw)).toBe(v2Succeeded.token);
  });

  it("resolves type and tracker from v2 shape", () => {
    expect(resolveWebhookEventType(v2Succeeded)).toBe("payment.succeeded");
    expect(resolveWebhookTracker(v2Succeeded)).toBe(v2Succeeded.data.tracker);
    expect(isSuccessEventType("payment.succeeded")).toBe(true);
    expect(isFailedEventType("payment.failed")).toBe(true);
  });

  it("detects dashboard sample / synthetic events without treating real sandbox as synthetic", () => {
    expect(isSyntheticWebhookEvent(v2SampleTest)).toBe(true);
    expect(isSyntheticWebhookEvent(v2Succeeded)).toBe(false);
    expect(isSyntheticWebhookEvent({ ...v2Succeeded, test: true })).toBe(true);
    expect(
      isSyntheticWebhookEvent({
        type: "payment.succeeded",
        data: { tracker: "track_test_123", amount: 100 },
      })
    ).toBe(true);
  });

  it("acks missing payments for synthetic and unknown trackers", () => {
    expect(
      decideMissingPaymentAction({ synthetic: true, tracker: "track_x" })
    ).toBe("ack_synthetic");
    expect(
      decideMissingPaymentAction({ synthetic: false, tracker: "track_unknown" })
    ).toBe("ack_unknown");
  });

  it("matches minor-unit webhook amounts to stored major units", () => {
    expect(amountsMatch(450, 45000)).toBe(true);
    expect(amountsMatch(450, 450)).toBe(true);
    expect(amountsMatch(450, 99999)).toBe(false);
  });
});

describe("safepayWebhookGuards — claim RPC + safe logs", () => {
  it("parses jsonb object and stringified claim results with lease_token", () => {
    expect(
      normalizeClaimRpcResult({
        status: "claimed",
        lease_token: "11111111-1111-1111-1111-111111111111",
      })
    ).toEqual({
      status: "claimed",
      leaseToken: "11111111-1111-1111-1111-111111111111",
    });

    expect(
      normalizeClaimRpcResult(
        JSON.stringify({ status: "reclaimed", lease_token: "abc" })
      )
    ).toEqual({ status: "reclaimed", leaseToken: "abc" });

    expect(normalizeClaimRpcResult("busy")).toEqual({
      status: "busy",
      leaseToken: null,
    });
  });

  it("formats safe logs without secrets or full tokens", () => {
    const line = formatSafeWebhookLog({
      level: "error",
      msg: "processing_failed",
      eventId: "evt_64b3218e-f65c-45a9-96b0-fe4e293bb879",
      eventType: "payment.succeeded",
      reason: "Payment not found for tracker",
      hasLease: true,
    });
    const parsed = JSON.parse(line);
    expect(parsed.eventIdPrefix).toBe("evt_64b3218e");
    expect(line).not.toContain("fe4e293bb879");
    expect(line.toLowerCase()).not.toContain("signature");
    expect(line.toLowerCase()).not.toContain("secret");
  });
});
