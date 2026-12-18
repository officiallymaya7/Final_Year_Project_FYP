import { useCallback, useEffect, useState } from "react";
import { adminBilling } from "@/lib/adminApi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import BackendPendingState from "@/admin/components/BackendPendingState";

type PlanRow = {
  id: string;
  code: string;
  name: string;
  price_monthly: number;
  currency: string;
  features: unknown;
  limits: Record<string, number | null>;
  entitlements: Record<string, boolean>;
  is_active: boolean;
  sort_order: number;
};

const AdminPlans = () => {
  const { toast } = useToast();
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await adminBilling.listPlans();
    if (res.error) {
      setError(res.error);
      setPlans([]);
    } else {
      setPlans((res.data as PlanRow[]) ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const savePlan = async (plan: PlanRow) => {
    setSavingId(plan.id);
    const res = await adminBilling.updatePlan(plan.id, {
      name: plan.name,
      price_monthly: Number(plan.price_monthly),
      is_active: plan.is_active,
      limits: plan.limits,
      entitlements: plan.entitlements,
    });
    setSavingId(null);
    if (res.error) {
      toast({ variant: "destructive", title: "Save failed", description: res.error });
      return;
    }
    toast({ title: "Plan updated", description: plan.code });
    void load();
  };

  if (!loading && error) {
    return (
      <div>
        <div className="mb-8">
          <h1 className="text-2xl font-semibold text-foreground">Plan management</h1>
        </div>
        <BackendPendingState
          title="Plans backend not connected"
          description={error}
          dependency="APPLY_001_TO_004_PRODUCTION.sql + deploy admin-billing"
        />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-8 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Plan management</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Basic (code free) / Pro / Enterprise — synced with landing and checkout.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          Refresh
        </Button>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : (
        <div className="space-y-4">
          {plans.map((plan) => (
            <div key={plan.id} className="rounded-lg border border-border bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-3 justify-between">
                <div className="flex items-center gap-2">
                  <h2 className="font-semibold text-foreground">
                    {plan.code === "free" ? "BASIC" : plan.code.toUpperCase()}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">({plan.code})</span>
                  </h2>
                  <Badge variant={plan.is_active ? "secondary" : "outline"}>
                    {plan.is_active ? "Active" : "Inactive"}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  <Label htmlFor={`active-${plan.id}`}>Active</Label>
                  <Switch
                    id={`active-${plan.id}`}
                    checked={plan.is_active}
                    onCheckedChange={(v) =>
                      setPlans((prev) =>
                        prev.map((p) => (p.id === plan.id ? { ...p, is_active: v } : p))
                      )
                    }
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label>Name</Label>
                  <Input
                    value={plan.name}
                    onChange={(e) =>
                      setPlans((prev) =>
                        prev.map((p) => (p.id === plan.id ? { ...p, name: e.target.value } : p))
                      )
                    }
                  />
                </div>
                <div>
                  <Label>Monthly price ({plan.currency})</Label>
                  <Input
                    type="number"
                    value={plan.price_monthly}
                    onChange={(e) =>
                      setPlans((prev) =>
                        prev.map((p) =>
                          p.id === plan.id ? { ...p, price_monthly: Number(e.target.value) } : p
                        )
                      )
                    }
                  />
                </div>
                <div>
                  <Label>Events / month (blank = unlimited)</Label>
                  <Input
                    type="number"
                    value={plan.limits?.events_per_month ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setPlans((prev) =>
                        prev.map((p) =>
                          p.id === plan.id
                            ? {
                                ...p,
                                limits: {
                                  ...p.limits,
                                  events_per_month: raw === "" ? null : Number(raw),
                                },
                              }
                            : p
                        )
                      );
                    }}
                  />
                </div>
              </div>
              <Button size="sm" disabled={savingId === plan.id} onClick={() => void savePlan(plan)}>
                {savingId === plan.id ? "Saving…" : "Save plan"}
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminPlans;
