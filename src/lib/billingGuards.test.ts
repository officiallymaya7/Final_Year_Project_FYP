import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  canCompleteWebhookLease,
  hasPermanentLegacyAccess,
  isPaymentEligibleForActivation,
  nextRenewalPeriodEnd,
  parseWebhookClaim,
  providerReferencesMatchIdentity,
  readPlanLimit,
} from "./billingGuards";

const root = resolve(__dirname, "../..");
const sql005 = readFileSync(
  resolve(root, "supabase/proposed_migrations/005_safepay_billing_and_sandbox.sql"),
  "utf8"
);
const sql006 = readFileSync(
  resolve(root, "supabase/proposed_migrations/006_entitlement_rls_corrections.sql"),
  "utf8"
);

describe("billingGuards — payment activation", () => {
  it("rejects pending/failed/unverified payments", () => {
    expect(isPaymentEligibleForActivation({ status: "pending", verified_at: null })).toEqual({
      ok: false,
      reason: "unverified_status:pending",
    });
    expect(isPaymentEligibleForActivation({ status: "failed", verified_at: null })).toEqual({
      ok: false,
      reason: "unverified_status:failed",
    });
    expect(
      isPaymentEligibleForActivation({ status: "succeeded", verified_at: null })
    ).toEqual({ ok: false, reason: "missing_verified_at" });
  });

  it("allows verified succeeded and already-linked retries", () => {
    expect(
      isPaymentEligibleForActivation({
        status: "succeeded",
        verified_at: "2026-04-16T00:00:00Z",
      })
    ).toEqual({ ok: true });
    expect(
      isPaymentEligibleForActivation({
        status: "pending",
        verified_at: null,
        subscription_id: "sub-1",
      })
    ).toEqual({ ok: true });
  });

  it("blocks provider_reference linking across mismatched identities", () => {
    const base = {
      user_id: "u1",
      plan_id: "p1",
      amount: 100,
      currency: "PKR",
      is_sandbox: false,
    };
    expect(providerReferencesMatchIdentity(base, { ...base })).toBe(true);
    expect(
      providerReferencesMatchIdentity(base, { ...base, user_id: "u2" })
    ).toBe(false);
    expect(
      providerReferencesMatchIdentity(base, { ...base, amount: 200 })
    ).toBe(false);
    expect(
      providerReferencesMatchIdentity(base, { ...base, is_sandbox: true })
    ).toBe(false);
  });

  it("extends renewal from existing period and does not shrink", () => {
    const now = new Date("2026-06-01T00:00:00Z");
    const future = new Date("2026-06-20T00:00:00Z");
    const extended = nextRenewalPeriodEnd(future, now);
    expect(extended.toISOString()).toBe("2026-07-20T00:00:00.000Z");

    const fromNow = nextRenewalPeriodEnd(new Date("2026-05-01T00:00:00Z"), now);
    expect(fromNow.toISOString()).toBe("2026-07-01T00:00:00.000Z");
  });
});

describe("billingGuards — legacy + quotas + lease", () => {
  it("never restores legacy after a non-demo plan existed", () => {
    expect(
      hasPermanentLegacyAccess({ legacyFlag: true, hadNonDemoSubscription: false })
    ).toBe(true);
    expect(
      hasPermanentLegacyAccess({ legacyFlag: true, hadNonDemoSubscription: true })
    ).toBe(false);
    expect(
      hasPermanentLegacyAccess({ legacyFlag: false, hadNonDemoSubscription: false })
    ).toBe(false);
  });

  it("only accepts canonical plan limit keys", () => {
    const limits = { events_per_month: 1, participants: 50, emails_per_month: 20 };
    expect(readPlanLimit(limits, "events_per_month")).toBe(1);
    expect(readPlanLimit(limits, "participants")).toBe(50);
    expect(readPlanLimit({ events_per_month: null }, "events_per_month")).toBeNull();
    expect(() => readPlanLimit(limits, "max_emails")).toThrow(/Invalid plan limit key/);
  });

  it("requires matching lease token to complete or fail a claim", () => {
    const token = "11111111-1111-1111-1111-111111111111";
    expect(
      canCompleteWebhookLease({
        workerToken: token,
        currentToken: token,
        status: "processing",
      })
    ).toBe(true);
    expect(
      canCompleteWebhookLease({
        workerToken: token,
        currentToken: "22222222-2222-2222-2222-222222222222",
        status: "processing",
      })
    ).toBe(false);
    expect(
      canCompleteWebhookLease({
        workerToken: token,
        currentToken: token,
        status: "processed",
      })
    ).toBe(false);
  });

  it("parses jsonb claim payloads with lease_token", () => {
    expect(
      parseWebhookClaim({
        status: "claimed",
        lease_token: "aaa",
      })
    ).toEqual({ status: "claimed", leaseToken: "aaa" });
    expect(parseWebhookClaim("busy")).toEqual({ status: "busy", leaseToken: null });
  });
});

describe("migrations 005/006 SQL contracts", () => {
  it("005: conditional revoke, verified activation, lease tokens, public revoke", () => {
    expect(sql005).toMatch(/pg_get_function_identity_arguments\(p\.oid\) = 'text, text, text, jsonb'/);
    expect(sql005).toMatch(/Payment not verified/);
    expect(sql005).not.toMatch(/if v_pay\.status is distinct from 'succeeded' and v_pay\.verified_at is null then\s+null;/);
    expect(sql005).toMatch(/lease_token/);
    expect(sql005).toMatch(/Provider reference conflict/);
    expect(sql005).toMatch(/\+ interval '30 days'/);
    expect(sql005).toMatch(/revoke all on public\.payments from public/);
    expect(sql005).toMatch(/legacy_billing_access = false/);
  });

  it("006: permanent legacy, self/admin helpers, move quota, email reserve, canonical keys", () => {
    expect(sql006).toMatch(/hadNever|never activated|NEVER activated|coalesce\(s\.is_demo, false\) = false/i);
    expect(sql006).toMatch(/assert_entitlement_subject_access/);
    expect(sql006).toMatch(/before insert or update of event_id on public\.participants/);
    expect(sql006).toMatch(/reserve_email_quota/);
    expect(sql006).toMatch(/email_quota_usage/);
    expect(sql006).toMatch(/events_per_month.*participants.*emails_per_month/s);
    expect(sql006).toMatch(/udt_name = 'uuid'/);
    expect(sql006).toMatch(/information_schema\.columns/);
  });
});
