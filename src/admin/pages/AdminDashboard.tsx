import { useCallback, useEffect, useState } from "react";
import {
  Users,
  CalendarDays,
  Award,
  Mail,
  UserCheck,
  Wallet,
  CreditCard,
  UsersRound,
  Activity,
  TrendingUp,
} from "lucide-react";
import DashboardCharts from "@/admin/components/DashboardCharts";
import StatCard from "@/admin/components/StatCard";
import { fetchAdminStats, type AdminPlatformStats } from "@/lib/adminApi";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

const AdminDashboard = () => {
  const [stats, setStats] = useState<AdminPlatformStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const result = await fetchAdminStats();
    if (result.error) {
      setError(result.error);
      setStats(null);
    } else {
      setStats(result.stats);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => {
      void load();
    }, 60_000);
    return () => window.clearInterval(id);
  }, [load]);

  const formatMoney = (value: number | null | undefined) => {
    if (value == null) return null;
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: "PKR",
      maximumFractionDigits: 0,
    }).format(value);
  };

  const subsAvailable = !!stats?.availability.subscriptions;
  const paymentsAvailable = !!stats?.availability.payments;

  return (
    <div>
      <div className="mb-8 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Platform overview</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Live counts from authorized admin APIs using CREOVATOR design tokens. No fabricated metrics.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
          Refresh
        </Button>
      </div>

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertTitle>Could not load overview</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        <StatCard
          label="Total organizers"
          value={stats?.totalOrganizers ?? null}
          icon={Users}
          loading={isLoading}
        />
        <StatCard
          label="Active organizers"
          value={stats?.activeOrganizers ?? null}
          icon={UserCheck}
          loading={isLoading}
          unavailable={stats != null && stats.activeOrganizers == null}
          hint={stats?.activeOrganizersMetric}
        />
        <StatCard
          label="Total events"
          value={stats?.totalEvents ?? null}
          icon={CalendarDays}
          loading={isLoading}
        />
        <StatCard
          label="Total participants"
          value={stats?.totalParticipants ?? null}
          icon={UsersRound}
          loading={isLoading}
          unavailable={stats != null && stats.totalParticipants == null}
          hint={
            stats && !stats.availability.participants
              ? "participants table not readable"
              : undefined
          }
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 mb-4">
        <StatCard
          label="Certificates generated"
          value={stats?.certificatesGenerated ?? null}
          icon={Award}
          loading={isLoading}
        />
        <StatCard
          label="Emails sent"
          value={stats?.emailsSent ?? null}
          icon={Mail}
          loading={isLoading}
        />
        <StatCard
          label="Active subscriptions"
          value={stats?.activeSubscriptions ?? null}
          icon={CreditCard}
          loading={isLoading}
          unavailable={!subsAvailable}
          hint={subsAvailable ? undefined : "Requires approved subscriptions schema"}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
        <StatCard
          label="MRR (excl. demo/sandbox)"
          value={subsAvailable ? formatMoney(stats?.mrr ?? 0) : null}
          icon={TrendingUp}
          loading={isLoading}
          unavailable={!subsAvailable}
          hint="Active paid live subscriptions only — FYP demo and sandbox excluded"
        />
        <StatCard
          label="Recorded revenue"
          value={paymentsAvailable ? formatMoney(stats?.totalRevenue ?? 0) : null}
          icon={Wallet}
          loading={isLoading}
          unavailable={!paymentsAvailable}
          hint="Verified live payments only — demo and sandbox never counted"
        />
      </div>

      {stats && (
        <DashboardCharts
          organizers={stats.totalOrganizers}
          events={stats.totalEvents}
          certificates={stats.certificatesGenerated}
          emails={stats.emailsSent}
        />
      )}

      <div className="mt-8 rounded-lg border border-border bg-card p-5">
        <div className="flex items-center gap-2 mb-4">
          <Activity className="w-4 h-4 text-primary" />
          <h2 className="font-semibold text-foreground">Recent platform activity</h2>
        </div>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading activity…</p>
        ) : !stats?.recentActivity?.length ? (
          <p className="text-sm text-muted-foreground">No recent events or email logs yet.</p>
        ) : (
          <ul className="space-y-3">
            {stats.recentActivity.map((item, idx) => (
              <li
                key={`${item.type}-${item.at}-${idx}`}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-sm border-b border-border/60 pb-2 last:border-0"
              >
                <span className="text-foreground">{item.summary}</span>
                <span className="text-xs text-muted-foreground">
                  {new Date(item.at).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default AdminDashboard;
