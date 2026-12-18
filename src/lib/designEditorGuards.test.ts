import { describe, expect, it } from "vitest";
import {
  fitPreviewScale,
  isFullBleedBackgroundRect,
  isHexColor,
  normalizeHex,
} from "./designEditorGuards";

describe("designEditorGuards", () => {
  it("validates and normalizes HEX colors", () => {
    expect(isHexColor("#fff")).toBe(true);
    expect(isHexColor("#FFFFFF")).toBe(true);
    expect(isHexColor("red")).toBe(false);
    expect(normalizeHex("#0f0")).toBe("#00ff00");
    expect(normalizeHex("#112233")).toBe("#112233");
  });

  it("detects full-bleed background rectangles", () => {
    expect(
      isFullBleedBackgroundRect(
        { type: "rect", left: 0, top: 0, width: 800, height: 1000 },
        800,
        1000
      )
    ).toBe(true);
    expect(
      isFullBleedBackgroundRect(
        { type: "rect", left: 60, top: 90, width: 200, height: 40 },
        800,
        1000
      )
    ).toBe(false);
    expect(
      isFullBleedBackgroundRect(
        { type: "textbox", left: 0, top: 0, width: 800, height: 1000 },
        800,
        1000
      )
    ).toBe(false);
  });

  it("fits preview scale without exceeding 1 (export resolution stays native)", () => {
    expect(fitPreviewScale(1200, 800, 600, 400)).toBe(0.5);
    expect(fitPreviewScale(400, 300, 800, 600)).toBe(1);
  });
});
