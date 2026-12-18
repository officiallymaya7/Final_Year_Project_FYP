import { describe, expect, it } from "vitest";
import { designTemplates, getTemplateById } from "./designTemplate";

describe("designTemplates", () => {
  it("includes at least 20 editable templates", () => {
    expect(designTemplates.length).toBeGreaterThanOrEqual(20);
  });

  it("every template has unique id, dimensions, and Fabric objects", () => {
    const ids = new Set<string>();
    for (const t of designTemplates) {
      expect(t.id).toBeTruthy();
      expect(ids.has(t.id)).toBe(false);
      ids.add(t.id);
      expect(t.width).toBeGreaterThan(100);
      expect(t.height).toBeGreaterThan(100);
      expect(t.json.background).toBeTruthy();
      expect(t.json.objects.length).toBeGreaterThan(2);
      const types = t.json.objects.map((o) => String(o.type));
      expect(types.some((x) => x === "textbox")).toBe(true);
      // Must not be a single flattened image layer
      expect(types.every((x) => x === "image")).toBe(false);
    }
  });

  it("covers posters, banners, invitations, and social formats", () => {
    const kinds = new Set(designTemplates.map((t) => t.kind));
    expect(kinds.has("Poster")).toBe(true);
    expect(kinds.has("Banner")).toBe(true);
    expect(kinds.has("Invitation")).toBe(true);
    expect(kinds.has("Social")).toBe(true);
  });

  it("resolves templates by id for the editor route", () => {
    const first = designTemplates[0];
    expect(getTemplateById(first.id)?.name).toBe(first.name);
    expect(getTemplateById("missing-id")).toBeUndefined();
  });

  it("includes the premium visual collection with posters and banners", () => {
    const premium = designTemplates.filter((t) => t.id.startsWith("premium-"));
    expect(premium.length).toBeGreaterThanOrEqual(12);
    expect(premium.length).toBeLessThanOrEqual(16);
    expect(premium.some((t) => t.kind === "Poster")).toBe(true);
    expect(premium.some((t) => t.kind === "Banner")).toBe(true);
    for (const id of [
      "premium-dark-futurist-1",
      "premium-cybersec-1",
      "premium-neon-cyberpunk-1",
      "premium-ai-robotics-1",
      "premium-hackathon-banner-1",
      "premium-esports-1",
      "premium-holographic-banner-1",
      "premium-retro-funky-1",
      "premium-uni-fest-bold-1",
      "premium-creative-workshop-1",
      "premium-abstract-geo-1",
      "premium-streetwear-1",
    ]) {
      expect(getTemplateById(id)).toBeDefined();
    }
  });
});
