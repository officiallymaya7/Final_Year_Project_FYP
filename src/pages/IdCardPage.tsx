import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, Loader2, CheckCircle2, Download, RefreshCw, Mail,
  Type, Square, Circle as CircleIcon, Image as ImageIcon, Trash2, Copy,
  ChevronsUp, ChevronsDown, Wand2, FileText,
} from "lucide-react";
import { Canvas, StaticCanvas, Textbox, Rect, Circle, FabricImage } from "fabric";
import { supabase } from "../lib/supabase";
import { toast } from "sonner";
import { fetchBrandKit, type EventBrandKit } from "@/lib/eventBrandKit";
import {
  downloadManyAsZip,
  downloadManyPngsAsPdf,
  downloadPng,
  downloadPngAsPdf,
  isValidEmailFormat,
} from "@/lib/downloadArtifacts";
import {
  assertExportableQrToken,
  assertIdCardBindingsPresent,
  encodeQrToken,
  makeQrDataUrl,
  personalizeLoadedIdCardCanvas,
  PREVIEW_QR_TOKEN,
  resolveOrganizationField,
  type IdCardEventContext,
} from "@/lib/idCardPersonalize";
import { mapIdCardAttachments } from "@/lib/emailContentFormat";

// ─── Types ────────────────────────────────────────────────────────────────────
interface Participant {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  organization?: string;
  category?: string;
  list_name?: string;
}

interface GenerateResult {
  participantId: string;
  participantName: string;
  fileUrl: string;
  email?: string | null;
}

interface IdCardTemplate {
  key: string;
  name: string;
  accentColor: string;
  build: (ctx: PreviewContext) => Promise<any>;
  width: number;
  height: number;
}

type PreviewContext = {
  sampleName: string;
  eventName: string;
  organization?: string;
  category?: string;
  email?: string;
  logoUrl?: string | null;
  accentColor?: string;
  headerColor?: string;
};

const issueQrTokens = async (eventId: string, participantIds: string[]) => {
  const { data, error } = await supabase.functions.invoke("manage-qr-credentials", {
    body: { action: "issue", eventId, participantIds },
  });
  if (error || !data?.success) {
    throw new Error(data?.error || error?.message || "Failed to issue QR credentials");
  }
  const map = new Map<string, string>();
  for (const r of data.results || []) {
    if (r.success && r.token) map.set(String(r.participantId), String(r.token));
  }
  return map;
};

/** Dynamic binding preserved; styles remain editable in the editor. */
const dyn = (obj: any, fieldKey: string) => {
  obj.set("data", { dynamicField: fieldKey });
  return obj;
};

const W = 1011, H = 638;

const buildTemplateCanvas = async (
  bg: string,
  headerColor: string,
  accentColor: string,
  textColor: string,
  subColor: string,
  footerText: string,
  qrBg: string,
  headerSub: string,
  layoutStyle: "left-panel" | "top-bar" | "full-dark",
  ctx: PreviewContext,
): Promise<any> => {
  const canvasEl = document.createElement("canvas");
  canvasEl.width = W;
  canvasEl.height = H;
  const sc = new StaticCanvas(canvasEl, { width: W, height: H, backgroundColor: bg });

  const eventText = (ctx.eventName || "").trim() || "Event";
  const nameText = (ctx.sampleName || "").trim() || "Participant";
  const orgText = (ctx.organization || "").trim();
  const catText = (ctx.category || "").trim();
  const emailText = (ctx.email || "").trim();
  const qrUrl = await makeQrDataUrl(encodeQrToken(PREVIEW_QR_TOKEN));

  const addOptionalText = (text: string, props: ConstructorParameters<typeof Textbox>[1], field: string) => {
    if (!text) return;
    sc.add(dyn(new Textbox(text, props), field));
  };

  if (layoutStyle === "top-bar") {
    sc.add(new Rect({ left: 0, top: 0, width: W, height: 130, fill: headerColor }));
    sc.add(new Rect({ left: 0, top: 130, width: W, height: 6, fill: accentColor }));
    sc.add(dyn(new Textbox(eventText, { left: 36, top: 26, width: 620, fontSize: 26, fontWeight: "bold", fill: "#FFFFFF", fontFamily: "Arial" }), "event_name"));
    sc.add(new Textbox(headerSub, { left: 36, top: 70, width: 450, fontSize: 14, fill: footerText, fontFamily: "Arial" }));
    if (ctx.logoUrl) {
      try {
        const logo = await FabricImage.fromURL(ctx.logoUrl, { crossOrigin: "anonymous" });
        logo.scaleToHeight(56);
        logo.set({ left: W - 100, top: 36 });
        dyn(logo, "logo");
        sc.add(logo);
      } catch { /* omit broken logo */ }
    }
    sc.add(dyn(new Textbox(nameText, { left: 36, top: 185, width: 640, fontSize: 40, fontWeight: "bold", fill: textColor, fontFamily: "Arial" }), "name"));
    addOptionalText(orgText, { left: 36, top: 255, width: 640, fontSize: 18, fill: subColor, fontFamily: "Arial" }, "organization");
    addOptionalText(catText, { left: 36, top: 292, width: 400, fontSize: 16, fill: accentColor, fontFamily: "Arial" }, "category");
    addOptionalText(emailText, { left: 36, top: 330, width: 640, fontSize: 13, fill: subColor, fontFamily: "Arial" }, "email");
    sc.add(new Rect({ left: 750, top: 155, width: 220, height: 220, fill: qrBg, rx: 8, ry: 8 }));
    const qrImg = await FabricImage.fromURL(qrUrl, { crossOrigin: "anonymous" });
    qrImg.scaleToWidth(200);
    qrImg.set({ left: 760, top: 165 });
    dyn(qrImg, "qr_id");
    sc.add(qrImg);
    sc.add(new Rect({ left: 0, top: H - 52, width: W, height: 52, fill: headerColor }));
    sc.add(new Textbox("Present this card at check-in", { left: 36, top: H - 36, width: 600, fontSize: 12, fill: footerText, fontFamily: "Arial" }));
  } else if (layoutStyle === "left-panel") {
    sc.add(new Rect({ left: 0, top: 0, width: 195, height: H, fill: headerColor }));
    sc.add(new Rect({ left: 195, top: 0, width: W - 195, height: 7, fill: accentColor }));
    sc.add(new Rect({ left: 195, top: 0, width: 7, height: H, fill: accentColor }));
    sc.add(dyn(new Textbox(eventText, { left: 8, top: 82, width: 178, fontSize: 18, fontWeight: "bold", fill: "#FFFFFF", textAlign: "center", fontFamily: "Arial" }), "event_name"));
    sc.add(new Textbox(headerSub, { left: 8, top: 145, width: 178, fontSize: 12, fill: footerText, textAlign: "center", fontFamily: "Arial" }));
    sc.add(dyn(new Textbox(nameText, { left: 222, top: 78, width: 555, fontSize: 36, fontWeight: "bold", fill: textColor, fontFamily: "Arial" }), "name"));
    addOptionalText(orgText, { left: 222, top: 148, width: 555, fontSize: 18, fill: subColor, fontFamily: "Arial" }, "organization");
    addOptionalText(catText, { left: 222, top: 185, width: 400, fontSize: 16, fill: accentColor, fontFamily: "Arial" }, "category");
    addOptionalText(emailText, { left: 222, top: 223, width: 555, fontSize: 13, fill: subColor, fontFamily: "Arial" }, "email");
    sc.add(new Rect({ left: 630, top: 262, width: 185, height: 185, fill: qrBg, rx: 6, ry: 6 }));
    const qrImg = await FabricImage.fromURL(qrUrl, { crossOrigin: "anonymous" });
    qrImg.scaleToWidth(168);
    qrImg.set({ left: 638, top: 270 });
    dyn(qrImg, "qr_id");
    sc.add(qrImg);
    sc.add(new Rect({ left: 202, top: H - 52, width: W - 202, height: 52, fill: headerColor }));
    sc.add(new Textbox("Present this card at check-in", { left: 222, top: H - 36, width: 550, fontSize: 12, fill: footerText, fontFamily: "Arial" }));
  } else {
    sc.add(new Rect({ left: 0, top: 0, width: 10, height: H, fill: accentColor }));
    sc.add(new Rect({ left: 10, top: 0, width: W - 10, height: 105, fill: headerColor }));
    sc.add(dyn(new Textbox(eventText, { left: 38, top: 20, width: 580, fontSize: 26, fontWeight: "bold", fill: accentColor, fontFamily: "Arial" }), "event_name"));
    sc.add(new Textbox(headerSub, { left: 38, top: 62, width: 380, fontSize: 14, fill: subColor, fontFamily: "Arial" }));
    sc.add(dyn(new Textbox(nameText, { left: 38, top: 162, width: 600, fontSize: 38, fontWeight: "bold", fill: textColor, fontFamily: "Arial" }), "name"));
    addOptionalText(orgText, { left: 38, top: 228, width: 600, fontSize: 18, fill: subColor, fontFamily: "Arial" }, "organization");
    addOptionalText(catText, { left: 38, top: 265, width: 400, fontSize: 16, fill: accentColor, fontFamily: "Arial" }, "category");
    addOptionalText(emailText, { left: 38, top: 303, width: 600, fontSize: 13, fill: subColor, fontFamily: "Arial" }, "email");
    sc.add(new Rect({ left: 752, top: 148, width: 216, height: 216, fill: qrBg, rx: 8, ry: 8 }));
    const qrImg = await FabricImage.fromURL(qrUrl, { crossOrigin: "anonymous" });
    qrImg.scaleToWidth(196);
    qrImg.set({ left: 762, top: 158 });
    dyn(qrImg, "qr_id");
    sc.add(qrImg);
    sc.add(new Rect({ left: 10, top: H - 52, width: W - 10, height: 52, fill: headerColor }));
    sc.add(new Textbox("Present this card at check-in", { left: 38, top: H - 36, width: 600, fontSize: 12, fill: subColor, fontFamily: "Arial" }));
  }

  sc.renderAll();
  // Fabric 6: toJSON() ignores propertiesToInclude — use toObject(["data"]).
  const json = (sc as any).toObject(["data"]);
  sc.dispose();
  return json;
};

const makeBuilder =
  (bg: string, hc: string, ac: string, tc: string, sc2: string, ft: string,
   qrBg: string, hs: string, layout: "left-panel" | "top-bar" | "full-dark") =>
  async (ctx: PreviewContext) =>
    buildTemplateCanvas(
      bg,
      ctx.headerColor || hc,
      ctx.accentColor || ac,
      tc,
      sc2,
      ft,
      qrBg,
      hs,
      layout,
      ctx
    );

const ID_CARD_TEMPLATES: IdCardTemplate[] = [
  { key: "classic-blue", name: "Classic Blue", accentColor: "#2563EB", width: W, height: H,
    build: makeBuilder("#FFFFFF", "#1E3A8A", "#2563EB", "#1E293B", "#475569", "#DBEAFE", "#EFF6FF", "Official Participant Pass", "top-bar") },
  { key: "elegant-gold", name: "Elegant Gold", accentColor: "#C9A227", width: W, height: H,
    build: makeBuilder("#FFFDF6", "#C9A227", "#A37C10", "#2B2B2B", "#6B6B6B", "#FFF8E0", "#FFFDF6", "Official Participant", "top-bar") },
  { key: "modern-dark", name: "Modern Dark", accentColor: "#F9BB1E", width: W, height: H,
    build: makeBuilder("#0F172A", "#1E293B", "#F9BB1E", "#F1F5F9", "#94A3B8", "#64748B", "#1E293B", "Official ID Card", "full-dark") },
  { key: "nature-green", name: "Nature Green", accentColor: "#10B981", width: W, height: H,
    build: makeBuilder("#F0FDF4", "#065F46", "#10B981", "#064E3B", "#047857", "#6EE7B7", "#CCFBF1", "Participant Badge", "left-panel") },
  { key: "royal-purple", name: "Royal Purple", accentColor: "#A78BFA", width: W, height: H,
    build: makeBuilder("#FAF5FF", "#6D28D9", "#A78BFA", "#4C1D95", "#5B21B6", "#C4B5FD", "#EDE9FE", "Official Access Pass", "top-bar") },
  { key: "crimson-red", name: "Crimson Red", accentColor: "#EF4444", width: W, height: H,
    build: makeBuilder("#FFFBFB", "#991B1B", "#EF4444", "#7F1D1D", "#991B1B", "#FECACA", "#FEF2F2", "Official Participant Badge", "top-bar") },
  { key: "teal-wave", name: "Teal Wave", accentColor: "#14B8A6", width: W, height: H,
    build: makeBuilder("#F0FDFA", "#0F766E", "#14B8A6", "#134E4A", "#0F766E", "#CCFBF1", "#CCFBF1", "Official Access Card", "top-bar") },
  { key: "rose-gold", name: "Rose Gold", accentColor: "#FB7185", width: W, height: H,
    build: makeBuilder("#FFF1F2", "#E11D48", "#FB7185", "#881337", "#BE123C", "#FECDD3", "#FFF1F2", "Official Event Badge", "top-bar") },
  { key: "minimalist", name: "Minimalist White", accentColor: "#111827", width: W, height: H,
    build: makeBuilder("#FFFFFF", "#111827", "#374151", "#111827", "#6B7280", "#9CA3AF", "#F3F4F6", "Official Pass", "top-bar") },
  { key: "navy-orange", name: "Navy & Orange", accentColor: "#F97316", width: W, height: H,
    build: makeBuilder("#0F172A", "#1E293B", "#F97316", "#F1F5F9", "#94A3B8", "#94A3B8", "#1E293B", "ID Card", "left-panel") },
];

// ─── Template Preview ─────────────────────────────────────────────────────────
const TemplatePreview = ({
  template,
  previewCtx,
}: {
  template: IdCardTemplate;
  previewCtx: PreviewContext;
}) => {
  const [dataUrl, setDataUrl] = useState<string>("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setDataUrl("");

    (async () => {
      try {
        const json = await template.build(previewCtx);
        const el = document.createElement("canvas");
        el.width = template.width;
        el.height = template.height;
        const sc = new StaticCanvas(el, { width: template.width, height: template.height });
        await sc.loadFromJSON(json);
        sc.renderAll();
        const url = sc.toDataURL({ format: "png", multiplier: 0.5 });
        sc.dispose();
        if (!cancelled) { setDataUrl(url); setLoading(false); }
      } catch (e) {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [template.key, previewCtx.sampleName, previewCtx.eventName, previewCtx.organization, previewCtx.logoUrl]);

  if (loading) return (
    <div className="w-full aspect-[1011/638] rounded-xl border border-border bg-muted/30 flex items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );

  return (
    <img src={dataUrl} alt={template.name}
      className="w-full h-auto rounded-xl border border-border shadow-sm" />
  );
};

// ─── Template Gallery ─────────────────────────────────────────────────────────
const TemplateGallery = ({
  participants, previewCtx, onSelect,
}: {
  participants: Participant[];
  previewCtx: PreviewContext;
  onSelect: (t: IdCardTemplate) => void;
}) => {
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="max-w-5xl mx-auto">
        <div className="mb-6">
          <h2 className="text-xl font-bold text-foreground">Choose a Template</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Customize, then generate cards for {participants.length} selected participant{participants.length !== 1 ? "s" : ""}.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {ID_CARD_TEMPLATES.map(t => (
            <div key={t.key}
              className="group cursor-pointer rounded-xl border border-border bg-card hover:border-violet-400 hover:shadow-md transition-all"
              onClick={() => onSelect(t)}>
              <div className="p-3">
                <TemplatePreview template={t} previewCtx={previewCtx} />
              </div>
              <div className="px-4 pb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: t.accentColor }} />
                  <p className="text-sm font-medium text-foreground">{t.name}</p>
                </div>
                <button onClick={e => { e.stopPropagation(); onSelect(t); }}
                  className="text-xs px-3 py-1.5 rounded-lg bg-violet-600 text-white font-semibold opacity-0 group-hover:opacity-100 transition-opacity hover:bg-violet-700">
                  Use this
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// ─── Editor ───────────────────────────────────────────────────────────────────
const IdCardEditor = ({
  template, participants, eventId, eventName, eventContext, listName, dayNumber, onBack, onDone,
}: {
  template: IdCardTemplate;
  participants: Participant[];
  eventId: string;
  eventName: string;
  eventContext: IdCardEventContext;
  listName: string;
  dayNumber: number;
  onBack: () => void;
  onDone: (results: GenerateResult[]) => void;
}) => {
  const canvasElRef    = useRef<HTMLCanvasElement>(null);
  const fabricRef      = useRef<Canvas | null>(null);
  const wrapperRef     = useRef<HTMLDivElement>(null);
  const [activeObj, setActiveObj]       = useState<any>(null);
  const [activeObjColor, setActiveObjColor] = useState("#000000");
  const [activeObjFontSize, setActiveObjFontSize] = useState(24);
  const [zoom, setZoom]                 = useState(1);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress]         = useState({ done: 0, total: 0 });
  const [rightTab, setRightTab]         = useState<"style" | "participants">("style");
  const [canvasReady, setCanvasReady]   = useState(false);

  const previewCtx: PreviewContext = {
    sampleName: participants[0]?.name || "Participant",
    eventName: eventName || eventContext.eventName,
    organization: resolveOrganizationField(
      participants[0]?.organization,
      eventContext.organizerOrganization
    ),
    category: participants[0]?.category || "",
    email: participants[0]?.email || "",
    logoUrl: eventContext.logoUrl,
  };

  useEffect(() => {
    let canvas: Canvas | null = null;

    const init = async () => {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (!canvasElRef.current) return;

      try {
        canvas = new Canvas(canvasElRef.current, {
          width: template.width,
          height: template.height,
          backgroundColor: "#ffffff",
        });
        fabricRef.current = canvas;

        const json = await template.build(previewCtx);
        await canvas.loadFromJSON(json);

        const updateActiveObjState = (obj: any) => {
          setActiveObj(obj || null);
          if (obj) {
            setActiveObjColor((obj.fill as string) || "#000000");
            setActiveObjFontSize(obj.fontSize || 24);
          }
        };

        canvas.on("selection:created", (e: any) => updateActiveObjState(e.selected?.[0]));
        canvas.on("selection:updated", (e: any) => updateActiveObjState(e.selected?.[0]));
        canvas.on("selection:cleared", () => { setActiveObj(null); });
        canvas.renderAll();

        const availW = (wrapperRef.current?.clientWidth || 900) - 48;
        const availH = window.innerHeight - 130;
        setZoom(Math.min(availW / template.width, availH / template.height, 1));
        setCanvasReady(true);
      } catch (err) {
        console.error("Fabric init error:", err);
        toast.error("Failed to open ID card editor");
      }
    };

    init();
    return () => { try { canvas?.dispose(); } catch (_) {} };
  }, []);

  // ── Toolbar actions ──────────────────────────────────────────────────────
  const addText = () => {
    const c = fabricRef.current; if (!c) return;
    const t = new Textbox("Text", { left: 80, top: 80, fontSize: 24, fill: "#1f2937", width: 220 });
    c.add(t); c.setActiveObject(t); c.renderAll();
  };
  const addRect = () => {
    const c = fabricRef.current; if (!c) return;
    const r = new Rect({ left: 60, top: 60, width: 160, height: 80, fill: template.accentColor, opacity: 0.8 });
    c.add(r); c.setActiveObject(r); c.renderAll();
  };
  const addCircle = () => {
    const c = fabricRef.current; if (!c) return;
    const ci = new Circle({ left: 60, top: 60, radius: 48, fill: template.accentColor, opacity: 0.8 });
    c.add(ci); c.setActiveObject(ci); c.renderAll();
  };
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async evt => {
      const img = await FabricImage.fromURL(evt.target?.result as string, { crossOrigin: "anonymous" });
      img.scaleToWidth(180); img.set({ left: 80, top: 80 });
      fabricRef.current?.add(img); fabricRef.current?.setActiveObject(img); fabricRef.current?.renderAll();
    };
    reader.readAsDataURL(file); e.target.value = "";
  };
  const deleteSelected = () => {
    const c = fabricRef.current; if (!c) return;
    c.getActiveObjects().forEach((o) => c.remove(o));
    c.discardActiveObject(); c.renderAll(); setActiveObj(null);
  };
  const duplicateSelected = async () => {
    const c = fabricRef.current; const obj = c?.getActiveObject();
    if (!c || !obj) return;
    const cl = await (obj as any).clone(["data"]);
    cl.set({ left: (obj.left || 0) + 18, top: (obj.top || 0) + 18 });
    c.add(cl); c.setActiveObject(cl); c.renderAll();
  };
  const bringForward = () => {
    const c = fabricRef.current; const o = c?.getActiveObject();
    if (c && o) { (c as any).bringObjectForward(o); c.renderAll(); }
  };
  const sendBackward = () => {
    const c = fabricRef.current; const o = c?.getActiveObject();
    if (c && o) { (c as any).sendObjectBackwards(o); c.renderAll(); }
  };
  const handleColorChange    = (color: string) => {
    const o = fabricRef.current?.getActiveObject();
    if (!o) return;
    o.set("fill", color);
    fabricRef.current?.renderAll();
    setActiveObjColor(color);
  };
  const handleFontSizeChange = (size: number)  => {
    const o = fabricRef.current?.getActiveObject() as any;
    if (!o) return;
    o.set("fontSize", size);
    fabricRef.current?.renderAll();
    setActiveObjFontSize(size);
  };
  const handleBgColor        = (color: string) => { const c = fabricRef.current; if (!c) return; c.backgroundColor = color; c.renderAll(); };

  const handleGenerate = async () => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    if (participants.length === 0) {
      toast.error("No participants selected for generation.");
      return;
    }

    setIsGenerating(true);
    setProgress({ done: 0, total: participants.length });
    // Fabric 6: toJSON() drops custom props — must use toObject(["data"]).
    const baseJson = (canvas as any).toObject(["data"]);
    const results: GenerateResult[] = [];
    const seenQrPayloads = new Set<string>();

    try {
      assertIdCardBindingsPresent(baseJson);

      const tokenMap = await issueQrTokens(
        eventId,
        participants.map((p) => p.id).filter(Boolean)
      );

      for (let i = 0; i < participants.length; i++) {
        const p = participants[i];
        const rawToken = tokenMap.get(p.id);
        if (!rawToken) {
          throw new Error(
            `No QR credential for ${p.name}. Deploy manage-qr-credentials and apply migration 007.`
          );
        }
        const token = assertExportableQrToken(rawToken);

        const el = document.createElement("canvas");
        el.width = template.width;
        el.height = template.height;
        const sc = new StaticCanvas(el, { width: template.width, height: template.height });
        await sc.loadFromJSON(JSON.parse(JSON.stringify(baseJson)));
        const personalized = await personalizeLoadedIdCardCanvas(sc, {
          participant: p,
          event: eventContext,
          qrToken: token,
          requireBindings: true,
        });
        if (seenQrPayloads.has(personalized.qrPayload)) {
          throw new Error(
            `Duplicate QR credential detected while generating card for ${p.name}. Generation stopped.`
          );
        }
        seenQrPayloads.add(personalized.qrPayload);
        sc.renderAll();
        const dataUrl = sc.toDataURL({ format: "png", multiplier: 2 });
        sc.dispose();

        if (!dataUrl || dataUrl.length < 64) {
          throw new Error(`Generated blank card for ${p.name}`);
        }

        results.push({
          participantId: p.id,
          participantName: p.name,
          fileUrl: dataUrl,
          email: p.email || null,
        });

        try {
          const blob = await (await fetch(dataUrl)).blob();
          const path = `${eventId}/${listName || "all"}/${p.id}.png`;
          const { error: upErr } = await supabase.storage
            .from("id-cards")
            .upload(path, blob, { contentType: "image/png", upsert: true });
          if (!upErr) {
            const { data: pub } = supabase.storage.from("id-cards").getPublicUrl(path);
            await supabase.from("id_cards").upsert(
              {
                event_id: eventId,
                participant_id: p.id,
                list_name: listName || p.list_name || "all",
                day_number: dayNumber,
                file_url: pub.publicUrl,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "participant_id" }
            );
          }
        } catch {
          /* persistence optional */
        }

        setProgress({ done: i + 1, total: participants.length });
      }

      onDone(results);
      toast.success(`${results.length} ID card${results.length === 1 ? "" : "s"} generated`);
    } catch (error: any) {
      console.error("Generation failed:", error);
      toast.error(error?.message || "Generation failed. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* Left toolbar */}
      <div className="w-14 border-r border-border bg-card flex flex-col items-center gap-1 py-4 shrink-0">
        {[
          { icon: <Type className="h-5 w-5" />,       label: "Add Text",      action: addText },
          { icon: <Square className="h-5 w-5" />,     label: "Add Rectangle", action: addRect },
          { icon: <CircleIcon className="h-5 w-5" />, label: "Add Circle",    action: addCircle },
        ].map(b => (
          <button key={b.label} onClick={b.action} title={b.label}
            className="p-2.5 rounded-lg hover:bg-violet-100/60 hover:text-violet-600 transition-colors text-muted-foreground">
            {b.icon}
          </button>
        ))}
        <div className="relative">
          <input type="file" accept="image/*" onChange={handleImageUpload}
            aria-label="Add image" title="Add image"
            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full" />
          <button title="Add Image" className="p-2.5 rounded-lg hover:bg-violet-100/60 hover:text-violet-600 transition-colors text-muted-foreground">
            <ImageIcon className="h-5 w-5" />
          </button>
        </div>
        <div className="w-8 border-t border-border my-2" />
        <button onClick={duplicateSelected} title="Duplicate"
          className="p-2.5 rounded-lg hover:bg-violet-100/60 hover:text-violet-600 transition-colors text-muted-foreground">
          <Copy className="h-5 w-5" />
        </button>
        <button onClick={bringForward} title="Bring Forward"
          className="p-2.5 rounded-lg hover:bg-violet-100/60 hover:text-violet-600 transition-colors text-muted-foreground">
          <ChevronsUp className="h-5 w-5" />
        </button>
        <button onClick={sendBackward} title="Send Backward"
          className="p-2.5 rounded-lg hover:bg-violet-100/60 hover:text-violet-600 transition-colors text-muted-foreground">
          <ChevronsDown className="h-5 w-5" />
        </button>
        <button onClick={deleteSelected} title="Delete Selected"
          className="p-2.5 rounded-lg hover:bg-red-100/60 hover:text-red-500 transition-colors text-muted-foreground">
          <Trash2 className="h-5 w-5" />
        </button>
      </div>

      {/* Canvas area */}
      <div ref={wrapperRef}
        className="flex-1 overflow-auto bg-slate-100 dark:bg-slate-900 flex items-start justify-center p-8">
        {!canvasReady && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-100 dark:bg-slate-900 z-10">
            <Loader2 className="h-8 w-8 animate-spin text-violet-500" />
          </div>
        )}
        <div className="shadow-2xl rounded-sm ring-1 ring-black/10"
          style={{
            width: template.width * zoom,
            height: template.height * zoom,
            transform: `scale(${zoom})`,
            transformOrigin: "top left",
          }}>
          <canvas ref={canvasElRef} />
        </div>
      </div>

      {/* Right panel */}
      <div className="w-72 border-l border-border bg-card flex flex-col shrink-0">
        <div className="flex border-b border-border">
          {(["style", "participants"] as const).map(t => (
            <button key={t} onClick={() => setRightTab(t)}
              className={`flex-1 py-2.5 text-sm font-medium capitalize transition-colors ${
                rightTab === t
                  ? "border-b-2 border-violet-500 text-violet-500"
                  : "text-muted-foreground hover:text-foreground"}`}>
              {t}
            </button>
          ))}
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-5">
          {rightTab === "style" ? (
            <>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Edit fonts, colors, sizes and positions. Name, event, organization, category, email and QR stay bound and personalize per participant.
              </p>

              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Canvas</p>
                <div className="flex items-center justify-between">
                  <label htmlFor="bg-color" className="text-sm">Background</label>
                  <input id="bg-color" type="color" defaultValue="#ffffff"
                    onChange={e => handleBgColor(e.target.value)}
                    className="w-9 h-9 rounded-lg cursor-pointer border border-border" />
                </div>
              </div>

              {activeObj ? (
                <div className="border-t border-border pt-4 space-y-3">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    Selected{(activeObj as any).data?.dynamicField ? ` · ${(activeObj as any).data.dynamicField}` : ""}
                  </p>
                  <div className="flex items-center justify-between">
                    <label htmlFor="obj-color" className="text-sm">Color</label>
                    <input id="obj-color" type="color" value={activeObjColor}
                      onChange={e => handleColorChange(e.target.value)}
                      className="w-9 h-9 rounded-lg cursor-pointer border border-border" />
                  </div>
                  {(activeObj.type === "textbox" || activeObj.type === "Textbox") && (
                    <div className="flex items-center justify-between">
                      <label htmlFor="font-size" className="text-sm">Font Size</label>
                      <input id="font-size" type="number" value={activeObjFontSize} min={8} max={120}
                        onChange={e => handleFontSizeChange(Number(e.target.value))}
                        className="w-20 px-2 py-1 rounded-lg border border-border bg-background text-sm text-center" />
                    </div>
                  )}
                </div>
              ) : (
                <div className="border-t border-border pt-4">
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Select any element to edit style or position.
                  </p>
                </div>
              )}

              <div className="border-t border-border pt-4 space-y-2">
                <button onClick={() => void handleGenerate()} disabled={isGenerating || !canvasReady}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-violet-600 text-white text-sm font-semibold hover:bg-violet-700 transition-colors disabled:opacity-50">
                  {isGenerating
                    ? <><Loader2 className="h-4 w-4 animate-spin" /> {progress.done}/{progress.total}</>
                    : <><Wand2 className="h-4 w-4" /> Generate {participants.length} card{participants.length !== 1 ? "s" : ""}</>}
                </button>
                <button onClick={onBack}
                  className="w-full text-xs text-muted-foreground hover:text-foreground text-center py-1">
                  ← Choose a different template
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                {participants.length} participants
              </p>
              {participants.map(p => (
                <div key={p.id} className="text-sm px-3 py-2 rounded-lg bg-muted/30 border border-border">
                  <p className="font-medium truncate">{p.name}</p>
                  {p.organization && <p className="text-xs text-muted-foreground truncate">{p.organization}</p>}
                  {p.category     && <p className="text-xs text-violet-500 truncate">{p.category}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const dataUrlToBase64 = (dataUrl: string) => {
  const idx = dataUrl.indexOf(",");
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
};

// ─── Results screen ───────────────────────────────────────────────────────────
const ResultsScreen = ({
  results, listName, eventId, eventName, onBack,
}: {
  results: GenerateResult[];
  listName: string;
  eventId: string;
  eventName: string;
  onBack: () => void;
}) => {
  const [isZipping, setIsZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState({ done: 0, total: 0 });
  const [emailingId, setEmailingId] = useState<string | null>(null);
  const [emailingAll, setEmailingAll] = useState(false);

  const downloadSingle = async (url: string, name: string) => {
    try {
      await downloadPng(url, `${name}_id_card.png`);
    } catch (err: any) {
      toast.error(err.message || "Download failed");
    }
  };

  const downloadSinglePdf = async (url: string, name: string) => {
    try {
      await downloadPngAsPdf(url, `${name}_id_card.pdf`);
    } catch (err: any) {
      toast.error(err.message || "PDF download failed");
    }
  };

  const downloadAll = async () => {
    setIsZipping(true); setZipProgress({ done: 0, total: results.length });
    try {
      await downloadManyAsZip(
        results.map((r) => ({
          dataUrl: r.fileUrl,
          entryName: `${r.participantName.replace(/[\\/:*?"<>|]/g, "_")}_id_card.png`,
        })),
        `${listName || "id_cards"}_id_cards.zip`,
        (done, total) => setZipProgress({ done, total })
      );
      toast.success("ZIP downloaded");
    } catch (err: any) {
      toast.error("ZIP failed: " + err.message);
    } finally { setIsZipping(false); }
  };

  const downloadAllPdf = async () => {
    setIsZipping(true); setZipProgress({ done: 0, total: results.length });
    try {
      await downloadManyPngsAsPdf(
        results.map((r) => ({ dataUrl: r.fileUrl, label: r.participantName })),
        `${listName || "id_cards"}_id_cards.pdf`,
        (done, total) => setZipProgress({ done, total })
      );
      toast.success("PDF downloaded");
    } catch (err: any) {
      toast.error("PDF failed: " + err.message);
    } finally { setIsZipping(false); }
  };

  const emailCard = async (r: GenerateResult) => {
    if (!r.email) {
      toast.error("No email on file for this participant");
      return;
    }
    setEmailingId(r.participantId);
    try {
      const { data, error } = await supabase.functions.invoke("send-email", {
        body: {
          eventId,
          subject: `Your ID card for ${eventName || "the event"}`,
          content:
            `Hello {{name}},\n\nPlease find your personalized ID card for ${eventName || "the event"} attached.\n\nBring this card (or a phone copy) for check-in.\n\n— Creovator`,
          recipients: [{ email: r.email, name: r.participantName }],
          attachments: [{
            name: `${r.participantName.replace(/\s+/g, "_")}_id_card.png`,
            contentBase64: dataUrlToBase64(r.fileUrl),
            contentType: "image/png",
          }],
        },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Send failed");
      toast.success(`ID card accepted for delivery to ${r.email}`);
    } catch (err: any) {
      toast.error(err.message || "Email failed");
    } finally {
      setEmailingId(null);
    }
  };

  const emailAll = async () => {
    const mapped = mapIdCardAttachments(results);
    if (mapped.length === 0) {
      toast.error("No participants with email addresses");
      return;
    }
    const okConfirm = window.confirm(
      `Email ${mapped.length} personalized ID card${mapped.length === 1 ? "" : "s"} for ${
        eventName || "this event"
      }?\n\nEach recipient receives only their own card. Acceptance by the email service is not inbox delivery confirmation.`
    );
    if (!okConfirm) return;

    setEmailingAll(true);
    let ok = 0;
    let fail = 0;
    try {
      for (const item of mapped) {
        const source = results.find((r) => r.participantId === item.participantId);
        if (!source || source.fileUrl !== item.fileUrl) {
          fail++;
          continue;
        }
        const { data, error } = await supabase.functions.invoke("send-email", {
          body: {
            eventId,
            subject: `Your ID card for ${eventName || "the event"}`,
            content:
              `Hello {{name}},\n\nPlease find your personalized ID card for ${eventName || "the event"} attached.\n\nBring this card (or a phone copy) for check-in.\n\n— Creovator`,
            recipients: [{ email: item.email, name: source.participantName }],
            attachments: [{
              name: item.filename,
              contentBase64: dataUrlToBase64(item.fileUrl),
              contentType: "image/png",
            }],
          },
        });
        if (error || !data?.success) fail++;
        else ok += data.accepted ?? data.sent ?? 1;
      }
      toast.message(
        fail > 0
          ? `ID card emails: ${ok} accepted by email service, ${fail} failed (not delivery confirmation)`
          : `ID card emails: ${ok} accepted by email service (not delivery confirmation)`
      );
    } finally {
      setEmailingAll(false);
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2 text-emerald-500">
          <CheckCircle2 className="h-5 w-5" />
          <span className="font-semibold">{results.length} ID cards generated!</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void emailAll()} disabled={emailingAll}
            className="flex items-center gap-2 px-4 py-2 rounded-xl border border-violet-500/40 text-violet-600 text-sm font-semibold hover:bg-violet-500/10 transition-colors disabled:opacity-50">
            {emailingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
            Email all with addresses
          </button>
          <button onClick={() => void downloadAllPdf()} disabled={isZipping}
            className="flex items-center gap-2 px-4 py-2 rounded-xl border border-border text-sm font-semibold hover:bg-muted/50 transition-colors disabled:opacity-50">
            <FileText className="h-4 w-4" /> PDF pack
          </button>
          <button onClick={() => void downloadAll()} disabled={isZipping}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600 text-white text-sm font-semibold hover:bg-violet-700 transition-colors disabled:opacity-50">
            {isZipping
              ? <><Loader2 className="h-4 w-4 animate-spin" /> {zipProgress.done}/{zipProgress.total}</>
              : <><Download className="h-4 w-4" /> ZIP (PNG)</>}
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        {results.map(r => (
          <div key={r.participantId} className="bg-card border border-border rounded-xl p-3 hover:border-violet-400/50 transition-colors">
            <img src={r.fileUrl} alt={r.participantName} className="w-full rounded-lg border border-border mb-2" />
            <p className="text-sm font-medium truncate">{r.participantName}</p>
            <p className="text-[11px] text-muted-foreground truncate">{r.email || "No email"}</p>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              <button onClick={() => void downloadSingle(r.fileUrl, r.participantName)}
                className="flex items-center justify-center gap-1 text-xs px-2 py-1.5 rounded-lg border border-border hover:bg-muted/50 transition-colors">
                <Download className="h-3 w-3" /> PNG
              </button>
              <button onClick={() => void downloadSinglePdf(r.fileUrl, r.participantName)}
                className="flex items-center justify-center gap-1 text-xs px-2 py-1.5 rounded-lg border border-border hover:bg-muted/50 transition-colors">
                <FileText className="h-3 w-3" /> PDF
              </button>
              <button
                onClick={() => void emailCard(r)}
                disabled={!isValidEmailFormat(r.email) || emailingId === r.participantId}
                className="flex items-center justify-center gap-1 text-xs px-2 py-1.5 rounded-lg border border-border hover:bg-muted/50 transition-colors disabled:opacity-40"
              >
                {emailingId === r.participantId
                  ? <Loader2 className="h-3 w-3 animate-spin" />
                  : <Mail className="h-3 w-3" />}
                Email
              </button>
            </div>
          </div>
        ))}
      </div>
      <button onClick={onBack} className="mt-6 flex items-center gap-2 text-sm text-violet-500 hover:underline">
        <RefreshCw className="h-3.5 w-3.5" /> Generate with a different template
      </button>
    </div>
  );
};

// ─── Main Page ────────────────────────────────────────────────────────────────
const IdCardPage = () => {
  const navigate  = useNavigate();
  const [params]  = useSearchParams();
  const eventId   = params.get("event_id")  || "";
  const listName  = params.get("list_name") || "";
  const dayNumber = parseInt(params.get("day_number") || "1");

  const [eventName, setEventName] = useState("");
  const [allParticipants, setAllParticipants] = useState<Participant[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selected, setSelected] = useState<IdCardTemplate | null>(null);
  const [step, setStep] = useState<"gallery" | "editor" | "results">("gallery");
  const [results, setResults] = useState<GenerateResult[]>([]);
  const [brandKit, setBrandKit] = useState<EventBrandKit | null>(null);
  const [organizerOrganization, setOrganizerOrganization] = useState<string>("");
  const [scope, setScope] = useState<"list" | "category" | "event">("list");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!eventId) { setIsLoading(false); return; }
    (async () => {
      setIsLoading(true);
      try {
        const { data: ev } = await supabase
          .from("events")
          .select("name, user_id")
          .eq("id", eventId)
          .single();
        if (ev) setEventName(ev.name);

        const { data: authData } = await supabase.auth.getUser();
        if (authData?.user) {
          const { data: prof } = await supabase
            .from("profiles")
            .select("full_name")
            .eq("id", authData.user.id)
            .maybeSingle();
          // Prefer profile name as organizer label when participant.organization is empty.
          // Never use venue. Dedicated organizer-organization column is not assumed.
          setOrganizerOrganization(prof?.full_name || "");
        }

        const kit = await fetchBrandKit(eventId).catch(() => null);
        setBrandKit(kit);

        let query = supabase
          .from("participants")
          .select("id,name,email,phone,organization,category,list_name")
          .eq("event_id", eventId);
        if (listName) {
          query = query.eq("list_name", listName);
          if (dayNumber) query = query.eq("day_number", dayNumber);
        }
        const { data: rows, error } = await query.order("name");
        if (error) throw error;
        const list = (rows || []) as Participant[];
        setAllParticipants(list);
        setSelectedIds(new Set(list.map((p) => p.id)));
        const cats = [...new Set(list.map((p) => p.category).filter(Boolean))] as string[];
        if (cats[0]) setCategoryFilter(cats[0]);
      } catch (err: any) {
        toast.error("Failed to load: " + err.message);
      } finally {
        setIsLoading(false);
      }
    })();
  }, [eventId, listName, dayNumber]);

  const categories = useMemo(
    () => [...new Set(allParticipants.map((p) => p.category).filter(Boolean))] as string[],
    [allParticipants]
  );

  const scopedParticipants = useMemo(() => {
    if (scope === "event") return allParticipants;
    if (scope === "category") {
      return allParticipants.filter((p) => (p.category || "") === categoryFilter);
    }
    // list / selected
    return allParticipants.filter((p) => selectedIds.has(p.id));
  }, [allParticipants, scope, categoryFilter, selectedIds]);

  const eventContext: IdCardEventContext = {
    eventName,
    organizerOrganization,
    logoUrl: brandKit?.logo_url || null,
  };

  const previewCtx: PreviewContext = {
    sampleName: scopedParticipants[0]?.name || "Participant",
    eventName,
    organization: resolveOrganizationField(
      scopedParticipants[0]?.organization,
      organizerOrganization
    ),
    category: scopedParticipants[0]?.category || "",
    email: scopedParticipants[0]?.email || "",
    logoUrl: brandKit?.logo_url,
    accentColor: brandKit?.accent_color,
    headerColor: brandKit?.secondary_color,
  };

  if (!eventId) {
    return (
      <div className="p-10 text-center">
        <p className="text-destructive font-medium">Missing event information.</p>
        <button onClick={() => navigate(-1)} className="mt-4 text-sm text-primary underline">Go Back</button>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-violet-500" />
      </div>
    );
  }

  const handleTemplateSelect = (t: IdCardTemplate) => {
    if (scopedParticipants.length === 0) {
      toast.error("Select at least one participant before opening a template.");
      return;
    }
    setSelected(t);
    setStep("editor");
  };
  const handleGenerateDone = (res: GenerateResult[]) => {
    setResults(res);
    setStep("results");
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b border-border bg-card px-6 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-foreground">ID Card Generator</h1>
          <p className="text-xs text-muted-foreground">
            {eventName}{listName ? ` — ${listName}` : ""} · {scopedParticipants.length} selected
          </p>
          {brandKit?.logo_url && (
            <img src={brandKit.logo_url} alt="" className="h-6 mt-1 object-contain" />
          )}
        </div>
        <div className="flex items-center gap-2">
          {step !== "gallery" && (
            <button onClick={() => setStep("gallery")}
              className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1">
              <ArrowLeft className="h-4 w-4" /> Templates
            </button>
          )}
          <button onClick={() => navigate(-1)} className="text-sm text-muted-foreground hover:text-foreground">
            Exit
          </button>
        </div>
      </header>

      {step === "gallery" && (
        <div className="border-b border-border bg-card px-6 py-3 flex flex-wrap gap-3 items-center">
          <label className="text-xs font-medium text-muted-foreground">Generate for</label>
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as typeof scope)}
            className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
          >
            <option value="list">Selected participants</option>
            <option value="category">Entire category</option>
            <option value="event">All event participants</option>
          </select>
          {scope === "category" && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
            >
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          )}
          {scope === "list" && (
            <button
              type="button"
              className="text-xs text-violet-600 hover:underline"
              onClick={() => {
                if (selectedIds.size === allParticipants.length) setSelectedIds(new Set());
                else setSelectedIds(new Set(allParticipants.map((p) => p.id)));
              }}
            >
              {selectedIds.size === allParticipants.length ? "Clear selection" : "Select all loaded"}
            </button>
          )}
        </div>
      )}

      {step === "gallery" && scope === "list" && (
        <div className="px-6 py-2 max-h-28 overflow-y-auto border-b border-border flex flex-wrap gap-2">
          {allParticipants.map((p) => (
            <label key={p.id} className="flex items-center gap-1.5 text-xs border border-border rounded-lg px-2 py-1 cursor-pointer">
              <input
                type="checkbox"
                checked={selectedIds.has(p.id)}
                onChange={() => {
                  setSelectedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(p.id)) next.delete(p.id);
                    else next.add(p.id);
                    return next;
                  });
                }}
              />
              {p.name}
            </label>
          ))}
        </div>
      )}

      {step === "gallery" && (
        <TemplateGallery
          participants={scopedParticipants}
          previewCtx={previewCtx}
          onSelect={handleTemplateSelect}
        />
      )}

      {step === "editor" && selected && (
        <IdCardEditor
          template={selected}
          participants={scopedParticipants}
          eventId={eventId}
          eventName={eventName}
          eventContext={eventContext}
          listName={listName}
          dayNumber={dayNumber}
          onDone={handleGenerateDone}
          onBack={() => setStep("gallery")}
        />
      )}

      {step === "results" && (
        <ResultsScreen
          results={results}
          listName={listName || "all"}
          eventId={eventId}
          eventName={eventName}
          onBack={() => setStep("editor")}
        />
      )}
    </div>
  );
};

export default IdCardPage;