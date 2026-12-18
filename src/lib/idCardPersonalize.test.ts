import { describe, expect, it } from "vitest";
import {
  assertExportableQrToken,
  assertIdCardBindingsPresent,
  collectDynamicFieldsFromJson,
  encodeQrToken,
  PREVIEW_QR_TOKEN,
  resolveOrganizationField,
} from "./idCardPersonalize";
import { isValidEmailFormat } from "./downloadArtifacts";
import { mapIdCardAttachments } from "./emailContentFormat";

describe("idCardPersonalize", () => {
  it("prefers participant organization over organizer, never invents", () => {
    expect(resolveOrganizationField("Acme Corp", "Host Org")).toBe("Acme Corp");
    expect(resolveOrganizationField("", "Host Org")).toBe("Host Org");
    expect(resolveOrganizationField(null, null)).toBe("");
    expect(resolveOrganizationField("  ", "  ")).toBe("");
  });

  it("encodes opaque QR tokens", () => {
    expect(JSON.parse(encodeQrToken("abc"))).toEqual({ token: "abc" });
  });

  it("rejects preview QR tokens for export", () => {
    expect(() => assertExportableQrToken(PREVIEW_QR_TOKEN)).toThrow(/preview/i);
    expect(() => assertExportableQrToken("")).toThrow(/missing/i);
    expect(assertExportableQrToken("real-token-abc")).toBe("real-token-abc");
  });

  it("collects dynamicField bindings from Fabric-like JSON", () => {
    const json = {
      objects: [
        { type: "textbox", text: "Lareb", data: { dynamicField: "name" } },
        { type: "image", data: { dynamicField: "qr_id" } },
        { type: "rect" },
      ],
    };
    expect(collectDynamicFieldsFromJson(json).sort()).toEqual(["name", "qr_id"]);
  });

  it("fails when name or qr bindings are missing", () => {
    expect(() =>
      assertIdCardBindingsPresent({ objects: [{ data: { dynamicField: "name" } }] })
    ).toThrow(/QR/i);
    expect(() =>
      assertIdCardBindingsPresent({ objects: [{ data: { dynamicField: "qr_id" } }] })
    ).toThrow(/Name/i);
    expect(() =>
      assertIdCardBindingsPresent({
        objects: [
          { data: { dynamicField: "name" } },
          { data: { dynamicField: "qr_id" } },
        ],
      })
    ).not.toThrow();
  });

  it("maps each attachment to the matching participant only", () => {
    const mapped = mapIdCardAttachments([
      {
        participantId: "1",
        participantName: "Lareb",
        email: "a@x.com",
        fileUrl: "data:png,lareb",
      },
      {
        participantId: "2",
        participantName: "Maya",
        email: "b@x.com",
        fileUrl: "data:png,maya",
      },
      {
        participantId: "3",
        participantName: "Saira",
        email: null,
        fileUrl: "data:png,saira",
      },
    ]);
    expect(mapped).toHaveLength(2);
    expect(mapped[0]).toMatchObject({
      participantId: "1",
      email: "a@x.com",
      fileUrl: "data:png,lareb",
    });
    expect(mapped[1]).toMatchObject({
      participantId: "2",
      email: "b@x.com",
      fileUrl: "data:png,maya",
    });
    expect(mapped[0].fileUrl).not.toBe(mapped[1].fileUrl);
  });
});

describe("email format validation", () => {
  it("checks format only", () => {
    expect(isValidEmailFormat("a@b.co")).toBe(true);
    expect(isValidEmailFormat("not-an-email")).toBe(false);
    expect(isValidEmailFormat("")).toBe(false);
    expect(isValidEmailFormat(null)).toBe(false);
  });
});

describe("Fabric 6 serialization contract", () => {
  it("documents that canvas.toJSON ignores propertiesToInclude (arity 0)", async () => {
    const fabric = await import("fabric");
    // Fabric 6: StaticCanvas.toJSON() takes no args and calls toObject() bare.
    expect(fabric.StaticCanvas.prototype.toJSON.length).toBe(0);
    expect(fabric.StaticCanvas.prototype.toObject.length).toBeGreaterThanOrEqual(0);
    // Our templates must use toObject(["data"]) — verified via source guards elsewhere.
  });

  it("simulates dropped vs preserved dynamicField bindings", () => {
    const withData = {
      objects: [
        { type: "textbox", text: "Lareb", data: { dynamicField: "name" } },
        { type: "image", data: { dynamicField: "qr_id" } },
      ],
    };
    const droppedLikeToJSON = {
      objects: withData.objects.map(({ data: _d, ...rest }) => rest),
    };
    expect(collectDynamicFieldsFromJson(withData)).toEqual(["name", "qr_id"]);
    expect(collectDynamicFieldsFromJson(droppedLikeToJSON)).toEqual([]);
    expect(() => assertIdCardBindingsPresent(droppedLikeToJSON)).toThrow();
  });
});
