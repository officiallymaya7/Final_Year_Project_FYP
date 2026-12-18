import { useState, useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { Mail, Send, Loader2, CheckCircle2, XCircle, Users, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/lib/supabase";
import DashboardHeader from "@/components/DashboardHeader";
import FeatureGate from "@/components/FeatureGate";
import { loadCurrentUserPlan } from "@/lib/planAccess";
import type { UserPlanSnapshot } from "@/lib/entitlements";
import { isValidEmailFormat } from "@/lib/downloadArtifacts";
import {
  buildBulkConfirmCopy,
  formatSendOutcome,
  insertPersonalizationToken,
  resolveTestRecipient,
} from "@/lib/emailAutomationGuards";
import { splitEmailSubjectAndBody, stripMarkdownForEmail, stripSubjectPrefix } from "@/lib/emailContentFormat";

interface EventRow {
  id: string;
  name: string;
}

interface ParticipantRow {
  id: string;
  name: string;
  email: string | null;
  list_name: string;
  category?: string | null;
  attended?: boolean;
}

type RecipientFilter =
  | "selected"
  | "all_registered"
  | "checked_in"
  | "not_arrived"
  | "category";

const EmailAutomation = () => {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const [plan, setPlan] = useState<UserPlanSnapshot | null>(null);
  const [planLoading, setPlanLoading] = useState(true);

  const [events, setEvents] = useState<EventRow[]>([]);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loadingParticipants, setLoadingParticipants] = useState(false);

  const [subject, setSubject] = useState("");
  const [content, setContent] = useState("");
  const [sending, setSending] = useState(false);
  const [busyAction, setBusyAction] = useState<"preview" | "test" | "send" | null>(null);
  const [recipientFilter, setRecipientFilter] = useState<RecipientFilter>("selected");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [testEmail, setTestEmail] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastStatusNote, setLastStatusNote] = useState("");
  const [previewSnippet, setPreviewSnippet] = useState("");

  useEffect(() => {
    void loadCurrentUserPlan().then((snap) => {
      setPlan(snap);
      setPlanLoading(false);
    });
  }, []);

  useEffect(() => {
    const state = location.state as {
      generatedContent?: string;
      eventId?: string;
      subject?: string;
    } | null;
    if (state?.generatedContent) {
      const split = splitEmailSubjectAndBody(state.generatedContent);
      setContent(split.body || stripMarkdownForEmail(state.generatedContent));
      if (state.subject) {
        setSubject(stripSubjectPrefix(state.subject));
      } else if (split.subject) {
        setSubject(split.subject);
      }
    } else if (state?.subject) {
      setSubject(stripSubjectPrefix(state.subject));
    }
    if (state?.eventId) {
      setSelectedEventId(state.eventId);
    }
  }, [location.state]);

  useEffect(() => {
    const loadEvents = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("events")
        .select("id, name")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      setEvents(data || []);
      const preselect = searchParams.get("event_id");
      if (preselect) setSelectedEventId(preselect);
    };
    loadEvents();
  }, []);

  useEffect(() => {
    if (!selectedEventId) {
      setParticipants([]);
      return;
    }
    const loadParticipants = async () => {
      setLoadingParticipants(true);
      const [{ data }, { data: attendance }] = await Promise.all([
        supabase
          .from("participants")
          .select("id, name, email, list_name, category")
          .eq("event_id", selectedEventId),
        supabase
          .from("attendance")
          .select("participant_id")
          .eq("event_id", selectedEventId),
      ]);
      const attended = new Set((attendance || []).map((a) => String(a.participant_id)));
      const rows = (data || []).map((p) => ({ ...p, attended: attended.has(String(p.id)) }));
      setParticipants(rows);
      setSelectedIds(new Set());
      const firstEmail = rows.find((p) => isValidEmailFormat(p.email))?.email || "";
      setTestEmail(firstEmail);
      setLoadingParticipants(false);
    };
    loadParticipants();
  }, [selectedEventId]);

  const toggleParticipant = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    const withEmail = participants.filter((p) => isValidEmailFormat(p.email));
    if (selectedIds.size === withEmail.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(withEmail.map((p) => p.id)));
    }
  };

  const categories = Array.from(
    new Set(participants.map((p) => p.category).filter(Boolean) as string[])
  );

  const selectedEventName = events.find((e) => e.id === selectedEventId)?.name || "";

  const resolveRecipients = () => {
    let pool = participants.filter((p) => isValidEmailFormat(p.email));
    if (recipientFilter === "checked_in") pool = pool.filter((p) => p.attended);
    if (recipientFilter === "not_arrived") pool = pool.filter((p) => !p.attended);
    if (recipientFilter === "selected") pool = pool.filter((p) => selectedIds.has(p.id));
    if (recipientFilter === "category") {
      pool = pool.filter((p) => (p.category || "") === categoryFilter);
    }
    return pool.map((p) => ({
      id: p.id,
      email: (p.email as string).trim(),
      name: p.name,
    }));
  };

  const insertToken = (token: "{{name}}" | "{{email}}") => {
    const el = contentRef.current;
    const start = el?.selectionStart ?? content.length;
    const end = el?.selectionEnd ?? content.length;
    const next = insertPersonalizationToken(content, token, start, end);
    setContent(next.content);
    requestAnimationFrame(() => {
      if (!contentRef.current) return;
      contentRef.current.focus();
      contentRef.current.setSelectionRange(next.caret, next.caret);
    });
  };

  const sendToRecipients = async (
    recipients: { email: string; name: string }[],
    opts: { dryRun: boolean }
  ) => {
    const { data, error } = await supabase.functions.invoke("send-email", {
      body: {
        recipients,
        subject,
        content,
        eventId: selectedEventId || undefined,
        dryRun: opts.dryRun,
      },
    });
    if (error || !data?.success) {
      throw new Error(data?.error ?? error?.message ?? "Failed to send emails");
    }
    return data;
  };

  const validateComposer = () => {
    if (!subject.trim() || !content.trim()) {
      toast({ variant: "destructive", title: "Subject and content are required" });
      return false;
    }
    if (recipientFilter === "selected" && selectedIds.size === 0) {
      toast({ variant: "destructive", title: "Select at least one participant" });
      return false;
    }
    if (recipientFilter === "category" && !categoryFilter) {
      toast({ variant: "destructive", title: "Choose a category" });
      return false;
    }
    return true;
  };

  const handlePreview = async () => {
    if (sending || !validateComposer()) return;
    const recipients = resolveRecipients();
    if (recipients.length === 0) {
      toast({
        variant: "destructive",
        title: "No valid recipient emails",
        description: "Addresses must look like emails. That does not prove an inbox exists.",
      });
      return;
    }
    setSending(true);
    setBusyAction("preview");
    setLastStatusNote("");
    setPreviewSnippet("");
    try {
      const data = await sendToRecipients(recipients, { dryRun: true });
      const outcome = formatSendOutcome({ ...data, dryRun: true });
      setLastStatusNote(outcome.message);
      const sample = recipients[0];
      setPreviewSnippet(
        `To: ${sample.name} <${sample.email}>\nSubject: ${subject}\n\n${content
          .replace(/\{\{name\}\}/gi, sample.name)
          .replace(/\{\{email\}\}/gi, sample.email)}`
      );
      toast({ title: "Preview ready", description: "No emails were sent." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Preview failed", description: err.message });
    } finally {
      setSending(false);
      setBusyAction(null);
    }
  };

  const handleTestSend = async () => {
    if (sending || !validateComposer()) return;
    const pool = resolveRecipients();
    const one = resolveTestRecipient(pool, testEmail);
    if (!one) {
      toast({ variant: "destructive", title: "Choose a test recipient with a valid email" });
      return;
    }
    const ok = window.confirm(
      `Send a test email to ${one.name} <${one.email}>?\n\nThis uses the live email service.`
    );
    if (!ok) return;

    setSending(true);
    setBusyAction("test");
    try {
      const data = await sendToRecipients([one], { dryRun: false });
      const outcome = formatSendOutcome(data);
      setLastStatusNote(`Test email: ${outcome.message}`);
      toast({ title: `Test email accepted for ${one.email}`, description: outcome.message });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Test email failed", description: err.message });
    } finally {
      setSending(false);
      setBusyAction(null);
    }
  };

  const openBulkConfirm = () => {
    if (sending || !validateComposer()) return;
    const recipients = resolveRecipients();
    if (recipients.length === 0) {
      toast({
        variant: "destructive",
        title: "No valid recipient emails",
        description: "Addresses must look like emails. That does not prove an inbox exists.",
      });
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmedSend = async () => {
    if (sending) return;
    const recipients = resolveRecipients();
    if (recipients.length === 0) return;
    setConfirmOpen(false);
    setSending(true);
    setBusyAction("send");
    setLastStatusNote("");
    try {
      const data = await sendToRecipients(recipients, { dryRun: false });
      const outcome = formatSendOutcome(data);
      setLastStatusNote(outcome.message);
      toast({
        variant: outcome.tone === "failure" ? "destructive" : "default",
        title:
          outcome.tone === "partial"
            ? "Partially sent"
            : outcome.tone === "failure"
              ? "Send failed"
              : "Emails accepted",
        description: outcome.message,
      });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Send failed", description: err.message });
    } finally {
      setSending(false);
      setBusyAction(null);
    }
  };

  const participantsWithEmail = participants.filter((p) => isValidEmailFormat(p.email));
  const pendingRecipientCount = resolveRecipients().length;
  const confirmCopy = buildBulkConfirmCopy({
    eventName: selectedEventName,
    recipientCount: pendingRecipientCount,
    subject,
  });

  return (
    <FeatureGate
      snapshot={plan}
      loading={planLoading}
      flag="email_automation"
      featureLabel="Email automation"
    >
    <div className="min-h-screen bg-background flex flex-col">
      <DashboardHeader />

      <div className="flex-1 max-w-4xl mx-auto w-full px-6 py-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
            <Mail className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Email Automation</h1>
            <p className="text-sm text-muted-foreground">
              Select an event, choose participants, and send emails.
            </p>
          </div>
        </div>

        <div className="bg-card/60 backdrop-blur-xl border border-border/50 rounded-2xl p-5 space-y-3">
          <label className="text-sm font-medium">1. Select an Event</label>
          <select
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="w-full bg-background border border-border/50 rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="">-- Choose an event --</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>
        </div>

        {selectedEventId && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-card/60 backdrop-blur-xl border border-border/50 rounded-2xl p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-sm font-medium flex items-center gap-2">
                <Users className="w-4 h-4" /> 2. Recipients
              </label>
              <select
                value={recipientFilter}
                onChange={(e) => setRecipientFilter(e.target.value as RecipientFilter)}
                className="bg-background border border-border/50 rounded-lg px-2 py-1.5 text-xs"
              >
                <option value="selected">Manually selected</option>
                <option value="all_registered">All registered (valid email format)</option>
                <option value="category">Category</option>
                <option value="checked_in">Checked in</option>
                <option value="not_arrived">Not arrived</option>
              </select>
              {recipientFilter === "category" && (
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="bg-background border border-border/50 rounded-lg px-2 py-1.5 text-xs"
                >
                  <option value="">Choose category</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              )}
              {recipientFilter === "selected" && participantsWithEmail.length > 0 && (
                <button
                  onClick={toggleSelectAll}
                  className="text-xs text-primary hover:underline"
                >
                  {selectedIds.size === participantsWithEmail.length ? "Deselect All" : "Select All"}
                </button>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Only addresses with a valid email format are included. That checks formatting, not whether the inbox exists.
            </p>
            {lastStatusNote && (
              <p className="text-xs text-muted-foreground border border-border/40 rounded-lg px-2 py-1.5">
                {lastStatusNote}
              </p>
            )}
            {previewSnippet && (
              <pre className="text-xs whitespace-pre-wrap rounded-lg border border-primary/20 bg-primary/5 p-3 max-h-48 overflow-auto">
                {previewSnippet}
              </pre>
            )}

            {loadingParticipants ? (
              <div className="flex justify-center py-6">
                <Loader2 className="w-5 h-5 animate-spin text-primary" />
              </div>
            ) : participants.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">
                No participants found for this event.
              </p>
            ) : (
              <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                {participants.map((p) => (
                  <label
                    key={p.id}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg border text-sm cursor-pointer transition-colors ${
                      !p.email
                        ? "opacity-50 cursor-not-allowed border-border/30"
                        : selectedIds.has(p.id)
                        ? "border-primary bg-primary/10"
                        : "border-border/50 hover:bg-accent/20"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={!p.email}
                        checked={selectedIds.has(p.id)}
                        onChange={() => toggleParticipant(p.id)}
                        className="accent-primary"
                      />
                      <div>
                        <p className="font-medium">{p.name}</p>
                        <p className="text-xs text-muted-foreground">{p.list_name}</p>
                      </div>
                    </div>
                    {p.email ? (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <CheckCircle2 className="w-3.5 h-3.5 text-green-500" /> {p.email}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-xs text-destructive">
                        <XCircle className="w-3.5 h-3.5" /> No email
                      </span>
                    )}
                  </label>
                ))}
              </div>
            )}
          </motion.div>
        )}

        <div className="bg-card/60 backdrop-blur-xl border border-border/50 rounded-2xl p-5 space-y-3">
          <label className="text-sm font-medium">3. Write the Email</label>
          <Input
            placeholder="Subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="bg-background border-border/50"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => insertToken("{{name}}")}>
              Insert Name
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => insertToken("{{email}}")}>
              Insert Email
            </Button>
          </div>
          <Textarea
            ref={contentRef}
            placeholder="Email content will appear here (from Content Generation, or write your own)"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="min-h-[220px] bg-background border-border/50 resize-none"
          />
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Test email recipient</label>
            <select
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              className="w-full bg-background border border-border/50 rounded-lg px-3 py-2 text-sm"
            >
              <option value="">Choose recipient</option>
              {resolveRecipients().map((r) => (
                <option key={`${r.id || r.email}`} value={r.email}>
                  {r.name} — {r.email}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => void handlePreview()}
            disabled={sending || !selectedEventId}
            className="gap-2"
          >
            {busyAction === "preview" ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Eye className="w-4 h-4" />
            )}
            Preview Email
          </Button>
          <Button
            variant="outline"
            onClick={() => void handleTestSend()}
            disabled={sending || !selectedEventId}
            className="gap-2"
          >
            {busyAction === "test" ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Mail className="w-4 h-4" />
            )}
            Send Test Email
          </Button>
          <Button
            onClick={openBulkConfirm}
            disabled={sending || !selectedEventId}
            className="gap-2 shadow-lg shadow-primary/20"
          >
            {busyAction === "send" ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            Send Emails ({pendingRecipientCount})
          </Button>
        </div>
      </div>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-email-confirm-title"
            className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-xl space-y-4"
          >
            <h2 id="bulk-email-confirm-title" className="text-lg font-semibold">
              {confirmCopy.title}
            </h2>
            <p className="text-sm text-muted-foreground whitespace-pre-wrap">{confirmCopy.body}</p>
            <ul className="text-sm space-y-1 rounded-lg border border-border/50 bg-muted/30 p-3">
              <li><span className="text-muted-foreground">Event:</span> {selectedEventName || "—"}</li>
              <li><span className="text-muted-foreground">Recipients:</span> {pendingRecipientCount}</li>
              <li><span className="text-muted-foreground">Subject:</span> {subject || "—"}</li>
            </ul>
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={sending} onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button disabled={sending} onClick={() => void handleConfirmedSend()} className="gap-2">
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                Send Emails
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
    </FeatureGate>
  );
};

export default EmailAutomation;
