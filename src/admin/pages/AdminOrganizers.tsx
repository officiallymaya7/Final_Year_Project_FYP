import { useCallback, useEffect, useState } from "react";
import { Search } from "lucide-react";
import { fetchAdminList, setOrganizerAccountStatus } from "@/lib/adminApi";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import BackendPendingState from "@/admin/components/BackendPendingState";

interface OrganizerRow {
  id: string;
  full_name?: string | null;
  email?: string | null;
  account_status?: string | null;
  is_demo?: boolean | null;
  created_at: string;
}

const PAGE_SIZE = 20;

const AdminOrganizers = () => {
  const { toast } = useToast();
  const [organizers, setOrganizers] = useState<OrganizerRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    id: string;
    action: "suspend" | "reactivate";
    name: string;
  } | null>(null);
  const [acting, setActing] = useState(false);
  const [statusSupported, setStatusSupported] = useState(true);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const result = await fetchAdminList<OrganizerRow>({
      table: "profiles",
      page,
      pageSize: PAGE_SIZE,
      search,
    });
    if (!result.success) {
      setError(result.error ?? "Failed to load organizers");
      setOrganizers([]);
      setTotal(0);
    } else {
      setOrganizers(result.data);
      setTotal(result.total);
      if (result.data.length > 0 && result.data.every((r) => r.account_status == null)) {
        setStatusSupported(false);
      } else if (result.data.some((r) => r.account_status != null)) {
        setStatusSupported(true);
      }
    }
    setIsLoading(false);
  }, [page, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const confirmAction = async () => {
    if (!pendingAction) return;
    setActing(true);
    const result = await setOrganizerAccountStatus(pendingAction.id, pendingAction.action);
    setActing(false);
    if (!result.success) {
      toast({
        variant: "destructive",
        title: "Action failed",
        description: result.error ?? "Could not update account status",
      });
      setPendingAction(null);
      return;
    }
    toast({
      title: pendingAction.action === "suspend" ? "Organizer suspended" : "Organizer reactivated",
      description: pendingAction.name,
    });
    setPendingAction(null);
    void load();
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-foreground">Organizer management</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Real profiles via authorized admin-list. Suspension requires migration 001 + admin-account deploy.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search by name or email"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setPage(1);
                setSearch(searchInput.trim());
              }
            }}
          />
        </div>
        <Button
          onClick={() => {
            setPage(1);
            setSearch(searchInput.trim());
          }}
        >
          Search
        </Button>
        <Button variant="outline" onClick={() => void load()} disabled={isLoading}>
          Refresh
        </Button>
      </div>

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : organizers.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">No organizers found.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {organizers.map((org) => {
                const status = org.account_status ?? "active";
                const suspended = status === "suspended";
                return (
                  <TableRow key={org.id}>
                    <TableCell className="font-medium">
                      {org.full_name || "—"}
                      {org.is_demo ? (
                        <Badge variant="outline" className="ml-2 text-[10px]">
                          Demo
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{org.email || "—"}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {new Date(org.created_at).toLocaleDateString()}
                    </TableCell>
                    <TableCell>
                      <Badge variant={suspended ? "destructive" : "secondary"}>
                        {statusSupported ? status : "unknown"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!statusSupported}
                        onClick={() =>
                          setPendingAction({
                            id: org.id,
                            action: suspended ? "reactivate" : "suspend",
                            name: org.full_name || org.email || org.id,
                          })
                        }
                      >
                        {suspended ? "Reactivate" : "Suspend"}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {total} total · page {page} of {totalPages}
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || isLoading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages || isLoading}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>

      {!statusSupported && (
        <div className="mt-8">
          <BackendPendingState
            title="Account status column not available yet"
            description="Suspend/reactivate buttons stay disabled until profiles.account_status exists (proposed migration 001) and admin-account is deployed. Destructive deletion is not offered."
            dependency="001_admin_rbac_helpers_and_suspension.sql + admin-account"
          />
        </div>
      )}

      <AlertDialog open={!!pendingAction} onOpenChange={(open) => !open && setPendingAction(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingAction?.action === "suspend" ? "Suspend organizer?" : "Reactivate organizer?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingAction?.action === "suspend"
                ? `This blocks ${pendingAction?.name} from organizer routes via server-controlled account_status. The account is not deleted.`
                : `This restores access for ${pendingAction?.name}.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={acting}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={acting} onClick={() => void confirmAction()}>
              {acting ? "Working…" : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AdminOrganizers;
