import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import * as fabric from "fabric";
import DashboardHeader from "@/components/DashboardHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  Download,
  Type,
  Image as ImageIcon,
  Trash2,
  Save,
  Palette,
  Plus,
} from "lucide-react";
import { getTemplateById, type DesignCategory } from "@/design/designTemplate";
import {
  fitPreviewScale,
  isFullBleedBackgroundRect,
  isHexColor,
  normalizeHex,
} from "@/lib/designEditorGuards";
import { supabase } from "@/lib/supabase";
import MyElementsPanel from "@/components/MyElementsPanel";

const BG_PRESETS = [
  "#ffffff",
  "#f8fafc",
  "#0f172a",
  "#111827",
  "#1e1b4b",
  "#0c4a6e",
  "#14532d",
  "#7f1d1d",
  "#431407",
  "#fdf2f8",
  "#fff7ed",
  "#F9BB1E",
  "#6d28d9",
  "#0284c7",
];

const ELEMENT_PRESETS = [
  "#ffffff",
  "#000000",
  "#F9BB1E",
  "#6d28d9",
  "#2563eb",
  "#dc2626",
  "#16a34a",
  "#ea580c",
  "#db2777",
  "#0ea5e9",
  "#e2e8f0",
  "#1e293b",
];

/** Update canvas backgroundColor and any full-bleed background rect layers. */
function applyCanvasBackground(canvas: fabric.Canvas, color: string) {
  canvas.backgroundColor = color;
  const w = canvas.getWidth();
  const h = canvas.getHeight();
  for (const obj of canvas.getObjects()) {
    if (
      isFullBleedBackgroundRect(
        {
          type: obj.type,
          left: obj.left,
          top: obj.top,
          width: obj.width,
          height: obj.height,
          scaleX: obj.scaleX,
          scaleY: obj.scaleY,
        },
        w,
        h
      )
    ) {
      obj.set("fill", color);
    }
  }
  canvas.requestRenderAll();
}

const DesignEditor = () => {
  const { templateId, designId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const eventId = searchParams.get("event_id") || "";

  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const fabricRef = useRef<fabric.Canvas | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  const [selected, setSelected] = useState<fabric.Object | null>(null);
  const [textValue, setTextValue] = useState("");
  const [colorValue, setColorValue] = useState("#000000");
  const [bgColor, setBgColor] = useState("#ffffff");
  const [bgHexInput, setBgHexInput] = useState("#ffffff");
  const [elementHexInput, setElementHexInput] = useState("#000000");
  const [previewScale, setPreviewScale] = useState(1);
  const [saving, setSaving] = useState(false);
  const [loadingSaved, setLoadingSaved] = useState(!!designId);

  const [meta, setMeta] = useState<{
    id: string;
    savedRowId: string | null;
    name: string;
    category: DesignCategory;
    kind: string;
    width: number;
    height: number;
    background: string;
    json: { background: string; objects: Record<string, unknown>[] } | null;
  } | null>(null);

  useEffect(() => {
    const resolve = async () => {
      if (templateId) {
        const tpl = getTemplateById(templateId);
        if (!tpl) return;
        setMeta({
          id: tpl.id,
          savedRowId: null,
          name: tpl.name,
          category: tpl.category,
          kind: tpl.kind,
          width: tpl.width,
          height: tpl.height,
          background: tpl.json.background,
          json: tpl.json,
        });
        setBgColor(tpl.json.background);
        setBgHexInput(tpl.json.background);
        setLoadingSaved(false);
        return;
      }

      if (designId) {
        setLoadingSaved(true);
        const { data, error } = await supabase
          .from("designs")
          .select("*")
          .eq("id", designId)
          .single();

        if (error || !data) {
          toast.error("This saved design could not be found.");
          setLoadingSaved(false);
          return;
        }

        const canvasJson = data.canvas_json as {
          background?: string;
          backgroundColor?: string;
          width?: number;
          height?: number;
          objects?: Record<string, unknown>[];
        };

        const bg =
          (typeof canvasJson?.background === "string" && canvasJson.background) ||
          (typeof canvasJson?.backgroundColor === "string" && canvasJson.backgroundColor) ||
          "#ffffff";
        const width = Number(canvasJson?.width) > 0 ? Number(canvasJson.width) : 800;
        const height = Number(canvasJson?.height) > 0 ? Number(canvasJson.height) : 1000;

        setMeta({
          id: data.template_id,
          savedRowId: data.id,
          name: data.name,
          category: data.category,
          kind: "Design",
          width,
          height,
          background: bg,
          json: {
            background: bg,
            objects: canvasJson?.objects || [],
          },
        });
        setBgColor(bg);
        setBgHexInput(bg);
        setLoadingSaved(false);
      }
    };

    resolve();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId, designId]);

  useEffect(() => {
    if (!canvasElRef.current || !meta || !meta.json) return;

    const canvas = new fabric.Canvas(canvasElRef.current, {
      width: meta.width,
      height: meta.height,
      backgroundColor: meta.background,
      preserveObjectStacking: true,
    });
    fabricRef.current = canvas;

    void canvas.loadFromJSON(meta.json).then(() => {
      canvas.backgroundColor = meta.background;
      canvas.requestRenderAll();
    });

    const onSelect = () => {
      const obj = canvas.getActiveObject() || null;
      setSelected(obj);
      if (obj && (obj.type === "textbox" || obj.type === "text" || obj.type === "i-text")) {
        setTextValue((obj as fabric.Textbox).text || "");
      }
      const fill = obj ? (obj as fabric.Object & { fill?: unknown }).fill : null;
      if (typeof fill === "string" && fill.startsWith("#")) {
        setColorValue(fill);
        setElementHexInput(fill);
      } else if (obj) {
        setColorValue("#000000");
        setElementHexInput("#000000");
      }
    };
    canvas.on("selection:created", onSelect);
    canvas.on("selection:updated", onSelect);
    canvas.on("selection:cleared", () => setSelected(null));

    return () => {
      canvas.dispose();
      fabricRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta?.id, meta?.savedRowId, meta?.width, meta?.height]);

  // Fit canvas preview into workspace without changing export resolution
  useEffect(() => {
    const el = workspaceRef.current;
    if (!el || !meta) return;

    const update = () => {
      const pad = 24;
      const availW = Math.max(el.clientWidth - pad, 80);
      const availH = Math.max(el.clientHeight - pad, 80);
      setPreviewScale(fitPreviewScale(meta.width, meta.height, availW, availH));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [meta?.width, meta?.height, meta?.id]);

  const updateSelectedText = useCallback((value: string) => {
    setTextValue(value);
    const canvas = fabricRef.current;
    const obj = canvas?.getActiveObject();
    if (obj && (obj.type === "textbox" || obj.type === "text" || obj.type === "i-text")) {
      (obj as fabric.Textbox).set("text", value);
      canvas?.requestRenderAll();
    }
  }, []);

  const updateSelectedColor = useCallback((value: string) => {
    const hex = normalizeHex(value);
    if (!isHexColor(hex)) return;
    setColorValue(hex);
    setElementHexInput(hex);
    const canvas = fabricRef.current;
    const obj = canvas?.getActiveObject();
    if (obj) {
      obj.set("fill", hex);
      canvas?.requestRenderAll();
    }
  }, []);

  const updateBackground = useCallback((value: string) => {
    const hex = normalizeHex(value);
    if (!isHexColor(hex)) return;
    setBgColor(hex);
    setBgHexInput(hex);
    const canvas = fabricRef.current;
    if (canvas) applyCanvasBackground(canvas, hex);
    setMeta((prev) =>
      prev
        ? {
            ...prev,
            background: hex,
            json: prev.json
              ? { ...prev.json, background: hex }
              : { background: hex, objects: [] },
          }
        : prev
    );
  }, []);

  const addText = () => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const text = new fabric.Textbox("New Text", {
      left: 80,
      top: 80,
      width: 300,
      fontSize: 28,
      fill: "#111111",
      fontFamily: "Arial",
    });
    canvas.add(text);
    canvas.setActiveObject(text);
    canvas.requestRenderAll();
  };

  const addImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const canvas = fabricRef.current;
    if (!file || !canvas) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string;
      fabric.FabricImage.fromURL(dataUrl).then((img) => {
        img.scaleToWidth(200);
        img.set({ left: 100, top: 100 });
        canvas.add(img);
        canvas.setActiveObject(img);
        canvas.requestRenderAll();
      });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const insertFromMyElements = (fileUrl: string) => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    fabric.FabricImage.fromURL(fileUrl, { crossOrigin: "anonymous" }).then((img) => {
      img.scaleToWidth(200);
      img.set({ left: 100, top: 100 });
      canvas.add(img);
      canvas.setActiveObject(img);
      canvas.requestRenderAll();
    });
  };

  const deleteSelected = () => {
    const canvas = fabricRef.current;
    const obj = canvas?.getActiveObject();
    if (canvas && obj) {
      canvas.remove(obj);
      canvas.discardActiveObject();
      canvas.requestRenderAll();
      setSelected(null);
    }
  };

  const downloadPNG = () => {
    const canvas = fabricRef.current;
    if (!canvas || !meta) return;
    // Export at full canvas resolution (CSS preview scale does not affect this)
    const dataUrl = canvas.toDataURL({ format: "png", quality: 1, multiplier: 2 });
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = `${meta.name.replace(/\s+/g, "_")}.png`;
    link.click();
  };

  const saveDesign = async () => {
    const canvas = fabricRef.current;
    if (!canvas || !meta) return;
    setSaving(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      // Fabric 6: toObject preserves background; store native width/height for reopen
      const canvasJson = {
        ...canvas.toObject(),
        width: meta.width,
        height: meta.height,
        background: canvas.backgroundColor || meta.background,
      };
      const thumbnail = canvas.toDataURL({ format: "png", quality: 0.6, multiplier: 0.3 });

      if (meta.savedRowId) {
        const { error } = await supabase
          .from("designs")
          .update({
            canvas_json: canvasJson,
            thumbnail_url: thumbnail,
          })
          .eq("id", meta.savedRowId);
        if (error) throw error;
        toast.success("Design updated successfully!");
      } else {
        const { data, error } = await supabase
          .from("designs")
          .insert({
            user_id: userData?.user?.id ?? null,
            template_id: meta.id,
            name: meta.name,
            category: meta.category,
            canvas_json: canvasJson,
            thumbnail_url: thumbnail,
          })
          .select()
          .single();

        if (error) throw error;
        toast.success("Design saved successfully! You can find it under 'My Designs'.");
        if (data) {
          setMeta((prev) => (prev ? { ...prev, savedRowId: data.id } : prev));
          navigate(`/dashboard/design/saved/${data.id}`, { replace: true });
        }
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(
        "Unable to save. Please check the 'designs' table in Supabase (see the setup notes)."
      );
    } finally {
      setSaving(false);
    }
  };

  if (loadingSaved) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <p className="text-slate-400">Loading...</p>
      </div>
    );
  }

  if (!meta) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center flex-col gap-4">
        <p className="text-slate-400">Design/Template not found.</p>
        <Button onClick={() => navigate("/dashboard/design")}>Back to Design Studio</Button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <DashboardHeader />

      <div className="bg-white text-slate-900 flex-1 min-h-0">
        <div className="flex flex-col lg:flex-row gap-4 p-4 lg:p-6 max-w-7xl mx-auto h-[calc(100vh-64px)] min-h-0">
          {/* Toolbar */}
          <aside className="w-full lg:w-72 shrink-0 space-y-5 overflow-y-auto max-h-[42vh] lg:max-h-none pr-1">
            <div>
              <h2 className="font-semibold text-lg text-slate-900">{meta.name}</h2>
              <p className="text-xs text-slate-500 capitalize">
                {meta.kind} • {meta.category}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={addText} className="gap-1.5">
                <Type className="w-4 h-4" /> Add Text
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => fileInputRef.current?.click()}
                className="gap-1.5"
              >
                <ImageIcon className="w-4 h-4" /> Add Image
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={addImage}
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={deleteSelected}
                disabled={!selected}
                className="gap-1.5"
              >
                <Trash2 className="w-4 h-4" /> Delete
              </Button>
            </div>

            {/* Canvas background */}
            <div className="space-y-3 border border-slate-200 rounded-lg p-4 bg-slate-50">
              <p className="text-sm font-medium text-slate-900">Background Color</p>
              <div className="flex items-center gap-2">
                <Input
                  type="color"
                  value={isHexColor(bgColor) ? normalizeHex(bgColor) : "#ffffff"}
                  onChange={(e) => updateBackground(e.target.value)}
                  className="h-10 w-14 p-1 bg-white cursor-pointer"
                  aria-label="Background color picker"
                />
                <Input
                  value={bgHexInput}
                  onChange={(e) => {
                    setBgHexInput(e.target.value);
                    if (isHexColor(e.target.value)) updateBackground(e.target.value);
                  }}
                  onBlur={() => {
                    if (isHexColor(bgHexInput)) updateBackground(bgHexInput);
                    else setBgHexInput(bgColor);
                  }}
                  placeholder="#FFFFFF"
                  className="h-10 font-mono text-sm bg-white uppercase"
                  aria-label="Background HEX color"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {BG_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={c}
                    onClick={() => updateBackground(c)}
                    className={`h-7 w-7 rounded-md border border-slate-300 shadow-sm transition ring-offset-1 ${
                      normalizeHex(bgColor).toLowerCase() === c.toLowerCase()
                        ? "ring-2 ring-violet-600"
                        : "hover:scale-105"
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Background ${c}`}
                  />
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                Changes the canvas background instantly. Text and other elements stay as they are.
              </p>
            </div>

            {selected && (
              <div className="space-y-4 border border-slate-200 rounded-lg p-4 bg-slate-50">
                <p className="text-sm font-medium flex items-center gap-1.5 text-slate-900">
                  <Palette className="w-4 h-4" /> Edit Selected
                </p>

                {(selected.type === "textbox" ||
                  selected.type === "text" ||
                  selected.type === "i-text") && (
                  <div className="space-y-1.5">
                    <Label className="text-xs text-slate-600">Text</Label>
                    <Textarea
                      value={textValue}
                      onChange={(e) => updateSelectedText(e.target.value)}
                      rows={3}
                      className="bg-white"
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label className="text-xs text-slate-600">Element Color</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="color"
                      value={isHexColor(colorValue) ? normalizeHex(colorValue) : "#000000"}
                      onChange={(e) => updateSelectedColor(e.target.value)}
                      className="h-10 w-14 p-1 bg-white cursor-pointer"
                      aria-label="Element color picker"
                    />
                    <Input
                      value={elementHexInput}
                      onChange={(e) => {
                        setElementHexInput(e.target.value);
                        if (isHexColor(e.target.value)) updateSelectedColor(e.target.value);
                      }}
                      onBlur={() => {
                        if (isHexColor(elementHexInput)) updateSelectedColor(elementHexInput);
                        else setElementHexInput(colorValue);
                      }}
                      placeholder="#000000"
                      className="h-10 font-mono text-sm bg-white uppercase"
                      aria-label="Element HEX color"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ELEMENT_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        title={c}
                        onClick={() => updateSelectedColor(c)}
                        className={`h-7 w-7 rounded-md border border-slate-300 shadow-sm transition ring-offset-1 ${
                          normalizeHex(colorValue).toLowerCase() === c.toLowerCase()
                            ? "ring-2 ring-violet-600"
                            : "hover:scale-105"
                        }`}
                        style={{ backgroundColor: c }}
                        aria-label={`Element color ${c}`}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Move, resize, and rotate with the canvas handles. Color applies to the selected layer only.
                  </p>
                </div>
              </div>
            )}

            {eventId && (
              <MyElementsPanel eventId={eventId} onInsert={insertFromMyElements} />
            )}

            <div className="space-y-2 pt-2 border-t border-slate-200">
              <Button onClick={downloadPNG} className="w-full gap-1.5">
                <Download className="w-4 h-4" /> Download PNG
              </Button>
              <Button
                onClick={() => void saveDesign()}
                disabled={saving}
                className="w-full gap-1.5 bg-violet-600 text-white hover:bg-violet-700 hover:text-white active:bg-violet-800 active:text-white focus-visible:text-white disabled:bg-violet-600 disabled:text-white disabled:opacity-80"
              >
                <Save className="w-4 h-4 text-white" />
                <span className="text-white">
                  {saving ? "Saving..." : meta.savedRowId ? "Update Saved Design" : "Save to My Designs"}
                </span>
              </Button>
              <Button
                onClick={() => navigate("/dashboard/design/my")}
                variant="ghost"
                className="w-full gap-1.5 text-slate-600"
              >
                <Palette className="w-4 h-4" /> Go to My Designs
              </Button>
              <Button
                onClick={() => navigate("/dashboard/design")}
                variant="ghost"
                className="w-full gap-1.5 text-slate-600"
              >
                <Plus className="w-4 h-4" /> Choose Another Template
              </Button>
            </div>
          </aside>

          {/* Canvas workspace — CSS scale only; export stays full resolution */}
          <div
            ref={workspaceRef}
            className="flex-1 min-w-0 min-h-[320px] overflow-hidden flex items-center justify-center rounded-lg border border-slate-200 bg-slate-100"
          >
            <div
              className="shrink-0 shadow-md rounded-md overflow-hidden border border-slate-200 bg-white"
              style={{
                width: meta.width * previewScale,
                height: meta.height * previewScale,
              }}
            >
              <div
                style={{
                  width: meta.width,
                  height: meta.height,
                  transform: `scale(${previewScale})`,
                  transformOrigin: "top left",
                }}
              >
                <canvas ref={canvasElRef} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DesignEditor;
