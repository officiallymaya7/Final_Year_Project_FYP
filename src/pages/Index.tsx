import { toast } from 'sonner';
import { useNavigate, useSearchParams } from "react-router-dom";
import CustomEventForm, { type CustomEventFormData } from "../components/CustomEventForm";
import { useState, useEffect } from "react";
import { supabase } from "../lib/supabase";
import {
  CalendarDays, Users, ArrowLeft, Loader2, LayoutGrid,
  Sparkles, Trash2, AlertTriangle, Clock, TrendingUp
} from "lucide-react";
import DashboardSidebar, { type EventType } from "../components/DashboardSidebar";
import DashboardHeader from "../components/DashboardHeader";
import EventCreationForm, { type EventFormData } from "../components/EventCreationForm";
import ParticipantManagement from "../components/ParticipantManagement";
import { cn } from "../lib/utils";

type View = "overview" | "participants";

const EVENT_TYPES: EventType[] = ["tech", "wedding", "party", "birthday", "others"];

// ✅ Delete Confirmation Modal
const DeleteConfirmModal = ({
  eventName,
  onConfirm,
  onCancel,
  isDeleting,
}: {
  eventName: string;
  onConfirm: () => void;
  onCancel: () => void;
  isDeleting: boolean;
}) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
    <div className="bg-card border border-border rounded-2xl shadow-2xl p-6 max-w-md w-full mx-4 animate-in zoom-in-95 duration-200">
      <div className="flex items-center justify-center w-14 h-14 rounded-full bg-destructive/10 mx-auto mb-4">
        <AlertTriangle className="h-7 w-7 text-destructive" />
      </div>
      <h2 className="text-xl font-bold text-center text-foreground mb-2">Delete Event?</h2>
      <p className="text-sm text-muted-foreground text-center mb-1">
        You are about to permanently delete:
      </p>
      <p className="text-base font-semibold text-[#F9BB1E] text-center mb-4">
        "{eventName}"
      </p>
      <p className="text-xs text-muted-foreground text-center bg-destructive/5 border border-destructive/20 rounded-lg px-3 py-2 mb-6">
        ⚠️ This will also delete all participants and lists linked to this event. This action cannot be undone.
      </p>
      <div className="flex gap-3">
        <button
          onClick={onCancel}
          disabled={isDeleting}
          className="flex-1 px-4 py-2.5 rounded-xl border border-border text-sm font-medium hover:bg-muted/50 transition-colors disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          onClick={onConfirm}
          disabled={isDeleting}
          className="flex-1 px-4 py-2.5 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium hover:bg-destructive/90 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {isDeleting ? (
            <><Loader2 className="h-4 w-4 animate-spin" /> Deleting...</>
          ) : (
            <><Trash2 className="h-4 w-4" /> Yes, Delete</>
          )}
        </button>
      </div>
    </div>
  </div>
);

const Index = () => {
  const [events, setEvents] = useState<any[]>([]);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [totalParticipants, setTotalParticipants] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedEvent, setSelectedEvent] = useState<any>(null);
  const [view, setView] = useState<View>("overview");
  const typeFromUrl = searchParams.get("type");
  const initialType =
    typeFromUrl && EVENT_TYPES.includes(typeFromUrl as EventType)
      ? (typeFromUrl as EventType)
      : "tech";
  const [activeType, setActiveType] = useState<EventType>(initialType);
  const [showCreate, setShowCreate] = useState(Boolean(typeFromUrl));
  const [showCustomCreate, setShowCustomCreate] = useState(
    Boolean(typeFromUrl && typeFromUrl !== "tech")
  );
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    const t = searchParams.get("type");
    if (t && EVENT_TYPES.includes(t as EventType)) {
      setActiveType(t as EventType);
      if (t === "tech") {
        setShowCreate(true);
        setShowCustomCreate(false);
      } else {
        setShowCustomCreate(true);
        setShowCreate(false);
      }
    }
  }, [searchParams]);

  const fetchData = async () => {
    setIsLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { data: eventsData, error: eventsError } = await supabase
      .from('events')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    const { data: participantData } = await supabase
      .from('participants')
      .select('id, event_id');

    if (!eventsError && eventsData) {
      const formatted = eventsData.map(e => ({
        ...e,
        startDate: e.start_date,
        endDate: e.end_date,
      }));
      setEvents(formatted);

      if (participantData) {
        const myEventIds = eventsData.map(e => e.id);
        const myParticipants = participantData.filter(p => myEventIds.includes(p.event_id));
        setTotalParticipants(myParticipants.length);
      }
    }
    setIsLoading(false);
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleCreateEventSubmit = async (formData: any) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("User not logged in");

      // Client hint only when an active subscription exists (no silent free-tier downgrade).
      const { loadCurrentUserPlan } = await import("@/lib/planAccess");
      const plan = await loadCurrentUserPlan();
      if (plan.subscriptionStatus === "suspended") {
        throw new Error("Account suspended");
      }
      if (plan.source === "subscription" && plan.limits.events_per_month != null) {
        const { data: quota } = await supabase
          .from("event_quota_usage")
          .select("events_created")
          .eq("user_id", user.id)
          .eq(
            "year_month",
            `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, "0")}`
          )
          .maybeSingle();
        const used = quota?.events_created ?? 0;
        if (used >= plan.limits.events_per_month) {
          throw new Error(
            `Plan limit reached (${plan.limits.events_per_month} events/month on ${plan.planCode}).`
          );
        }
      }

      const { data, error } = await supabase
        .from('events')
        .insert([{
          name: formData.name,
          start_date: formData.startDate,
          end_date: formData.endDate,
          venue: formData.venue || formData.dayVenues?.[0] || "",
          day_venues: formData.dayVenues,
          type: formData.type || formData.customType,
          description: formData.description,
          user_id: user.id,
        }])
        .select()
        .single();

      if (error) throw error;

      await fetchData();
      setSelectedEvent(data);
      setView("participants");
      setShowCreate(false);
      setShowCustomCreate(false);
      toast.success("Event created successfully!");
    } catch (error: any) {
      toast.error("Error: " + error.message);
    }
  };

  const handleDeleteEvent = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const { error: participantsError } = await supabase
        .from('participants')
        .delete()
        .eq('event_id', deleteTarget.id);
      if (participantsError) throw participantsError;

      await supabase.from('event_days').delete().eq('event_id', deleteTarget.id);

      const { error: eventError } = await supabase
        .from('events')
        .delete()
        .eq('id', deleteTarget.id);
      if (eventError) throw eventError;

      toast.success(`"${deleteTarget.name}" deleted successfully!`);
      setDeleteTarget(null);
      await fetchData();
    } catch (err: any) {
      toast.error("Delete failed: " + err.message);
    } finally {
      setIsDeleting(false);
    }
  };

  // ✅ Upcoming Events — events after today
  const today = new Date().toISOString().split("T")[0];
  const upcomingEvents = events
    .filter(e => e.startDate && e.startDate >= today)
    .slice(0, 3);

  // ✅ Recent Events — recently updated/created (top 5)
  const recentEvents = events.slice(0, 5);

  // ✅ Stats — the center card now shows upcoming events
  const stats = [
    {
      label: "Total Events",
      value: events.length,
      icon: CalendarDays,
      color: "text-primary",
    },
    {
      label: "Upcoming Events",
      value: upcomingEvents.length > 0 ? upcomingEvents.length : "—",
      icon: TrendingUp,
      color: "text-purple-400",
      // also show a preview of upcoming events
      preview: upcomingEvents.map(e => e.name).join(", ") || "No upcoming events",
    },
    {
      label: "Participants",
      value: totalParticipants.toLocaleString(),
      icon: Users,
      color: "text-success",
    },
  ];

  if (isLoading) return (
    <div className="h-screen flex items-center justify-center">
      <Loader2 className="animate-spin text-primary" />
    </div>
  );

  return (
    <div className="flex h-screen bg-background text-foreground">
      {/* ✅ Sidebar — events and click handler passed */}
      <DashboardSidebar
        activeType={activeType}
        onTypeChange={setActiveType}
        onCreateEvent={() =>
          activeType === "tech" ? setShowCreate(true) : setShowCustomCreate(true)
        }
        events={events.map(e => ({
          id: e.id,
          name: e.name,
          type: e.type,
          startDate: e.startDate,
        }))}
        onEventClick={(event) => {
          navigate(`/dashboard/event/${event.id}`);
        }}
      />

      <main className="flex-1 flex flex-col overflow-hidden">
        <DashboardHeader />

        <div className="flex-1 overflow-y-auto p-6">
          {view === "overview" ? (
            <div className="max-w-6xl mx-auto space-y-8">
              <div>
                <h1 className="text-3xl font-bold text-[#F9BB1E]">Welcome, Organizer 👋</h1>
                <p className="text-muted-foreground mt-1">Showing all your events and real-time data.</p>
              </div>

              {/* ✅ Stats Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {stats.map((s) => (
                  <div
                    key={s.label}
                    className="bg-card/50 backdrop-blur-md p-6 rounded-xl border border-border shadow-sm"
                  >
                    <s.icon className={cn("h-5 w-5 mb-2", s.color)} />
                    <div className="text-3xl font-bold">{s.value}</div>
                    <div className="text-sm text-muted-foreground font-medium uppercase">
                      {s.label}
                    </div>
                    {/* ✅ Upcoming card with preview */}
                    {s.preview && (
                      <p className="text-xs text-muted-foreground mt-2 truncate" title={s.preview}>
                        {s.preview}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* ✅ My Events — Recent Activity Style */}
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <h2 className="text-xl font-semibold flex items-center gap-2">
                    <LayoutGrid className="h-5 w-5 text-primary" />
                    My Events
                  </h2>
                  <span className="text-xs text-muted-foreground">
                    {events.length} total
                  </span>
                </div>

                {/* Recent Activity List */}
                {recentEvents.length > 0 ? (
                  <div className="space-y-2">
                    {recentEvents.map((event) => (
                      <div
                        key={event.id}
                        className="group flex items-center justify-between p-4 border border-border rounded-xl bg-card hover:border-primary/50 transition-all"
                      >
                        {/* Left — event info */}
                        <button
                          className="flex items-center gap-4 flex-1 text-left"
                          onClick={() => {
                            navigate(`/dashboard/event/${event.id}`);
                          }}
                        >
                          {/* Timeline dot */}
                          <div className="w-2 h-2 rounded-full bg-primary shrink-0" />

                          <div className="min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-primary/10 text-primary">
                                {event.type}
                              </span>
                              <span className="font-semibold text-sm group-hover:text-[#F9BB1E] transition-colors truncate">
                                {event.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 text-xs text-muted-foreground">
                              <span className="flex items-center gap-1">
                                <CalendarDays className="w-3 h-3" />
                                {event.startDate || "No date"}
                              </span>
                              <span>📍 {event.venue || "TBD"}</span>
                            </div>
                          </div>
                        </button>

                        {/* Right — delete button */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget({ id: event.id, name: event.name });
                          }}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all opacity-0 group-hover:opacity-100 shrink-0"
                          title="Delete Event"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}

                    {/* All events — if there are more than 5 */}
                    {events.length > 5 && (
                      <p className="text-xs text-center text-muted-foreground pt-1">
                        + {events.length - 5} more events. Use sidebar to browse all.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="text-center py-20 border-2 border-dashed border-border rounded-2xl">
                    <p className="text-muted-foreground">
                      No events found. Create your first event to get started!
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            selectedEvent && (
              <div className="max-w-6xl mx-auto space-y-6">
                <button
                  onClick={() => { setView("overview"); fetchData(); }}
                  className="flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"
                >
                  <ArrowLeft className="h-4 w-4" /> Back to Dashboard
                </button>
                <div className="bg-card border border-border rounded-2xl shadow-xl">
                  <ParticipantManagement
                    eventType={selectedEvent.type}
                    eventData={selectedEvent}
                  />
                </div>
              </div>
            )
          )}
        </div>
      </main>

      {/* Delete Modal */}
      {deleteTarget && (
        <DeleteConfirmModal
          eventName={deleteTarget.name}
          onConfirm={handleDeleteEvent}
          onCancel={() => !isDeleting && setDeleteTarget(null)}
          isDeleting={isDeleting}
        />
      )}

      {showCreate && (
        <EventCreationForm
          onClose={() => setShowCreate(false)}
          onSubmit={handleCreateEventSubmit}
        />
      )}

      {showCustomCreate && (
        <CustomEventForm
          onClose={() => setShowCustomCreate(false)}
          onSubmit={handleCreateEventSubmit}
        />
      )}
    </div>
  );
};

export default Index;