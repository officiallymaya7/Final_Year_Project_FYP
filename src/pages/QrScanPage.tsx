/**
 * Simple QR check-in — camera + manual search, CREOVATOR theme.
 * Secure opaque tokens only; attendance via record-attendance Edge Function.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  QrCode, CheckCircle2, AlertCircle, Loader2, ArrowLeft,
  Camera, CameraOff, User, RefreshCw,
} from "lucide-react";
import { Html5Qrcode } from "html5-qrcode";
import { supabase } from "../lib/supabase";
import { toast } from "sonner";
import FeatureGate from "@/components/FeatureGate";
import { loadCurrentUserPlan } from "@/lib/planAccess";
import type { UserPlanSnapshot } from "@/lib/entitlements";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  classifyScanError,
  scanFeedbackDetail,
  scanFeedbackTitle,
  type ScanFeedbackKind,
} from "@/lib/qrScanFeedback";

interface ParticipantDetail {
  id: string;
  name: string;
  email?: string;
  organization?: string;
  category?: string;
  list_name?: string;
}

type ScanState = "idle" | "loading" | "success" | "already" | "error";

const extractToken = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as { token?: string; participantId?: string; eventId?: string };
    if (parsed.token?.trim()) return parsed.token.trim();
    if (parsed.participantId || parsed.eventId) return null;
  } catch {
    if (/^[a-f0-9]{32,}$/i.test(trimmed)) return trimmed;
    if (trimmed.startsWith("creavator:")) return null;
  }
  return null;
};

const QrScanPage = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [plan, setPlan] = useState<UserPlanSnapshot | null>(null);
  const [planLoading, setPlanLoading] = useState(true);

  const urlEventId = params.get("event_id") || "";
  const [events, setEvents] = useState<{ id: string; name: string }[]>([]);
  const [eventId, setEventId] = useState(urlEventId);
  const [eventName, setEventName] = useState("");

  const [scanState, setScanState] = useState<ScanState>("idle");
  const [feedbackKind, setFeedbackKind] = useState<ScanFeedbackKind>("ready");
  const [participant, setParticipant] = useState<ParticipantDetail | null>(null);
  const [checkedInAt, setCheckedInAt] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanRef = useRef(0);
  const inFlightRef = useRef(false);
  const eventIdRef = useRef(eventId);
  eventIdRef.current = eventId;

  const [manualQuery, setManualQuery] = useState("");
  const [manualParticipants, setManualParticipants] = useState<ParticipantDetail[]>([]);
  const [manualParticipantId, setManualParticipantId] = useState("");
  const [manualLoading, setManualLoading] = useState(false);

  const [checkedInIds, setCheckedInIds] = useState<Set<string>>(new Set());
  const [recent, setRecent] = useState<{ name: string; at: string }[]>([]);
  const [registeredCount, setRegisteredCount] = useState(0);

  useEffect(() => {
    void loadCurrentUserPlan().then((snap) => {
      setPlan(snap);
      setPlanLoading(false);
    });
  }, []);

  useEffect(() => {
    void (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("events")
        .select("id, name")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      setEvents(data || []);
      if (!eventId && data?.[0]?.id) setEventId(data[0].id);
    })();
  }, []);

  const refreshAttendance = useCallback(async (eid: string) => {
    if (!eid) return;
    const [{ data: parts }, { data: att }, { data: ev }] = await Promise.all([
      supabase.from("participants").select("id,name,email,organization,category,list_name").eq("event_id", eid).order("name"),
      supabase.from("attendance").select("participant_id, checked_in_at").eq("event_id", eid).order("checked_in_at", { ascending: false }),
      supabase.from("events").select("name").eq("id", eid).maybeSingle(),
    ]);
    if (ev?.name) setEventName(ev.name);
    setManualParticipants((parts as ParticipantDetail[]) || []);
    setRegisteredCount((parts || []).length);
    const ids = new Set((att || []).map((a: { participant_id: string }) => String(a.participant_id)));
    setCheckedInIds(ids);
    const byId = new Map((parts || []).map((p: ParticipantDetail) => [p.id, p.name]));
    setRecent(
      (att || []).slice(0, 8).map((a: { participant_id: string; checked_in_at: string }) => ({
        name: byId.get(a.participant_id) || "Participant",
        at: a.checked_in_at
          ? new Date(a.checked_in_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : "",
      }))
    );
  }, []);

  useEffect(() => {
    if (eventId) void refreshAttendance(eventId);
  }, [eventId, refreshAttendance]);

  useEffect(() => {
    return () => {
      const s = scannerRef.current;
      scannerRef.current = null;
      inFlightRef.current = false;
      if (s) {
        s.stop().then(() => s.clear()).catch(() => {});
      }
    };
  }, []);

  const filteredManual = useMemo(() => {
    const q = manualQuery.trim().toLowerCase();
    if (!q) return manualParticipants;
    return manualParticipants.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.email || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q)
    );
  }, [manualParticipants, manualQuery]);

  const resetToReady = () => {
    setScanState("idle");
    setFeedbackKind("ready");
    setParticipant(null);
    setErrorMessage("");
    inFlightRef.current = false;
  };

  const applyResult = useCallback(async (data: any) => {
    if (data.eventName) setEventName(data.eventName);
    if (data.participant) setParticipant(data.participant as ParticipantDetail);
    const at = data.checkedInAt || data.checked_in_at;
    setCheckedInAt(
      at
        ? new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    );
    if (data.alreadyCheckedIn || data.already_checked_in) {
      setScanState("already");
      setFeedbackKind("already");
    } else {
      setScanState("success");
      setFeedbackKind("success");
      toast.success(`${data.participant?.name || "Participant"} checked in`);
    }
    const eid = eventIdRef.current;
    if (eid) await refreshAttendance(eid);
  }, [refreshAttendance]);

  const handleScan = useCallback(async (raw: string) => {
    const now = Date.now();
    if (inFlightRef.current) return;
    if (now - lastScanRef.current < 1800) return;
    lastScanRef.current = now;

    const token = extractToken(raw);
    if (!token) {
      setScanState("error");
      setFeedbackKind("invalid");
      setErrorMessage(scanFeedbackDetail("invalid"));
      return;
    }

    inFlightRef.current = true;
    setScanState("loading");
    setFeedbackKind("validating");
    setParticipant(null);
    setErrorMessage("");

    try {
      const { data, error } = await supabase.functions.invoke("record-attendance", {
        body: {
          mode: "qr",
          payload: { token },
          expectedEventId: eventIdRef.current || undefined,
        },
      });
      if (error || !data?.success) {
        throw new Error(data?.error || error?.message || "Check-in failed");
      }
      await applyResult(data);
    } catch (err: any) {
      const kind = classifyScanError(err?.message);
      setScanState("error");
      setFeedbackKind(kind);
      setErrorMessage(scanFeedbackDetail(kind, err?.message));
      toast.error(scanFeedbackTitle(kind));
    } finally {
      inFlightRef.current = false;
    }
  }, [applyResult]);

  const handleManualCheckIn = async () => {
    if (!eventId || !manualParticipantId) {
      toast.error("Select a participant");
      return;
    }
    if (inFlightRef.current || manualLoading) return;
    inFlightRef.current = true;
    setManualLoading(true);
    setScanState("loading");
    setFeedbackKind("validating");
    try {
      const { data, error } = await supabase.functions.invoke("record-attendance", {
        body: {
          mode: "manual",
          eventId,
          participantId: manualParticipantId,
          expectedEventId: eventId,
        },
      });
      if (error || !data?.success) {
        throw new Error(data?.error || error?.message || "Manual check-in failed");
      }
      await applyResult(data);
      setManualParticipantId("");
      setManualQuery("");
    } catch (err: any) {
      const kind = classifyScanError(err?.message);
      setScanState("error");
      setFeedbackKind(kind);
      setErrorMessage(scanFeedbackDetail(kind, err?.message));
      toast.error(scanFeedbackTitle(kind));
    } finally {
      setManualLoading(false);
      inFlightRef.current = false;
    }
  };

  const stopCamera = async () => {
    const s = scannerRef.current;
    scannerRef.current = null;
    setCameraOn(false);
    if (s) {
      try { await s.stop(); } catch { /* */ }
      try { s.clear(); } catch { /* */ }
    }
  };

  const startCamera = async () => {
    if (!eventId) {
      toast.error("Select an event first");
      return;
    }
    if (scannerRef.current) {
      await stopCamera();
    }
    resetToReady();
    setCameraOn(true);
    await new Promise((r) => setTimeout(r, 80));
    try {
      const scanner = new Html5Qrcode("qr-reader");
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 8, qrbox: { width: 260, height: 260 } },
        (decodedText) => {
          void handleScan(decodedText);
        },
        () => {}
      );
    } catch {
      setFeedbackKind("camera");
      setScanState("error");
      setErrorMessage(scanFeedbackDetail("camera"));
      toast.error(scanFeedbackTitle("camera"));
      scannerRef.current = null;
      setCameraOn(false);
    }
  };

  const notArrived = Math.max(0, registeredCount - checkedInIds.size);

  return (
    <FeatureGate
      snapshot={plan}
      loading={planLoading}
      flag="qr_checkin"
      featureLabel="QR check-in"
    >
      <div className="min-h-screen bg-background flex flex-col">
        <div className="flex items-center justify-between px-6 py-3 border-b border-border bg-card">
          <button
            onClick={() => {
              void stopCamera();
              navigate(-1);
            }}
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Back
          </button>
          <h1 className="font-bold text-[#F9BB1E] flex items-center gap-2">
            <QrCode className="h-4 w-4" /> QR Check-in
          </h1>
          <div className="w-16" />
        </div>

        <div className="flex-1 max-w-lg mx-auto w-full p-6 space-y-5">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Event</label>
            <select
              value={eventId}
              onChange={(e) => {
                void stopCamera();
                resetToReady();
                setEventId(e.target.value);
              }}
              className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2.5 text-sm"
            >
              <option value="">Select event</option>
              {events.map((e) => (
                <option key={e.id} value={e.id}>{e.name}</option>
              ))}
            </select>
            {eventName && (
              <p className="text-xs text-muted-foreground mt-1">{eventName}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-border bg-card p-3 text-center">
              <p className="text-2xl font-bold text-emerald-500">{checkedInIds.size}</p>
              <p className="text-xs text-muted-foreground">Checked in</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3 text-center">
              <p className="text-2xl font-bold text-amber-500">{notArrived}</p>
              <p className="text-xs text-muted-foreground">Not arrived</p>
            </div>
          </div>

          {cameraOn ? (
            <div className="space-y-2">
              <div id="qr-reader" className="w-full overflow-hidden rounded-xl border border-border" />
              <p className="text-xs text-center text-muted-foreground">
                {scanState === "loading"
                  ? scanFeedbackTitle("validating")
                  : scanFeedbackTitle("ready")}
              </p>
              <Button variant="outline" className="w-full gap-2" onClick={() => void stopCamera()}>
                <CameraOff className="h-4 w-4" /> Stop Camera
              </Button>
            </div>
          ) : (
            <Button className="w-full gap-2 bg-[#F9BB1E] text-[#0F0A1F] hover:bg-[#F9BB1E]/90" onClick={() => void startCamera()}>
              <Camera className="h-4 w-4" /> Open Camera
            </Button>
          )}

          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <p className="text-sm font-semibold">Manual Check-in</p>
            <Input
              placeholder="Search participant…"
              value={manualQuery}
              onChange={(e) => setManualQuery(e.target.value)}
              disabled={!eventId}
            />
            <select
              value={manualParticipantId}
              onChange={(e) => setManualParticipantId(e.target.value)}
              disabled={!eventId}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="">Select participant</option>
              {filteredManual.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {checkedInIds.has(p.id) ? " · checked in" : ""}
                  {p.category ? ` · ${p.category}` : ""}
                </option>
              ))}
            </select>
            <Button
              className="w-full"
              disabled={manualLoading || !manualParticipantId || !eventId || inFlightRef.current}
              onClick={() => void handleManualCheckIn()}
            >
              {manualLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirm check-in"}
            </Button>
          </div>

          {scanState === "loading" && (
            <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground py-4">
              <Loader2 className="h-4 w-4 animate-spin" /> {scanFeedbackTitle("validating")}
            </div>
          )}

          {(scanState === "success" || scanState === "already") && participant && (
            <div
              className={`rounded-xl border p-4 ${
                scanState === "success"
                  ? "border-emerald-300 bg-emerald-50 dark:bg-emerald-900/20"
                  : "border-amber-300 bg-amber-50 dark:bg-amber-900/20"
              }`}
            >
              <div className="flex items-start gap-3">
                {scanState === "success" ? (
                  <CheckCircle2 className="h-6 w-6 text-emerald-500 shrink-0" />
                ) : (
                  <AlertCircle className="h-6 w-6 text-amber-500 shrink-0" />
                )}
                <div>
                  <p className="font-semibold">{scanFeedbackTitle(feedbackKind)}</p>
                  <p className="font-medium flex items-center gap-2 mt-1">
                    <User className="h-4 w-4" /> {participant.name}
                  </p>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {scanFeedbackDetail(feedbackKind)}
                    {checkedInAt ? ` · ${checkedInAt}` : ""}
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="mt-3 gap-1"
                onClick={resetToReady}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Continue scanning
              </Button>
            </div>
          )}

          {scanState === "error" && (
            <div className="rounded-xl border border-red-300 bg-red-50 dark:bg-red-900/20 p-4">
              <p className="font-semibold text-red-700 dark:text-red-300 flex items-center gap-2">
                <AlertCircle className="h-5 w-5" /> {scanFeedbackTitle(feedbackKind)}
              </p>
              <p className="text-sm text-muted-foreground mt-1">{errorMessage}</p>
              <Button
                variant="ghost"
                size="sm"
                className="mt-3 gap-1"
                onClick={resetToReady}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Try again
              </Button>
            </div>
          )}

          {recent.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                Recent check-ins
              </p>
              <ul className="space-y-1.5">
                {recent.map((r, i) => (
                  <li
                    key={`${r.name}-${r.at}-${i}`}
                    className="flex items-center justify-between text-sm rounded-lg border border-border px-3 py-2"
                  >
                    <span>{r.name}</span>
                    <span className="text-xs text-muted-foreground">{r.at}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </FeatureGate>
  );
};

export default QrScanPage;
