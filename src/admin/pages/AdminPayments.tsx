import { useCallback, useEffect, useState } from "react";
import { adminBilling } from "@/lib/adminApi";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import BackendPendingState from "@/admin/components/BackendPendingState";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

type PaymentRow = {
  id: string;
  user_id: string | null;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  provider_reference: string | null;
  is_demo: boolean;
  is_sandbox?: boolean;
  verified_at: string | null;
  created_at: string;
};

const AdminPayments = () => {
  const [rows, setRows] = useState<PaymentRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [byMonth, setByMonth] = useState<{ month: string; amount: number }[]>([]);
  const [totalRevenue, setTotalRevenue] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [payments, revenue] = await Promise.all([
      adminBilling.listPayments(page, 20),
      adminBilling.revenueSummary(),
    ]);

    if (payments.error) {
      setError(payments.error);
      setRows([]);
    } else {
      const raw = payments.raw as {
        data?: PaymentRow[];
        total?: number;
        note?: string;
        providerConfigured?: boolean;
      };
      setRows(raw?.data ?? []);
      setTotal(raw?.total ?? 0);
      setNote(raw?.note ?? null);
    }

    if (!revenue.error && revenue.raw) {
      const r = revenue.raw as {
        available?: boolean;
        totalRevenue?: number;
        byMonth?: { month: string; amount: number }[];
      };
      if (r.available) {
        setTotalRevenue(r.totalRevenue ?? 0);
        setByMonth(r.byMonth ?? []);
      } else {
        setTotalRevenue(null);
        setByMonth([]);
      }
    }

    setLoading(false);
  }, [page]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!loading && error) {
    return (
      <div>
        <div className="mb-8">
          <h1 className="text-2xl font-semibold text-foreground">Payments and revenue</h1>
        </div>
        <BackendPendingState
          title="Payments backend not connected"
          description={error}
          dependency="APPLY_001_TO_004_PRODUCTION.sql + deploy admin-billing"
        />
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div>
      <div className="mb-8 flex justify-between gap-4 items-end">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Payments and revenue</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Only verified, non-demo, non-sandbox succeeded payments count toward revenue. URL success is never trusted.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          Refresh
        </Button>
      </div>

      <Alert className="mb-6">
        <AlertTitle>Payment provider</AlertTitle>
        <AlertDescription>
          {note ??
            "Safepay webhook / reporter verification activates subscriptions. No fake payment rows are created from this dashboard."}
        </AlertDescription>
      </Alert>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <div className="rounded-lg border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">Verified revenue (excl. demo & sandbox)</p>
          <p className="text-2xl font-semibold mt-1">
            {totalRevenue == null
              ? "—"
              : new Intl.NumberFormat(undefined, {
                  style: "currency",
                  currency: "PKR",
                  maximumFractionDigits: 0,
                }).format(totalRevenue)}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card p-5">
          <p className="text-sm font-medium mb-3">Monthly verified revenue</p>
          {byMonth.length === 0 ? (
            <p className="text-sm text-muted-foreground">No verified payment rows yet.</p>
          ) : (
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={byMonth}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(261, 40%, 25%)" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="amount" fill="hsl(228, 87%, 60%)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            No payment records. Provider checkout will insert rows only after verified confirmation.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Provider ref</TableHead>
                <TableHead>Verified</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    {row.amount} {row.currency}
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
                  <TableCell>
                    <Badge variant="secondary">{row.status}</Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{row.provider_reference ?? "—"}</TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {row.verified_at ? new Date(row.verified_at).toLocaleString() : "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {new Date(row.created_at).toLocaleString()}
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

export default AdminPayments;
