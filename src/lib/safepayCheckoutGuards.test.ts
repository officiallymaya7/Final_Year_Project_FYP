import { describe, expect, it } from "vitest";
import {
  assertOnlySupportedSessionMetadata,
  buildHostedCheckoutUrl,
  buildPaymentSessionMetadata,
  describeEnvPresence,
  extractPassportToken,
  extractSafepayStatusErrors,
  extractTrackerToken,
  formatSafeCheckoutLog,
  resolvePublicKeyFromEnv,
  sanitizeProviderErrorDetail,
  toMinorUnits,
  userSafeCheckoutMessage,
} from "../../supabase/functions/_shared/safepayCheckoutGuards";

describe("safepayCheckoutGuards — env + amounts", () => {
  it("resolves public API key from SAFEPAY_PUBLIC_KEY or SAFEPAY_API_KEY", () => {
    expect(
      resolvePublicKeyFromEnv({ SAFEPAY_PUBLIC_KEY: " sec_abc ", SAFEPAY_API_KEY: "sec_other" })
    ).toBe("sec_abc");
    expect(resolvePublicKeyFromEnv({ SAFEPAY_API_KEY: "sec_only" })).toBe("sec_only");
  });

  it("describes env presence without secret values", () => {
    const env = describeEnvPresence({
      publicKey: "sec_test-key",
      secretKey: "supersecret",
      webhookSecret: "whsec",
      environment: "sandbox",
      intent: "CYBERSOURCE",
    });
    expect(env.hasPublicKey).toBe(true);
    expect(env.hasSecretKey).toBe(true);
    expect(env.publicKeyLooksLikeApiKey).toBe(true);
    expect(JSON.stringify(env)).not.toContain("supersecret");
    expect(JSON.stringify(env)).not.toContain("whsec");
  });

  it("converts major PKR amounts to paisa", () => {
    expect(toMinorUnits(8120)).toBe(812000);
    expect(toMinorUnits(27720)).toBe(2772000);
    expect(toMinorUnits(100)).toBe(10000);
    expect(() => toMinorUnits(-1)).toThrow(/Invalid amount/);
  });

  it("only sends Safepay-supported session metadata keys", () => {
    const meta = buildPaymentSessionMetadata("creo-order-1");
    expect(meta).toEqual({ source: "hosted", order_id: "creo-order-1" });
    expect(assertOnlySupportedSessionMetadata(meta as Record<string, unknown>)).toEqual([]);
    expect(
      assertOnlySupportedSessionMetadata({
        ...meta,
        creovator_user: "abc",
        plan_code: "pro",
      })
    ).toEqual(["creovator_user", "plan_code"]);
  });
});

describe("safepayCheckoutGuards — provider parsing", () => {
  it("extracts tracker.token from Payments 2.0 session response", () => {
    const session = {
      data: {
        tracker: {
          token: "track_4f7d7e2d-ee05-44e3-81b7-6f6f2cca9727",
          state: "TRACKER_STARTED",
        },
      },
      status: { errors: [], message: "success" },
    };
    expect(extractTrackerToken(session)).toBe(
      "track_4f7d7e2d-ee05-44e3-81b7-6f6f2cca9727"
    );
  });

  it("extracts passport data string token", () => {
    expect(extractPassportToken({ data: "xnTyRgITVcHlyeKT2cf59==" })).toBe(
      "xnTyRgITVcHlyeKT2cf59=="
    );
  });

  it("sanitizes provider errors and builds user-safe messages", () => {
    const detail = extractSafepayStatusErrors({
      status: {
        errors: ["invalid merchant_api_key sec_abc-def-123"],
        message: "failed",
      },
    });
    expect(detail).toContain("sec_[redacted]");
    expect(detail).not.toContain("sec_abc");

    expect(
      userSafeCheckoutMessage({ step: "session", httpStatus: 401 })
    ).toMatch(/API credentials/i);
    expect(
      userSafeCheckoutMessage({ step: "session", detail: "currency not supported" })
    ).toMatch(/currency not supported/);
  });

  it("builds hosted checkout URL for sandbox embedded flow", () => {
    const url = buildHostedCheckoutUrl({
      checkoutBase: "https://sandbox.api.getsafepay.com",
      environment: "sandbox",
      tracker: "track_abc",
      tbt: "tbt_value",
      redirectUrl: "https://app.example/payment?status=return",
      cancelUrl: "https://app.example/payment?status=cancelled",
      orderId: "creo-order-1",
    });
    expect(url.startsWith("https://sandbox.api.getsafepay.com/embedded/")).toBe(true);
    expect(url).toContain("environment=sandbox");
    expect(url).toContain("tracker=track_abc");
    expect(url).toContain("source=hosted");
    expect(url).toContain("redirect_url=");
  });

  it("formats safe checkout logs without secrets", () => {
    const line = formatSafeCheckoutLog({
      level: "error",
      msg: "safepay_session_http_error",
      httpStatus: 401,
      detail: "bad key Bearer abcdef0123456789abcdef0123456789",
      env: {
        hasPublicKey: true,
        hasSecretKey: true,
        hasWebhookSecret: false,
        environment: "sandbox",
        publicKeyLooksLikeApiKey: true,
        intent: "CYBERSOURCE",
      },
    });
    expect(line).toContain('"httpStatus":401');
    expect(line.toLowerCase()).not.toContain("abcdef0123456789");
    expect(sanitizeProviderErrorDetail("track_deadbeef-1234")).toContain("track_[redacted]");
  });
});
