import { useState, useRef, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Send,
  Sparkles,
  Plus,
  MessageSquare,
  Copy,
  ArrowRight,
  Loader2,
  Trash2,
  Pencil,
  Search,
  RefreshCw,
  Palette,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/lib/supabase";
import { useChatHistory } from "@/context/ChatHistoryContext";
import DashboardHeader from "@/components/DashboardHeader";
import FeatureGate from "@/components/FeatureGate";
import { loadCurrentUserPlan } from "@/lib/planAccess";
import type { UserPlanSnapshot } from "@/lib/entitlements";
import {
  lifecycleInstruction,
  resolveEventLifecycle,
  splitEmailSubjectAndBody,
  stripMarkdownForEmail,
  stripSubjectPrefix,
} from "@/lib/emailContentFormat";

const CONTENT_TYPES = [
  "Invitation Email",
  "Proposal Letter",
  "Congratulations Email",
  "Thank You Message",
  "Speaker Invitation",
  "Certificate Delivery Email",
  "Event Announcement",
  "Social Media Caption",
  "Speech / Opening Remarks",
  "Promotional Poster Copy",
];

interface EventOption {
  id: string;
  name: string;
  type: string | null;
  venue: string | null;
  start_date: string | null;
  end_date: string | null;
  description?: string | null;
}

const ContentGeneration = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [plan, setPlan] = useState<UserPlanSnapshot | null>(null);
  const [planLoading, setPlanLoading] = useState(true);
  const [events, setEvents] = useState<EventOption[]>([]);
  const [selectedEventId, setSelectedEventId] = useState(searchParams.get("event_id") || "");
  const [historyQuery, setHistoryQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const {
    sessions,
    activeSessionId,
    setActiveSessionId,
    loading: historyLoading,
    createNewSession,
    addMessage,
    updateSessionTitle,
    deleteSession,
    replaceLastAiMessage,
  } = useChatHistory();

  const [contentType, setContentType] = useState(CONTENT_TYPES[0]);
  const [prompt, setPrompt] = useState("");
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    void loadCurrentUserPlan().then((snap) => {
      setPlan(snap);
      setPlanLoading(false);
    });
  }, []);

  useEffect(() => {
    const loadEvents = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("events")
        .select("id, name, type, venue, start_date, end_date, description")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      setEvents((data as EventOption[]) || []);
    };
    void loadEvents();
  }, []);

  const activeSession = sessions.find((s) => s.id === activeSessionId);
  const selectedEvent = events.find((e) => e.id === selectedEventId) || null;

  const filteredSessions = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [sessions, historyQuery]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [activeSession?.messages, generating]);

  const buildHistoryPayload = () =>
    (activeSession?.messages || []).map((m) => ({
      role: m.role,
      content: m.content,
    }));

  const invokeGenerate = async (userPrompt: string, history = buildHistoryPayload()) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const lifecycle = selectedEvent
      ? resolveEventLifecycle(selectedEvent.start_date, selectedEvent.end_date)
      : "unknown";

    const { data, error } = await supabase.functions.invoke("generate-content", {
      body: {
        prompt: userPrompt,
        contentType,
        history,
        eventContext: selectedEvent
          ? {
              id: selectedEvent.id,
              name: selectedEvent.name,
              type: selectedEvent.type,
              venue: selectedEvent.venue,
              startDate: selectedEvent.start_date,
              endDate: selectedEvent.end_date,
              description: selectedEvent.description,
              lifecycle,
              lifecycleNote: lifecycleInstruction(lifecycle),
            }
          : null,
      },
    });

    if (controller.signal.aborted) {
      throw new Error("Generation cancelled");
    }
    if (error) throw new Error(error.message || "AI request failed");
    if (data?.error) throw new Error(data.error);
    let content = String(data?.content ?? "").trim();
    if (!content) {
      throw new Error("AI returned no content for this query. Please try again.");
    }
    // Prefer structured subject/body when the Edge Function returns them.
    if (data?.subject || data?.body) {
      const subject = stripSubjectPrefix(String(data.subject || ""));
      const body = stripMarkdownForEmail(String(data.body || content));
      content = subject ? `Subject: ${subject}\n\n${body}` : body;
    } else if (/email|invitation|congratulat|thank you|certificate delivery|announcement/i.test(contentType)) {
      const split = splitEmailSubjectAndBody(content);
      content = split.subject
        ? `Subject: ${split.subject}\n\n${split.body}`
        : stripMarkdownForEmail(content);
    }
    return content;
  };

  const handleSend = async () => {
    if (!prompt.trim() || generating || !activeSessionId) return;

    const currentPrompt = prompt;
    setPrompt("");
    setGenerating(true);

    await addMessage(activeSessionId, "user", currentPrompt, contentType);

    if (activeSession && activeSession.messages.length === 0) {
      void updateSessionTitle(activeSessionId, currentPrompt.slice(0, 40));
    }

    try {
      const content = await invokeGenerate(currentPrompt, [
        ...buildHistoryPayload(),
        { role: "user", content: currentPrompt },
      ]);
      await addMessage(activeSessionId, "ai", content, contentType);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Please try again.";
      if (message !== "Generation cancelled") {
        toast({
          variant: "destructive",
          title: "Generation Failed",
          description: message,
        });
      }
    } finally {
      setGenerating(false);
      abortRef.current = null;
    }
  };

  const handleRegenerate = async () => {
    if (!activeSessionId || generating || !activeSession) return;
    const lastUser = [...activeSession.messages].reverse().find((m) => m.role === "user");
    if (!lastUser) return;

    setGenerating(true);
    try {
      const historyBeforeAi = activeSession.messages
        .filter((m) => m.id !== [...activeSession.messages].reverse().find((x) => x.role === "ai")?.id)
        .map((m) => ({ role: m.role, content: m.content }));

      const content = await invokeGenerate(lastUser.content, historyBeforeAi);
      await replaceLastAiMessage(activeSessionId, content, contentType);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Please try again.";
      if (message !== "Generation cancelled") {
        toast({
          variant: "destructive",
          title: "Regeneration Failed",
          description: message,
        });
      }
    } finally {
      setGenerating(false);
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    toast({ title: "Cancelled", description: "Generation request was cancelled locally." });
  };

  const handleCopy = (content: string) => {
    void navigator.clipboard.writeText(content);
    toast({ title: "Copied to clipboard" });
  };

  const handleUseInEmail = (content: string) => {
    const split = splitEmailSubjectAndBody(content);
    navigate("/dashboard/email-automation", {
      state: {
        generatedContent: split.body || stripMarkdownForEmail(content),
        subject: split.subject || stripSubjectPrefix(contentType).slice(0, 120),
        eventId: selectedEventId || undefined,
      },
    });
  };

  const handleUseInDesign = (content: string) => {
    const params = new URLSearchParams();
    if (selectedEventId) params.set("event_id", selectedEventId);
    params.set("ai_copy", content.slice(0, 1500));
    navigate(`/dashboard/design?${params.toString()}`);
  };

  const confirmDelete = async (sessionId: string, title: string) => {
    if (!window.confirm(`Delete chat "${title}"? This cannot be undone.`)) return;
    const ok = await deleteSession(sessionId);
    if (!ok) {
      toast({ variant: "destructive", title: "Could not delete chat" });
      return;
    }
    toast({ title: "Chat deleted" });
  };

  const startRename = (sessionId: string, title: string) => {
    setRenamingId(sessionId);
    setRenameValue(title);
  };

  const commitRename = async () => {
    if (!renamingId) return;
    await updateSessionTitle(renamingId, renameValue);
    setRenamingId(null);
    setRenameValue("");
  };

  if (historyLoading) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <DashboardHeader />
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  return (
    <FeatureGate
      snapshot={plan}
      loading={planLoading}
      flag="ai_content"
      featureLabel="AI content generation"
    >
      <div className="min-h-screen bg-background flex flex-col">
        <DashboardHeader />

        <div className="flex-1 flex overflow-hidden">
          <aside className="w-64 border-r border-border bg-card/30 flex flex-col">
            <div className="p-3 space-y-2">
              <Button
                onClick={() => void createNewSession()}
                variant="outline"
                className="w-full justify-start gap-2 border-border/50"
              >
                <Plus className="w-4 h-4" />
                New Chat
              </Button>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                <Input
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Search chats"
                  className="pl-8 h-8 text-xs"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-3 space-y-1 pb-3">
              {filteredSessions.map((session) => (
                <div
                  key={session.id}
                  className={`group rounded-lg ${
                    session.id === activeSessionId
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-accent/30 hover:text-foreground"
                  }`}
                >
                  {renamingId === session.id ? (
                    <div className="flex items-center gap-1 px-2 py-1">
                      <Input
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void commitRename();
                          if (e.key === "Escape") setRenamingId(null);
                        }}
                        className="h-7 text-xs"
                        autoFocus
                      />
                      <Button size="sm" className="h-7 px-2" onClick={() => void commitRename()}>
                        Save
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center">
                      <button
                        onClick={() => setActiveSessionId(session.id)}
                        className="flex-1 flex items-center gap-2 px-3 py-2 text-sm text-left truncate"
                      >
                        <MessageSquare className="w-4 h-4 shrink-0" />
                        <span className="truncate">{session.title}</span>
                      </button>
                      <button
                        className="opacity-0 group-hover:opacity-100 p-1.5 hover:text-foreground"
                        title="Rename"
                        onClick={() => startRename(session.id, session.title)}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        className="opacity-0 group-hover:opacity-100 p-1.5 hover:text-destructive"
                        title="Delete"
                        onClick={() => void confirmDelete(session.id, session.title)}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </aside>

          <main className="flex-1 flex flex-col relative overflow-hidden">
            <div className="fixed inset-0 pointer-events-none -z-10">
              <div className="absolute -top-40 -left-40 w-[500px] h-[500px] rounded-full bg-primary/10 blur-[120px]" />
              <div className="absolute -bottom-40 -right-40 w-[400px] h-[400px] rounded-full bg-secondary/10 blur-[120px]" />
            </div>

            <div className="border-b border-border px-6 py-3 flex flex-wrap items-center gap-3">
              <Sparkles className="w-4 h-4 text-primary" />
              <span className="text-sm text-muted-foreground">Type:</span>
              <select
                value={contentType}
                onChange={(e) => setContentType(e.target.value)}
                className="bg-card/60 border border-border/50 rounded-lg px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary/20"
              >
                {CONTENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
              <span className="text-sm text-muted-foreground">Event:</span>
              <select
                value={selectedEventId}
                onChange={(e) => setSelectedEventId(e.target.value)}
                className="bg-card/60 border border-border/50 rounded-lg px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary/20 max-w-[220px]"
              >
                <option value="">Optional context</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
              </select>
            </div>

            <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-6">
              {!activeSession || activeSession.messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center">
                  <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
                    <Sparkles className="w-8 h-8 text-primary" />
                  </div>
                  <h2 className="text-xl font-bold">AI Content Assistant</h2>
                  <p className="text-muted-foreground mt-2 max-w-sm">
                    Draft emails, announcements, captions and speeches. Content is never emailed
                    automatically.
                  </p>
                </div>
              ) : (
                <div className="max-w-3xl mx-auto space-y-6">
                  <AnimatePresence initial={false}>
                    {activeSession.messages.map((msg) => (
                      <motion.div
                        key={msg.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[80%] rounded-2xl px-4 py-3 ${
                            msg.role === "user"
                              ? "bg-primary text-primary-foreground"
                              : "bg-card/60 backdrop-blur-xl border border-border/50"
                          }`}
                        >
                          {msg.role === "ai" && (
                            <span className="text-xs text-primary font-medium mb-1 block">
                              {msg.contentType}
                            </span>
                          )}
                          <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                          {msg.role === "ai" && (
                            <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-border/30">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 text-xs gap-1"
                                onClick={() => handleCopy(msg.content)}
                              >
                                <Copy className="w-3 h-3" /> Copy
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 text-xs gap-1"
                                onClick={() => void handleRegenerate()}
                                disabled={generating}
                              >
                                <RefreshCw className="w-3 h-3" /> Regenerate
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 text-xs gap-1 text-primary hover:text-primary"
                                onClick={() => handleUseInEmail(msg.content)}
                              >
                                <ArrowRight className="w-3 h-3" /> Use in Email
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 text-xs gap-1"
                                onClick={() => handleUseInDesign(msg.content)}
                              >
                                <Palette className="w-3 h-3" /> Use in Design
                              </Button>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    ))}
                    {generating && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="flex justify-start"
                      >
                        <div className="bg-card/60 backdrop-blur-xl border border-border/50 rounded-2xl px-4 py-3 flex items-center gap-3">
                          <Loader2 className="w-4 h-4 animate-spin text-primary" />
                          <span className="text-sm text-muted-foreground">Generating...</span>
                          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={handleCancel}>
                            Cancel
                          </Button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </div>

            <div className="p-4">
              <div className="max-w-3xl mx-auto relative">
                <motion.div
                  className="absolute -inset-[2px] rounded-2xl opacity-70"
                  style={{
                    background:
                      "conic-gradient(from 0deg, transparent 0%, hsl(var(--primary)) 15%, transparent 30%)",
                  }}
                  animate={{ rotate: 360 }}
                  transition={{ duration: 4, repeat: Infinity, ease: "linear" }}
                />

                <div className="relative flex items-end gap-2 bg-card/90 backdrop-blur-xl rounded-2xl p-2 border border-border/50">
                  <Textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder={`e.g. Write a ${contentType.toLowerCase()} for our Tech Conference 2026`}
                    className="min-h-[52px] max-h-32 resize-none bg-transparent border-0 focus-visible:ring-0"
                  />
                  <Button
                    onClick={() => void handleSend()}
                    disabled={generating || !prompt.trim()}
                    size="icon"
                    className="h-[44px] w-[44px] shrink-0 shadow-lg shadow-primary/20"
                  >
                    {generating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </main>
        </div>
      </div>
    </FeatureGate>
  );
};

export default ContentGeneration;
