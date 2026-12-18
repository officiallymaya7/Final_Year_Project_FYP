import { StaticCanvas, FabricImage, Textbox } from "fabric";
import QRCode from "qrcode";
import { supabase } from "./supabase";

export interface ParticipantLite {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  organization?: string;
  category?: string;
  [key: string]: any;
}

export interface GenerateResult {
  participantId: string;
  participantName: string;
  fileUrl: string;
}

/** Opaque server-issued QR token payload (check-in compatible after migration 007). */
export const encodeQrToken = (token: string): string => JSON.stringify({ token });

/**
 * @deprecated Legacy colon payload — rejected by secure QR scan. Kept only for
 * decoding historical exports; never use for new card generation.
 */
export const encodeQrPayload = (participantId: string, eventId: string): string =>
  `creavator:${participantId}:${eventId}`;

export const decodeQrPayload = (
  payload: string
): { participantId: string; eventId: string } | null => {
  const parts = payload.split(":");
  if (parts.length === 3 && parts[0] === "creavator")
    return { participantId: parts[1], eventId: parts[2] };
  return null;
};

/** Issue opaque QR credentials via Edge Function (service_role RPC under the hood). */
export async function issueSecureQrTokens(
  eventId: string,
  participantIds: string[]
): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(participantIds.filter(Boolean))];
  if (!eventId || uniqueIds.length === 0) {
    throw new Error("eventId and participantIds required to issue QR credentials");
  }

  const { data, error } = await supabase.functions.invoke("manage-qr-credentials", {
    body: { action: "issue", eventId, participantIds: uniqueIds },
  });

  if (error || !data?.success) {
    throw new Error(
      data?.error ||
        error?.message ||
        "Failed to issue QR credentials. Apply migration 007 and deploy manage-qr-credentials."
    );
  }

  const map = new Map<string, string>();
  for (const r of data.results || []) {
    if (r.success && r.token) map.set(String(r.participantId), String(r.token));
  }
  return map;
}

// ── Core: generate one design for one participant ─────────────────────────────
const generateOne = async (
  baseJson: any,
  participant: ParticipantLite,
  eventId: string,
  canvasWidth: number,
  canvasHeight: number,
  qrTokenByParticipant: Map<string, string>
): Promise<string> => {
  const json = JSON.parse(JSON.stringify(baseJson));

  const staticObjs: any[] = [];
  const dynamicObjs: any[] = [];

  for (const obj of json.objects ?? []) {
    if (obj.data?.dynamicField) {
      dynamicObjs.push(obj);
    } else {
      staticObjs.push(obj);
    }
  }

  const cleanJson = { ...json, objects: staticObjs };
  const el = document.createElement("canvas");
  const sc = new StaticCanvas(el, { width: canvasWidth, height: canvasHeight });
  await sc.loadFromJSON(cleanJson);

  for (const dynObj of dynamicObjs) {
    const fieldKey: string = dynObj.data.dynamicField;

    if (fieldKey === "qr_id") {
      const token = qrTokenByParticipant.get(participant.id);
      if (!token) {
        throw new Error(
          `No secure QR credential for participant ${participant.name || participant.id}. Re-issue via manage-qr-credentials.`
        );
      }
      const qrPayload = encodeQrToken(token);
      const qrDataUrl = await QRCode.toDataURL(qrPayload, { margin: 1, width: 400 });
      const qrImg = await FabricImage.fromURL(qrDataUrl, { crossOrigin: "anonymous" });

      const origWidth = (dynObj.width || 1) * (dynObj.scaleX || 1);
      const origHeight = (dynObj.height || 1) * (dynObj.scaleY || 1);
      qrImg.set({
        left: dynObj.left ?? 0,
        top: dynObj.top ?? 0,
        angle: dynObj.angle ?? 0,
        scaleX: origWidth / (qrImg.width || 1),
        scaleY: origHeight / (qrImg.height || 1),
      });
      sc.add(qrImg);
    } else {
      const value = String(participant[fieldKey] ?? "");

      const freshText = new Textbox(value, {
        left: dynObj.left ?? 0,
        top: dynObj.top ?? 0,
        width: dynObj.width ?? 300,
        fontSize: dynObj.fontSize ?? 24,
        fontWeight: dynObj.fontWeight ?? "normal",
        fontStyle: dynObj.fontStyle ?? "normal",
        underline: dynObj.underline ?? false,
        fill: dynObj.fill ?? "#000000",
        fontFamily: dynObj.fontFamily ?? "Arial",
        textAlign: dynObj.textAlign ?? "left",
        lineHeight: dynObj.lineHeight ?? 1.16,
        charSpacing: dynObj.charSpacing ?? 0,
        backgroundColor: dynObj.backgroundColor ?? "",
        opacity: dynObj.opacity ?? 1,
        scaleX: dynObj.scaleX ?? 1,
        scaleY: dynObj.scaleY ?? 1,
        angle: dynObj.angle ?? 0,
      });
      sc.add(freshText);
    }
  }

  sc.renderAll();
  const dataUrl = sc.toDataURL({ format: "png", multiplier: 1 });
  sc.dispose();
  return dataUrl;
};

// ── Main export ───────────────────────────────────────────────────────────────
export const generateDesignsForAll = async ({
  templateId,
  category,
  canvasJson,
  canvasWidth,
  canvasHeight,
  participants,
  eventId,
  listName,
  onProgress,
}: {
  templateId: string;
  category: string;
  canvasJson: any;
  canvasWidth: number;
  canvasHeight: number;
  participants: ParticipantLite[];
  eventId: string;
  listName: string;
  onProgress?: (done: number, total: number) => void;
}): Promise<GenerateResult[]> => {
  const results: GenerateResult[] = [];

  const needsQr = JSON.stringify(canvasJson || {}).includes('"qr_id"');
  const qrTokenByParticipant = needsQr
    ? await issueSecureQrTokens(
        eventId,
        participants.map((p) => p.id)
      )
    : new Map<string, string>();

  for (let i = 0; i < participants.length; i++) {
    const p = participants[i];

    const dataUrl = await generateOne(
      canvasJson,
      p,
      eventId,
      canvasWidth,
      canvasHeight,
      qrTokenByParticipant
    );

    const blob = await (await fetch(dataUrl)).blob();
    const path = `${eventId}/${listName}/${category}/${p.id}.png`;

    const { error: uploadErr } = await supabase.storage
      .from("designs")
      .upload(path, blob, { contentType: "image/png", upsert: true });
    if (uploadErr) throw uploadErr;

    const { data: urlData } = supabase.storage.from("designs").getPublicUrl(path);

    await supabase.from("design_outputs").upsert(
      {
        template_id: templateId,
        event_id: eventId,
        participant_id: p.id,
        category,
        file_url: urlData.publicUrl,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "template_id,participant_id" }
    );

    results.push({
      participantId: p.id,
      participantName: p.name,
      fileUrl: urlData.publicUrl,
    });

    onProgress?.(i + 1, participants.length);
  }

  return results;
};
