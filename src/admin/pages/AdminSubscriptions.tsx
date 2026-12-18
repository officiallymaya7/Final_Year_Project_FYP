import { useCallback, useEffect, useState } from "react";
import { adminBilling } from "@/lib/adminApi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import BackendPendingState from "@/admin/components/BackendPendingState";

type SubRow = {
  id: string;
  user_id: string;
  status: string;
  is_demo: boolean;
  is_sandbox?: boolean;
  current_period_end: string | null;
  created_at: string;
  subscription_plans?: { code: string; name: string; price_monthly: number } | null;
};

const AdminSubscriptions = () => {
  const { toast } = useToast();
  const [rows, setRows] = useState<SubRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState("");
  const [planCode, setPlanCode] = useState("pro");
  const [asDemo, setAsDemo] = useState(false);
  const [assigning, setAssigning] = useState(false);

  const effectivePlanCode = asDemo ? "enterprise" : planCode;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await adminBilling.listSubscriptions(page, 20, status === "all" ? "" : status);
    if (res.error) {
      setError(res.error);
      setRows([]);
      setTotal(0);
    } else {
      const raw = res.raw as { data?: SubRow[]; total?: number } | undefined;
      const list = Array.isArray(res.data)
        ? (res.data as SubRow[])
        : (raw?.data ?? []);
      setRows(list);
      setTotal(raw?.total ?? list.length);
    }
    setLoading(false);
  }, [page, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const assign = async () => {
    if (!userId.trim()) {
      toast({ variant: "destructive", title: "User ID required" });
      return;
    }
    setAssigning(true);
    const res = await adminBilling.assignSubscription(userId.trim(), effectivePlanCode, {
      isDemo: asDemo,
      days: 30,
    });
    setAssigning(false);
    if (res.error) {
      toast({ variant: "destructive", title: "Assign failed", description: res.error });
      return;
    }
    toast({
      title: asDemo ? "FYP demo Enterprise assigned" : "Subscription assigned",
      description: asDemo
        ? "Lifetime access · no payment record · excluded from MRR/revenue"
        : undefined,
    });
    setUserId("");
    void load();
  };

  const cancel = async (id: string) => {
    const res = await adminBilling.cancelSubscription(id);
    if (res.error) {
      toast({ variant: "destructive", title: "Cancel failed", description: res.error });
      return;
    }
    toast({ title: "Subscription cancelled" });
    void load();
  };

  if (!loading && error) {
    return (
      <div>
        <div className="mb-8">
          <h1 className="text-2xl font-semibold text-foreground">Subscription management</h1>
        </div>
        <BackendPendingState
          title="Subscriptions backend not connected"
          description={error}
          dependency="APPLY_001_TO_004_PRODUCTION.sql + deploy admin-billing"
        />
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-foreground">Subscription management</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Assign or cancel plans. Demo assignments never create payment rows.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-card p-4 mb-6 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <div className="md:col-span-2">
          <Label>Organizer user ID</Label>
          <Input value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="uuid" />
        </div>
        <div>
          <Label>Plan</Label>
          <Select
            value={effectivePlanCode}
            onValueChange={setPlanCode}
            disabled={asDemo}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="free">Basic (free)</SelectItem>
              <SelectItem value="pro">Pro</SelectItem>
              <SelectItem value="enterprise">Enterprise</SelectItem>
            </SelectContent>
          </Select>
          {asDemo && (
            <p className="text-[11px] text-muted-foreground mt-1">Demo always uses Enterprise</p>
          )}
        </div>
        <div>
          <Label>FYP demo (lifetime, no payment)</Label>
          <Select value={asDemo ? "yes" : "no"} onValueChange={(v) => setAsDemo(v === "yes")}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="no">No</SelectItem>
              <SelectItem value="yes">Yes</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button onClick={() => void assign()} disabled={assigning}>
          {assigning ? "Assigning…" : "Assign"}
        </Button>
      </div>

      <div className="flex gap-3 mb-4">
        <Select
          value={status}
          onValueChange={(v) => {
            setPage(1);
            setStatus(v);
          }}
        >
          <SelectTrigger className="w-40">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="cancelled">Cancelled</SelectItem>
            <SelectItem value="expired">Expired</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" onClick={() => void load()} disabled={loading}>
          Refresh
        </Button>
      </div>

      <div className="rounded-lg border border-border bg-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">No subscriptions yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Plan</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    {row.subscription_plans?.name ?? "—"}
                    {row.is_demo ? (
                      <Badge variant="outline" className="ml-2 text-[10px]">
                        Demo
                      </Badge>
                    ) : null}
                    {row.is_sandbox ? (
                      <Badge variant="outline" className="ml-2 text-[10px]">
                        Sandbox
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{row.user_id.slice(0, 8)}…</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{row.status}</Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {row.is_demo || !row.current_period_end
                      ? "Lifetime"
                      : new Date(row.current_period_end).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="text-right">
                    {row.status === "active" && (
                      <Button size="sm" variant="outline" onClick={() => void cancel(row.id)}>
                        Cancel
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="mt-4 flex justify-between text-xs text-muted-foreground">
        <span>
          {total} total · page {page} / {totalPages}
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
};

export default AdminSubscriptions;
