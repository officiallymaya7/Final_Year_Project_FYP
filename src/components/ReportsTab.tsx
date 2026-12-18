import { useEffect, useMemo, useState } from "react";
import { Filter, BarChart3, Loader2, RefreshCw } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";

type EventReport = {
  id: string;
  name: string;
  type: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string | null;
  registered: number;
  checkedIn: number;
  notArrived: number;
  certificates: number;
};

type ReportsTabProps = {
  eventId?: string;
};

const deriveLifecycle = (row: {
  status?: string | null;
  start_date?: string | null;
  end_date?: string | null;
}) => {
  if (row.status) return row.status;
  const today = new Date().toISOString().slice(0, 10);
  if (row.end_date && row.end_date < today) return "completed";
  if (row.start_date && row.start_date > today) return "upcoming";
  return "active";
};

const ReportsTab = ({ eventId }: ReportsTabProps) => {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [category, setCategory] = useState("All Types");
  const [rows, setRows] = useState<EventReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setRows([]);
        return;
      }

      let eventsQuery = supabase
        .from("events")
        .select("id, name, type, start_date, end_date, status")
        .eq("user_id", user.id)
        .order("start_date", { ascending: false });

      if (eventId) eventsQuery = eventsQuery.eq("id", eventId);

      const { data: events, error: eventsErr } = await eventsQuery;
      if (eventsErr) throw eventsErr;

      const eventIds = (events || []).map((e) => e.id);
      if (eventIds.length === 0) {
        setRows([]);
        return;
      }

      const [{ data: participants }, { data: attendance }, { data: certificates }] =
        await Promise.all([
          supabase.from("participants").select("id, event_id").in("event_id", eventIds),
          supabase.from("attendance").select("participant_id, event_id").in("event_id", eventIds),
          supabase.from("certificates").select("id, event_id").in("event_id", eventIds),
        ]);

      const registeredByEvent = new Map<string, number>();
      const checkedByEvent = new Map<string, Set<string>>();
      const certsByEvent = new Map<string, number>();

      for (const p of participants || []) {
        registeredByEvent.set(p.event_id, (registeredByEvent.get(p.event_id) || 0) + 1);
      }
      for (const a of attendance || []) {
        if (!checkedByEvent.has(a.event_id)) checkedByEvent.set(a.event_id, new Set());
        checkedByEvent.get(a.event_id)!.add(String(a.participant_id));
      }
      for (const c of certificates || []) {
        certsByEvent.set(c.event_id, (certsByEvent.get(c.event_id) || 0) + 1);
      }

      setRows(
        (events || []).map((e) => {
          const registered = registeredByEvent.get(e.id) || 0;
          const checkedIn = checkedByEvent.get(e.id)?.size || 0;
          return {
            id: e.id,
            name: e.name,
            type: e.type,
            start_date: e.start_date,
            end_date: e.end_date,
            status: deriveLifecycle(e),
            registered,
            checkedIn,
            notArrived: Math.max(0, registered - checkedIn),
            certificates: certsByEvent.get(e.id) || 0,
          };
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reports");
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [eventId]);

  const years = useMemo(() => {
    const set = new Set<string>([String(new Date().getFullYear())]);
    for (const r of rows) {
      if (r.start_date) set.add(r.start_date.slice(0, 4));
    }
    return [...set].sort((a, b) => Number(b) - Number(a));
  }, [rows]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) if (r.type) set.add(r.type);
    return ["All Types", ...[...set].sort()];
  }, [rows]);

  const filtered = rows.filter((r) => {
    const matchYear = !r.start_date || r.start_date.startsWith(year);
    const matchCat = category === "All Types" || r.type === category;
    return matchYear && matchCat;
  });

  const totals = filtered.reduce(
    (acc, r) => {
      acc.registered += r.registered;
      acc.checkedIn += r.checkedIn;
      acc.certificates += r.certificates;
      return acc;
    },
    { registered: 0, checkedIn: 0, certificates: 0 }
  );

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-6">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-muted-foreground" />
          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="px-3 py-2 text-sm rounded-md border border-border bg-card text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="px-3 py-2 text-sm rounded-md border border-border bg-card text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        >
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <Button size="sm" variant="outline" onClick={() => void load()} className="gap-1">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
        <div className="rounded-xl border border-border bg-card/50 p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Registered</p>
          <p className="text-2xl font-bold">{totals.registered}</p>
        </div>
        <div className="rounded-xl border border-border bg-card/50 p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Checked in</p>
          <p className="text-2xl font-bold">{totals.checkedIn}</p>
        </div>
        <div className="rounded-xl border border-border bg-card/50 p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Certificates</p>
          <p className="text-2xl font-bold">{totals.certificates}</p>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16 text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : error ? (
        <div className="text-center py-16 text-destructive text-sm">{error}</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <BarChart3 className="w-12 h-12 mx-auto mb-3 opacity-40" />
          <p>No event analytics found for the selected filters.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted">
                <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Event</th>
                <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Type</th>
                <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Start</th>
                <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Registered</th>
                <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Checked in</th>
                <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Not arrived</th>
                <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Certificates</th>
                <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} className="border-t border-border hover:bg-muted/50 transition-colors">
                  <td className="px-4 py-3 font-medium text-card-foreground">{r.name}</td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 text-xs rounded-full bg-primary/10 text-primary font-medium">
                      {r.type || "—"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{r.start_date || "—"}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.registered}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.checkedIn}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.notArrived}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.certificates}</td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 text-xs rounded-full bg-emerald-500/10 text-emerald-600 font-medium capitalize">
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default ReportsTab;
