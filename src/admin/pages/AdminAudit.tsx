import { useCallback, useEffect, useState } from "react";
import { adminBilling } from "@/lib/adminApi";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import BackendPendingState from "@/admin/components/BackendPendingState";

type AuditRow = {
  id: string;
  actor_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

const AdminAudit = () => {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await adminBilling.listAudit(page, 20);
    if (res.error) {
      setError(res.error);
      setRows([]);
      setTotal(0);
    } else {
      const raw = res.raw as { data?: AuditRow[]; total?: number };
      setRows(raw?.data ?? []);
      setTotal(raw?.total ?? 0);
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
          <h1 className="text-2xl font-semibold text-foreground">Audit logs</h1>
        </div>
        <BackendPendingState
          title="Audit log store not connected"
          description={error}
          dependency="APPLY_001_TO_004_PRODUCTION.sql + deploy admin-billing"
        />
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div>
      <div className="mb-8 flex justify-between items-end gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Audit logs</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Sensitive admin actions. Ordinary users cannot modify these rows.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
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
          <p className="p-6 text-sm text-muted-foreground">No audit entries yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Target</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="text-muted-foreground text-sm">
                    {new Date(row.created_at).toLocaleString()}
                  </TableCell>
                  <TableCell className="font-medium">{row.action}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {row.actor_id ? `${row.actor_id.slice(0, 8)}…` : "—"}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {row.target_type}:{row.target_id ? `${row.target_id.slice(0, 8)}…` : "—"}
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

export default AdminAudit;
