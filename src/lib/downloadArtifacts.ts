import { jsPDF } from "jspdf";
import JSZip from "jszip";

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export async function downloadPng(dataUrl: string, filename: string) {
  const blob = await dataUrlToBlob(dataUrl);
  triggerBlobDownload(blob, filename.endsWith(".png") ? filename : `${filename}.png`);
}

/** Landscape/portrait PDF sized to the PNG aspect ratio (one image per page). */
export async function downloadPngAsPdf(dataUrl: string, filename: string) {
  const img = await loadImage(dataUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const landscape = w >= h;
  const pdf = new jsPDF({
    orientation: landscape ? "landscape" : "portrait",
    unit: "pt",
    format: "a4",
  });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 24;
  const maxW = pageW - margin * 2;
  const maxH = pageH - margin * 2;
  const scale = Math.min(maxW / w, maxH / h);
  const drawW = w * scale;
  const drawH = h * scale;
  const x = (pageW - drawW) / 2;
  const y = (pageH - drawH) / 2;
  pdf.addImage(dataUrl, "PNG", x, y, drawW, drawH);
  pdf.save(filename.endsWith(".pdf") ? filename : `${filename}.pdf`);
}

export async function downloadManyAsZip(
  items: { dataUrl: string; entryName: string }[],
  zipName: string,
  onProgress?: (done: number, total: number) => void
) {
  const zip = new JSZip();
  for (let i = 0; i < items.length; i++) {
    const blob = await dataUrlToBlob(items[i].dataUrl);
    zip.file(items[i].entryName, blob);
    onProgress?.(i + 1, items.length);
  }
  const content = await zip.generateAsync({ type: "blob" });
  triggerBlobDownload(content, zipName.endsWith(".zip") ? zipName : `${zipName}.zip`);
}

export async function downloadManyPngsAsPdf(
  items: { dataUrl: string; label?: string }[],
  filename: string,
  onProgress?: (done: number, total: number) => void
) {
  if (items.length === 0) return;
  const first = await loadImage(items[0].dataUrl);
  const landscape = (first.naturalWidth || first.width) >= (first.naturalHeight || first.height);
  const pdf = new jsPDF({
    orientation: landscape ? "landscape" : "portrait",
    unit: "pt",
    format: "a4",
  });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 24;

  for (let i = 0; i < items.length; i++) {
    if (i > 0) pdf.addPage();
    const img = await loadImage(items[i].dataUrl);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const maxW = pageW - margin * 2;
    const maxH = pageH - margin * 2;
    const scale = Math.min(maxW / w, maxH / h);
    const drawW = w * scale;
    const drawH = h * scale;
    pdf.addImage(items[i].dataUrl, "PNG", (pageW - drawW) / 2, (pageH - drawH) / 2, drawW, drawH);
    onProgress?.(i + 1, items.length);
  }
  pdf.save(filename.endsWith(".pdf") ? filename : `${filename}.pdf`);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load image for PDF"));
    img.src = src;
  });
}

export function isValidEmailFormat(email: string | null | undefined): boolean {
  if (!email) return false;
  const t = email.trim();
  // Format check only — does not prove the mailbox exists.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t);
}
