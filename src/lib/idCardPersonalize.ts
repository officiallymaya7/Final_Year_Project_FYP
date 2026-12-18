import QRCode from "qrcode";
import { FabricImage, type StaticCanvas } from "fabric";

export type IdCardEventContext = {
  eventName: string;
  /** Organizer / host organization (never venue). */
  organizerOrganization?: string | null;
  logoUrl?: string | null;
};

export type IdCardParticipant = {
  id: string;
  name: string;
  email?: string | null;
  organization?: string | null;
  category?: string | null;
};

export type PersonalizeResult = {
  appliedFields: string[];
  nameApplied: boolean;
  qrApplied: boolean;
  qrPayload: string;
};

/** Never embed this in exported participant credentials. */
export const PREVIEW_QR_TOKEN = "preview-token-not-for-checkin";

/** Participant organization first; else organizer organization. Never venue. */
export function resolveOrganizationField(
  participantOrg: string | null | undefined,
  organizerOrg: string | null | undefined
): string {
  const p = (participantOrg || "").trim();
  if (p) return p;
  return (organizerOrg || "").trim();
}

export function encodeQrToken(token: string): string {
  return JSON.stringify({ token });
}

export function assertExportableQrToken(token: string): string {
  const t = (token || "").trim();
  if (!t) {
    throw new Error("Missing QR credential for this participant.");
  }
  if (t === PREVIEW_QR_TOKEN || t.toLowerCase().includes("preview-token")) {
    throw new Error("Cannot export a preview QR as a participant credential.");
  }
  return t;
}

/** Collect dynamicField keys from a Fabric canvas JSON object graph. */
export function collectDynamicFieldsFromJson(canvasJson: unknown): string[] {
  const fields: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    const data = obj.data as { dynamicField?: string } | undefined;
    if (data?.dynamicField) fields.push(String(data.dynamicField));
    if (Array.isArray(obj.objects)) {
      for (const child of obj.objects) walk(child);
    }
  };
  walk(canvasJson);
  return fields;
}

export function assertIdCardBindingsPresent(canvasJson: unknown): void {
  const fields = new Set(collectDynamicFieldsFromJson(canvasJson));
  if (!fields.has("name")) {
    throw new Error(
      "ID card template is missing a Name field binding. Re-apply a template or add a Name dynamic field."
    );
  }
  if (!fields.has("qr_id")) {
    throw new Error(
      "ID card template is missing a QR field binding. Re-apply a template that includes a QR code."
    );
  }
}

export async function makeQrDataUrl(payload: string): Promise<string> {
  return QRCode.toDataURL(payload, {
    margin: 1,
    width: 400,
    color: { dark: "#000000", light: "#ffffff" },
  });
}

/**
 * Personalize a loaded Fabric canvas in-place for one participant.
 * Keeps fonts/colors/sizes/positions and dynamicField bindings.
 * Omits optional fields with no value (removes those objects).
 */
export async function personalizeLoadedIdCardCanvas(
  canvas: StaticCanvas,
  opts: {
    participant: IdCardParticipant;
    event: IdCardEventContext;
    qrToken: string;
    requireBindings?: boolean;
  }
): Promise<PersonalizeResult> {
  const qrToken = assertExportableQrToken(opts.qrToken);
  const requireBindings = opts.requireBindings !== false;

  const org = resolveOrganizationField(
    opts.participant.organization,
    opts.event.organizerOrganization
  );
  const category = (opts.participant.category || "").trim();
  const email = (opts.participant.email || "").trim();
  const eventName = (opts.event.eventName || "").trim();
  const name = (opts.participant.name || "").trim();

  const values: Record<string, string> = {
    name,
    event_name: eventName,
    organization: org,
    category,
    email,
  };
  const optionalKeys = new Set(["organization", "category", "email", "logo"]);

  const qrPayload = encodeQrToken(qrToken);
  const qrDataUrl = await makeQrDataUrl(qrPayload);
  const toRemove: any[] = [];
  const objs = [...canvas.getObjects()];
  const appliedFields: string[] = [];
  let nameApplied = false;
  let qrApplied = false;

  for (const obj of objs) {
    const field = (obj as any).data?.dynamicField as string | undefined;
    if (!field) continue;

    if (field === "qr_id") {
      await replaceImageObject(canvas, obj, qrDataUrl, "qr_id");
      qrApplied = true;
      appliedFields.push("qr_id");
      continue;
    }

    if (field === "logo") {
      if (!opts.event.logoUrl) {
        toRemove.push(obj);
        continue;
      }
      await replaceImageObject(canvas, obj, opts.event.logoUrl, "logo");
      appliedFields.push("logo");
      continue;
    }

    if (optionalKeys.has(field) && !(values[field] || "").trim()) {
      toRemove.push(obj);
      continue;
    }

    if (typeof (obj as any).set === "function" && "text" in obj) {
      (obj as any).set("text", values[field] ?? "");
      (obj as any).set("data", { ...((obj as any).data || {}), dynamicField: field });
      appliedFields.push(field);
      if (field === "name") nameApplied = true;
    }
  }

  for (const obj of toRemove) {
    canvas.remove(obj);
  }
  canvas.renderAll();

  if (requireBindings) {
    if (!nameApplied) {
      throw new Error(
        `Could not personalize name for ${opts.participant.name || "participant"}. Template bindings may be missing.`
      );
    }
    if (!qrApplied) {
      throw new Error(
        `Could not personalize QR for ${opts.participant.name || "participant"}. Template bindings may be missing.`
      );
    }
  }

  return { appliedFields, nameApplied, qrApplied, qrPayload };
}

async function replaceImageObject(
  canvas: StaticCanvas,
  obj: any,
  url: string,
  field: string
) {
  const left = obj.left ?? 0;
  const top = obj.top ?? 0;
  const angle = obj.angle ?? 0;
  const targetW = (obj.width || 1) * (obj.scaleX || 1);
  const targetH = (obj.height || 1) * (obj.scaleY || 1);
  canvas.remove(obj);
  const img = await FabricImage.fromURL(url, { crossOrigin: "anonymous" });
  img.set({
    left,
    top,
    angle,
    scaleX: targetW / (img.width || 1),
    scaleY: targetH / (img.height || 1),
    data: { dynamicField: field },
  });
  canvas.add(img);
}
