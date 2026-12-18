/** Pure helpers for Design Studio editor background / color UX */

export const isHexColor = (v: string) =>
  /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test((v || "").trim());

export const normalizeHex = (v: string) => {
  const t = (v || "").trim();
  if (/^#[0-9A-Fa-f]{3}$/.test(t)) {
    return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`;
  }
  return t;
};

/** Detect full-bleed rects that act as template background layers. */
export function isFullBleedBackgroundRect(
  obj: { type?: string; left?: number; top?: number; width?: number; height?: number; scaleX?: number; scaleY?: number },
  canvasW: number,
  canvasH: number
): boolean {
  if (obj.type !== "rect") return false;
  const left = obj.left ?? 0;
  const top = obj.top ?? 0;
  const ow = (obj.width || 0) * (obj.scaleX || 1);
  const oh = (obj.height || 0) * (obj.scaleY || 1);
  return (
    Math.abs(left) < 4 &&
    Math.abs(top) < 4 &&
    ow >= canvasW * 0.92 &&
    oh >= canvasH * 0.92
  );
}

export function fitPreviewScale(
  canvasW: number,
  canvasH: number,
  availW: number,
  availH: number
): number {
  if (canvasW <= 0 || canvasH <= 0) return 1;
  const next = Math.min(availW / canvasW, availH / canvasH, 1);
  return Number.isFinite(next) && next > 0 ? next : 1;
}
