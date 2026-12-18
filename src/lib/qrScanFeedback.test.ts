import { describe, expect, it } from "vitest";
import {
  classifyScanError,
  scanFeedbackDetail,
  scanFeedbackTitle,
} from "./qrScanFeedback";

describe("qrScanFeedback", () => {
  it("classifies backend errors into professional kinds", () => {
    expect(classifyScanError("This QR belongs to a different event.")).toBe("wrong_event");
    expect(classifyScanError("Unknown or invalid QR token.")).toBe("invalid");
    expect(classifyScanError("QR token has been revoked.")).toBe("revoked");
    expect(classifyScanError("Camera permission denied")).toBe("camera");
    expect(classifyScanError("boom")).toBe("generic");
  });

  it("returns professional titles", () => {
    expect(scanFeedbackTitle("success")).toBe("Check-in Successful");
    expect(scanFeedbackTitle("already")).toBe("Already Checked In");
    expect(scanFeedbackTitle("invalid")).toBe("Invalid QR Code");
    expect(scanFeedbackTitle("wrong_event")).toBe(
      "This QR Code Belongs to Another Event"
    );
    expect(scanFeedbackTitle("camera")).toBe("Camera Permission Required");
    expect(scanFeedbackTitle("generic")).toMatch(/Unable to Complete Check-in/i);
  });

  it("never exposes raw developer jargon in details for known kinds", () => {
    expect(scanFeedbackDetail("invalid")).not.toMatch(/Brevo|dry-run|RPC/i);
    expect(scanFeedbackDetail("already")).toMatch(/already checked in/i);
  });
});

describe("scanner concurrency guard pattern", () => {
  it("only allows one in-flight check-in at a time", async () => {
    let inFlight = false;
    let calls = 0;
    const handleScan = async () => {
      if (inFlight) return;
      inFlight = true;
      calls += 1;
      await new Promise((r) => setTimeout(r, 20));
      inFlight = false;
    };

    await Promise.all([handleScan(), handleScan(), handleScan()]);
    expect(calls).toBe(1);
  });
});
