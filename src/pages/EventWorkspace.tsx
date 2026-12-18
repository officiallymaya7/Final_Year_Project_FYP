import { fetchBrandKit, saveBrandKit, type EventBrandKit } from "@/lib/eventBrandKit";
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft, Users, Palette, Award, CreditCard, Mail,
  QrCode, Sparkles, CalendarDays, MapPin, Loader2, CheckCircle2,
  RefreshCw, Pencil, BarChart3,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import DashboardHeader from "@/components/DashboardHeader";
import EventAssetPack from "@/components/EventAssetPack";
import ReportsTab from "@/components/ReportsTab";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

interface EventRow {
  id: string;
  name: string;
  type: string;
  start_date: string;
  end_date: string;
  venue: string | null;
  description: string | null;
  status?: string | null;
}

interface WorkspaceStats {
  participants: number;
  certificates: number;
  checkedIn: number;
  notArrived: number;
  eligible: number;
}

const LIFECYCLE = ["draft", "active", "completed", "cancelled", "archived"] as const;

const deriveLifecycle = (event: EventRow) => {
  if (event.status) return event.status;
  const today = new Date().toISOString().slice(0, 10);
  if (event.end_date && event.end_date < today) return "completed";
  if (event.start_date && event.start_date > today) return "upcoming";
  return "active";
};

const EventWorkspace = () => {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const [event, setEvent] = useState<EventRow | null>(null);
  const [stats, setStats] = useState<WorkspaceStats>({
    participants: 0,
    certificates: 0,
    checkedIn: 0,
    notArrived: 0,
    eligible: 0,
  });
  const [brandKit, setBrandKit] = useState<EventBrandKit | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusSupported, setStatusSupported] = useState(true);
  const [editForm, setEditForm] = useState({
    name: "",
    type: "",
    start_date: "",
    end_date: "",
    venue: "",
    description: "",
    status: "active",
  });

  const loadStats = useCallback(async (id: string) => {
    const [
      { count: participantsCount },
      { count: certificatesCount },
      { data: attendanceRows },
    ] = await Promise.all([
      supabase.from("participants").select("*", { count: "exact", head: true }).eq("event_id", id),
      supabase.from("certificates").select("*", { count: "exact", head: true }).eq("event_id", id),
      supabase.from("attendance").select("participant_id").eq("event_id", id),
    ]);

    const checkedIn = new Set((attendanceRows || []).map((a) => String(a.participant_id))).size;
    const registered = participantsCount || 0;
    setStats({
      participants: registered,
      certificates: certificatesCount || 0,
      checkedIn,
      notArrived: Math.max(0, registered - checkedIn),
      eligible: checkedIn,
    });
  }, []);

  const load = useCallback(async () => {
    if (!eventId) return;
    setIsLoading(true);

    let row: EventRow | null = null;
    const withStatus = await supabase
      .from("events")
      .select("id, name, type, start_date, end_date, venue, description, status")
      .eq("id", eventId)
      .single();

    if (withStatus.error && /column.*status/i.test(withStatus.error.message || "")) {
      setStatusSupported(false);
      const fallback = await supabase
        .from("events")
        .select("id, name, type, start_date, end_date, venue, description")
        .eq("id", eventId)
        .single();
      if (!fallback.error && fallback.data) {
        row = fallback.data as EventRow;
      }
    } else if (!withStatus.error && withStatus.data) {
      row = withStatus.data as EventRow;
      if (row.status == null) setStatusSupported(false);
    }

    if (row) {
      setEvent(row);
      setEditForm({
        name: row.name || "",
        type: row.type || "",
        start_date: row.start_date || "",
        end_date: row.end_date || "",
        venue: row.venue || "",
        description: row.description || "",
        status: row.status || deriveLifecycle(row),
      });
    }

    const kit = await fetchBrandKit(eventId).catch(() => null);
    setBrandKit(kit);
    await loadStats(eventId);
    setIsLoading(false);
  }, [eventId, loadStats]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onFocus = () => {
      if (eventId) void loadStats(eventId);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [eventId, loadStats]);

  const handleRefresh = async () => {
    if (!eventId) return;
    setRefreshing(true);
    await loadStats(eventId);
    setRefreshing(false);
    toast.success("Attendance statistics refreshed");
  };

  const handleSaveEvent = async () => {
    if (!eventId || !event) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: editForm.name.trim(),
        type: editForm.type.trim(),
        start_date: editForm.start_date,
        end_date: editForm.end_date,
        venue: editForm.venue.trim() || null,
        description: editForm.description.trim() || null,
      };
      if (statusSupported) payload.status = editForm.status;

      const { error } = await supabase.from("events").update(payload).eq("id", eventId);
      if (error) {
        if (/column.*status/i.test(error.message || "")) {
          setStatusSupported(false);
          delete payload.status;
          const { error: retryErr } = await supabase.from("events").update(payload).eq("id", eventId);
          if (retryErr) throw retryErr;
          toast.message("Event saved. Lifecycle status column not available until migration 007.");
        } else {
          throw error;
        }
      } else {
        toast.success("Event updated");
      }
      setEditing(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save event");
    } finally {
      setSaving(false);
    }
  };

  const hasSavedPackage = !!(brandKit?.package_key && brandKit?.selected_categories?.length);

  const modules = [
    {
      key: "participants",
      title: "Participants & Lists",
      description: "Manage guest lists, categories, and import/export data.",
      icon: Users,
      accent: "text-primary",
      bg: "from-primary/25 to-primary/5",
      onClick: () => navigate(`/dashboard/event/${eventId}/participants`),
    },
    {
      key: "designer",
      title: "Design Studio",
      description: hasSavedPackage
        ? "Continue your saved brand package — certificates, posters, banners & more."
        : "Pick your brand package once — it applies across certificates, posters, banners & more.",
      icon: Palette,
      accent: "text-secondary",
      bg: "from-secondary/25 to-secondary/5",
      onClick: () => {
        if (hasSavedPackage) {
          navigate(
            `/dashboard/event/${eventId}/design/editor?package=${brandKit!.package_key}&categories=${brandKit!.selected_categories.join(",")}`
          );
        } else {
          navigate(`/dashboard/event/${eventId}/design`);
        }
      },
    },
    {
      key: "certificates",
      title: "Certificates",
      description: "Generate certificates for attendance-eligible participants.",
      icon: Award,
      accent: "text-[#f9bb1e]",
      bg: "from-[#f9bb1e]/25 to-[#f9bb1e]/5",
      onClick: () => navigate(`/dashboard/event/${eventId}/participants`),
    },
    {
      key: "id-cards",
      title: "ID Cards",
      description: "Design, export, and email personalized ID cards with QR.",
      icon: CreditCard,
      accent: "text-cyan-400",
      bg: "from-cyan-400/25 to-cyan-400/5",
      onClick: () => navigate(`/dashboard/event/${eventId}/participants`),
    },
    {
      key: "emails",
      title: "Email Automation",
      description: "Send bulk or individual emails to participants.",
      icon: Mail,
      accent: "text-pink-400",
      bg: "from-pink-400/25 to-pink-400/5",
      onClick: () => navigate(`/dashboard/email-automation?event_id=${eventId}`),
    },
    {
      key: "qr-scan",
      title: "QR Check-in",
      description: "Scan participant QR codes and mark attendance live.",
      icon: QrCode,
      accent: "text-green-400",
      bg: "from-green-400/25 to-green-400/5",
      onClick: () => navigate(`/dashboard/qr-scan?event_id=${eventId}`),
    },
    {
      key: "content",
      title: "Content Studio (AI)",
      description: "Generate invitation emails, announcements & speaker letters with AI.",
      icon: Sparkles,
      accent: "text-purple-400",
      bg: "from-purple-400/25 to-purple-400/5",
      onClick: () => navigate(`/dashboard/content-generation?event_id=${eventId}`),
    },
  ];

  if (isLoading) {
    return (
      <div className="h-screen flex items-center justify-center bg-[#0f0a1f]">
        <Loader2 className="animate-spin text-primary h-8 w-8" />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-[#0f0a1f] text-center gap-4">
        <p className="text-muted-foreground">Event not found.</p>
        <button onClick={() => navigate("/dashboard/manage")} className="text-primary underline text-sm">
          Back to Dashboard
        </button>
      </div>
    );
  }

  const lifecycle = deriveLifecycle(event);

  return (
    <div className="min-h-screen bg-[#0f0a1f] text-foreground">
      <DashboardHeader />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <button
          onClick={() => navigate("/dashboard/manage")}
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-primary mb-6 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Dashboard
        </button>

        <div className="mb-10">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="inline-block text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full bg-primary/10 text-primary">
              {event.type}
            </span>
            <span className="inline-block text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-300">
              {lifecycle}
            </span>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-4xl font-black text-white mb-3">{event.name}</h1>
              <div className="flex flex-wrap items-center gap-5 text-sm text-gray-400 font-medium">
                <span className="flex items-center gap-1.5">
                  <CalendarDays className="w-4 h-4" /> {event.start_date} → {event.end_date}
                </span>
                {event.venue && (
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-4 h-4" /> {event.venue}
                  </span>
                )}
              </div>
              {event.description && (
                <p className="text-gray-400 mt-3 max-w-2xl leading-relaxed">{event.description}</p>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className="gap-1" onClick={() => setEditing((v) => !v)}>
                <Pencil className="w-3.5 h-3.5" /> {editing ? "Close editor" : "Edit event"}
              </Button>
              <Button variant="outline" size="sm" className="gap-1" onClick={() => void handleRefresh()} disabled={refreshing}>
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} /> Refresh stats
              </Button>
            </div>
          </div>
        </div>

        {editing && (
          <div className="mb-10 rounded-2xl border border-white/10 bg-card/40 p-5 space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">Edit event</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                value={editForm.name}
                onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Event name"
              />
              <Input
                value={editForm.type}
                onChange={(e) => setEditForm((f) => ({ ...f, type: e.target.value }))}
                placeholder="Type"
              />
              <Input
                type="date"
                value={editForm.start_date}
                onChange={(e) => setEditForm((f) => ({ ...f, start_date: e.target.value }))}
              />
              <Input
                type="date"
                value={editForm.end_date}
                onChange={(e) => setEditForm((f) => ({ ...f, end_date: e.target.value }))}
              />
              <Input
                value={editForm.venue}
                onChange={(e) => setEditForm((f) => ({ ...f, venue: e.target.value }))}
                placeholder="Venue"
                className="sm:col-span-2"
              />
              <Textarea
                value={editForm.description}
                onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Description"
                className="sm:col-span-2"
              />
              <select
                value={editForm.status}
                onChange={(e) => setEditForm((f) => ({ ...f, status: e.target.value }))}
                className="sm:col-span-2 bg-background border border-border rounded-lg px-3 py-2 text-sm"
                disabled={!statusSupported}
                title={
                  statusSupported
                    ? "Lifecycle status"
                    : "Requires migration 007 (events.status). Date-based status still shown."
                }
              >
                {LIFECYCLE.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            {!statusSupported && (
              <p className="text-xs text-amber-300">
                Lifecycle column not in DB yet — editing core fields still works. Approve migration 007 to persist status.
              </p>
            )}
            <div className="flex gap-2">
              <Button onClick={() => void handleSaveEvent()} disabled={saving || !editForm.name.trim()}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save changes"}
              </Button>
              <Button variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 mb-12">
          {[
            { label: "Registered", value: stats.participants, icon: Users, color: "text-primary" },
            { label: "Checked in", value: stats.checkedIn, icon: CheckCircle2, color: "text-green-400" },
            { label: "Not arrived", value: stats.notArrived, icon: Users, color: "text-amber-300" },
            { label: "Eligible", value: stats.eligible, icon: Award, color: "text-[#f9bb1e]" },
            { label: "Certificates", value: stats.certificates, icon: Award, color: "text-cyan-300" },
          ].map((s) => (
            <div key={s.label} className="p-5 rounded-[1.5rem] bg-card/40 border border-white/5 backdrop-blur-xl">
              <s.icon className={`h-5 w-5 ${s.color} mb-2`} />
              <div className="text-2xl font-black text-white">{s.value}</div>
              <div className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">{s.label}</div>
            </div>
          ))}
        </div>

        {brandKit && (
          <div className="mb-8 rounded-2xl border border-white/10 bg-card/30 p-4 flex flex-wrap items-center gap-4">
            <span className="text-xs uppercase tracking-wider text-gray-400 font-bold">Event branding</span>
            <span className="w-6 h-6 rounded-full border border-white/20" style={{ background: brandKit.primary_color }} />
            <span className="w-6 h-6 rounded-full border border-white/20" style={{ background: brandKit.secondary_color }} />
            <span className="w-6 h-6 rounded-full border border-white/20" style={{ background: brandKit.accent_color }} />
            <span className="text-xs text-gray-400">
              {brandKit.font_heading} / {brandKit.font_body}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                if (!eventId) return;
                const updated = await saveBrandKit(eventId, {
                  primary_color: brandKit.primary_color,
                  secondary_color: brandKit.secondary_color,
                  accent_color: brandKit.accent_color,
                });
                setBrandKit(updated);
                toast.success("Brand kit confirmed for posters, ID cards and certificates");
              }}
            >
              Apply across materials
            </Button>
          </div>
        )}

        <EventAssetPack eventId={event.id} eventName={event.name} />

        <h2 className="text-xl font-black text-white uppercase tracking-widest mb-6 mt-10">Workspace Tools</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-12">
          {modules.map((m) => (
            <button
              key={m.key}
              onClick={m.onClick}
              className={`group relative bg-gradient-to-br ${m.bg} border border-white/5 rounded-[2rem] p-7 text-left transition-all duration-300 hover:-translate-y-2 hover:shadow-2xl`}
            >
              <div className="w-12 h-12 rounded-xl bg-[#0f0a1f]/60 backdrop-blur-md flex items-center justify-center mb-5 border border-white/10 group-hover:scale-110 transition-all">
                <m.icon className={`w-6 h-6 ${m.accent}`} />
              </div>
              <h3 className="text-lg font-black mb-2 text-white group-hover:text-primary transition-colors">
                {m.title}
              </h3>
              <p className="text-xs text-gray-400 leading-relaxed font-medium">{m.description}</p>
            </button>
          ))}
        </div>

        <div className="rounded-2xl border border-white/10 bg-card/40 p-6">
          <div className="flex items-center gap-2 mb-4">
            <BarChart3 className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-bold text-white">Live attendance analytics</h2>
          </div>
          <ReportsTab eventId={event.id} />
        </div>
      </main>
    </div>
  );
};

export default EventWorkspace;
