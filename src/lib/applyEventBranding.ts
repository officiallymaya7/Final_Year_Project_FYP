import type { EventBrandKit } from "@/lib/eventBrandKit";

/** Shared branding helpers for posters, banners, ID cards and certificates. */
export function brandColors(kit: EventBrandKit | null | undefined) {
  return {
    primary: kit?.primary_color || "#F9BB1E",
    secondary: kit?.secondary_color || "#1E3A8A",
    accent: kit?.accent_color || "#0F0A1F",
    fontHeading: kit?.font_heading || "Arial",
    fontBody: kit?.font_body || "Arial",
    logoUrl: kit?.logo_url || null,
    pattern: kit?.pattern || "none",
  };
}

export function withBrandedAccent<T extends { accentColor: string }>(
  templates: T[],
  kit: EventBrandKit | null | undefined
): T[] {
  if (!kit?.primary_color) return templates;
  return templates.map((t, i) =>
    i === 0 ? { ...t, accentColor: kit.primary_color } : t
  );
}
