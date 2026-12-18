import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import creovatorLogo from "@/assets/creovator-logo.png";
import {
  ArrowLeft,
  Check,
  Loader2,
  Lock,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";
import {
  fetchActiveSubscriptionPlans,
  formatPkr,
  isBasicPlanCode,
  type DisplayPlan,
} from "@/lib/plans";
import {
  clearSelectedPlan,
  resolveSelectedPlanCode,
  saveSelectedPlan,
  authPathForPlan,
} from "@/lib/planSelection";
import {
  activateBasicPlan,
  startSafepayCheckout,
  verifySafepayPayment,
} from "@/lib/billingApi";
import { supabase } from "@/lib/supabase";
import type { PlanCode } from "@/lib/entitlements";

type UiPhase =
  | "loading"
  | "select"
  | "processing"
  | "verifying"
  | "success"
  | "failed"
  | "cancelled"
  | "config_required";

const PaymentPage = () => {
  const navigate = useNavigate();
  const location = useLocation() as {
    state?: { planCode?: string; planName?: string };
  };
  const [searchParams] = useSearchParams();

  const [plans, setPlans] = useState<DisplayPlan[]>([]);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [selectedCode, setSelectedCode] = useState<PlanCode | null>(null);
  const [phase, setPhase] = useState<UiPhase>("loading");
  const [note, setNote] = useState<string | null>(null);
  const [isSandbox, setIsSandbox] = useState(false);
  const [authed, setAuthed] = useState(false);

  const selected = useMemo(
    () => plans.find((p) => p.code === selectedCode) ?? null,
    [plans, selectedCode]
  );

  const loadPlans = useCallback(async () => {
    setPhase("loading");
    const res = await fetchActiveSubscriptionPlans();
    setPlans(res.plans);
    setPlansError(res.error);
    const resolved = resolveSelectedPlanCode({
      statePlanCode: location.state?.planCode,
      statePlanName: location.state?.planName,
      searchParams,
    });
    if (resolved && res.plans.some((p) => p.code === resolved)) {
      setSelectedCode(resolved);
    } else if (res.plans.length > 0) {
      const preferred =
        res.plans.find((p) => p.code === "pro") ?? res.plans[0];
      setSelectedCode(preferred.code);
    }
    setPhase("select");
  }, [location.state, searchParams]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setAuthed(!!data.session?.user);
    });
  }, []);

  // Return from Safepay: never trust URL alone — verify server-side
  useEffect(() => {
    const tracker = searchParams.get("tracker");
    const status = searchParams.get("status");
    if (status === "cancelled" || status === "failed") {
      setPhase(status === "cancelled" ? "cancelled" : "failed");
      setNote(
        status === "cancelled"
          ? "Checkout was cancelled. You can try again when ready."
          : "Payment failed. No charge was completed. You can retry."
      );
      return;
    }
    if (!tracker) return;

    let cancelled = false;
    setPhase("verifying");
    setNote("Confirming payment with Safepay…");
    void (async () => {
      const result = await verifySafepayPayment(tracker);
      if (cancelled) return;
      if (result.status === "succeeded" && result.activated) {
        clearSelectedPlan();
        // Refresh JWT so sandbox_billing_allowed app_metadata (if updated) is visible to RequireAuth
        await supabase.auth.refreshSession();
        setPhase("success");
        setNote("Subscription activated after verified payment.");
        return;
      }
      if (result.status === "succeeded" && !result.activated) {
        setPhase("failed");
        setNote(
          result.error ||
            "Payment verified but subscription was not activated. Contact support if this persists."
        );
        return;
      }
      if (result.status === "pending") {
        setPhase("verifying");
        setNote("Payment is still processing. This page will keep checking…");
        return;
      }
      setPhase("failed");
      setNote(result.error || "Could not verify payment. Please retry or contact support.");
    })();
    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  const requireAuthThen = async (plan: DisplayPlan) => {
    const { data } = await supabase.auth.getSession();
    if (!data.session?.user) {
      saveSelectedPlan(plan.code, plan.name);
      navigate(authPathForPlan("signup", plan.code));
      return false;
    }
    return true;
  };

  const handleSelect = (plan: DisplayPlan) => {
    if (!plan.isActive) return;
    setSelectedCode(plan.code);
    saveSelectedPlan(plan.code, plan.name);
    setNote(null);
    if (phase !== "select") setPhase("select");
  };

  const handleActivateOrPay = async () => {
    if (!selected) return;
    const ok = await requireAuthThen(selected);
    if (!ok) return;

    setPhase("processing");
    setNote(null);

    if (isBasicPlanCode(selected.code)) {
      const res = await activateBasicPlan();
      if (!res.success) {
        setPhase("failed");
        setNote(res.error || "Could not activate Basic plan.");
        toast.error(res.error || "Activation failed");
        return;
      }
      clearSelectedPlan();
      setPhase("success");
      toast.success("Basic plan activated");
      return;
    }

    if (selected.code !== "pro" && selected.code !== "enterprise") {
      setPhase("failed");
      setNote("Invalid plan for checkout.");
      return;
    }

    const origin = window.location.origin;
    const res = await startSafepayCheckout({
      planCode: selected.code,
      redirectUrl: `${origin}/payment?status=return`,
      cancelUrl: `${origin}/payment?status=cancelled&plan=${selected.code}`,
    });

    if (res.notConfigured) {
      setPhase("config_required");
      setNote(res.error);
      return;
    }
    if (!res.checkoutUrl) {
      setPhase("failed");
      setNote(res.error || "Checkout could not be started.");
      toast.error(res.error || "Checkout failed");
      return;
    }

    setIsSandbox(res.isSandbox === true);
    window.location.assign(res.checkoutUrl);
  };

  const ctaLabel = !selected
    ? "Select a plan"
    : isBasicPlanCode(selected.code)
      ? "Activate Basic Plan"
      : "Continue to Secure Payment";

  if (phase === "loading") {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (phase === "success") {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4">
        <div className="max-w-md w-full text-center">
          <div className="w-20 h-20 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center mx-auto mb-6">
            <Check className="w-10 h-10 text-primary" />
          </div>
          <h1 className="text-3xl font-bold text-foreground mb-3">You are all set</h1>
          <p className="text-muted-foreground mb-8">
            {selected
              ? `Your ${selected.name} plan is active.`
              : "Your subscription is active."}{" "}
            {note}
          </p>
          <Button
            size="lg"
            className="h-12 px-8"
            onClick={() => {
              void (async () => {
                clearSelectedPlan();
                await supabase.auth.refreshSession();
                navigate("/dashboard", { replace: true });
              })();
            }}
          >
            Go to Organizer Dashboard
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="fixed inset-0 pointer-events-none -z-10">
        <div className="absolute -top-40 -left-40 w-[500px] h-[500px] rounded-full bg-primary/10 blur-[120px]" />
        <div className="absolute -bottom-40 -right-40 w-[400px] h-[400px] rounded-full bg-secondary/10 blur-[120px]" />
      </div>

      <header className="border-b border-border/40 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <button
            type="button"
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
            onClick={() => navigate("/")}
          >
            <ArrowLeft className="h-4 w-4" /> Back
          </button>
          <img src={creovatorLogo} alt="Creovator" className="h-10 object-contain" />
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Lock className="h-3.5 w-3.5" /> Secure checkout
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-10 grid lg:grid-cols-[1.2fr_0.8fr] gap-8">
        <section>
          <div className="mb-6">
            <h1 className="text-3xl font-bold tracking-tight">Choose your plan</h1>
            <p className="text-muted-foreground mt-2">
              Monthly billing in PKR. Prices come from your Creovator subscription catalog.
            </p>
            {!authed && (
              <p className="text-sm text-amber-400/90 mt-2">
                You will sign in or create an account before activation or payment.
              </p>
            )}
          </div>

          {plansError || plans.length === 0 ? (
            <div className="rounded-2xl border border-border/60 bg-card/50 p-8 text-center">
              <p className="font-medium mb-2">Plans unavailable</p>
              <p className="text-sm text-muted-foreground mb-4">{plansError}</p>
              <Button variant="outline" onClick={() => void loadPlans()}>
                <RefreshCw className="h-4 w-4 mr-2" /> Retry
              </Button>
            </div>
          ) : (
            <div className="grid sm:grid-cols-3 gap-4">
              {plans.map((p) => {
                const active = selectedCode === p.code;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={!p.isActive}
                    onClick={() => handleSelect(p)}
                    className={`text-left rounded-2xl border p-5 transition-all ${
                      active
                        ? "border-primary bg-primary/15 shadow-[0_0_30px_rgba(99,102,241,0.25)]"
                        : "border-border/50 bg-card/40 hover:border-primary/40"
                    } ${!p.isActive ? "opacity-50 cursor-not-allowed" : ""}`}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <Badge variant="secondary">{p.name}</Badge>
                      {p.highlighted && (
                        <span className="text-[10px] uppercase tracking-wider text-primary">Popular</span>
                      )}
                    </div>
                    <div className="text-2xl font-bold mb-3">
                      {p.priceMonthly <= 0 ? "Free" : formatPkr(p.priceMonthly)}
                      {p.priceMonthly > 0 && (
                        <span className="text-sm font-normal text-muted-foreground">/month</span>
                      )}
                    </div>
                    <ul className="space-y-2">
                      {p.features.slice(0, 5).map((f) => (
                        <li key={f} className="flex gap-2 text-xs text-muted-foreground">
                          <Check className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </button>
                );
              })}
            </div>
          )}

          {(phase === "failed" || phase === "cancelled" || phase === "config_required" || phase === "verifying") && (
            <div
              className={`mt-6 rounded-xl border px-4 py-3 text-sm ${
                phase === "verifying"
                  ? "border-primary/30 bg-primary/10"
                  : "border-destructive/40 bg-destructive/10 text-destructive-foreground"
              }`}
            >
              {phase === "verifying" && (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> {note}
                </span>
              )}
              {phase !== "verifying" && (note || "Something went wrong.")}
              {phase === "config_required" && (
                <p className="mt-2 text-muted-foreground">
                  An administrator must configure Safepay Edge Function secrets before paid checkout works.
                </p>
              )}
            </div>
          )}
        </section>

        <aside className="rounded-2xl border border-border/50 bg-card/60 backdrop-blur-xl p-6 h-fit sticky top-24">
          <div className="flex items-center gap-2 mb-4">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <h2 className="font-semibold">Order summary</h2>
          </div>

          {selected ? (
            <>
              <div className="space-y-3 text-sm mb-6">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Plan</span>
                  <span className="font-medium">{selected.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Billing period</span>
                  <span className="font-medium">Monthly</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Currency</span>
                  <span className="font-medium">{selected.currency}</span>
                </div>
                <div className="border-t border-border/40 pt-3 flex justify-between text-base">
                  <span className="font-medium">Due today</span>
                  <span className="font-bold">
                    {selected.priceMonthly <= 0 ? "₨0" : formatPkr(selected.priceMonthly)}
                  </span>
                </div>
              </div>

              {isSandbox || searchParams.get("status") ? (
                <Badge className="mb-4 bg-amber-500/20 text-amber-200 border-none">
                  Sandbox / test mode when Safepay env is sandbox
                </Badge>
              ) : null}

              <Button
                className="w-full h-12"
                disabled={!selected || phase === "processing" || phase === "verifying"}
                onClick={() => void handleActivateOrPay()}
              >
                {phase === "processing" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" /> Processing…
                  </>
                ) : (
                  ctaLabel
                )}
              </Button>

              <button
                type="button"
                className="w-full mt-3 text-sm text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setSelectedCode(null);
                  setPhase("select");
                }}
              >
                Change plan
              </button>

              <p className="text-xs text-muted-foreground mt-6 leading-relaxed">
                Card details are entered only on Safepay-hosted checkout. Creovator never stores card
                numbers or CVV. Paid access activates only after server-verified payment (webhook or
                reporter API). Automatic Safepay recurring billing requires separate Safepay plan setup;
                this release grants verified one-month access with manual renewal.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Select a plan to continue.</p>
          )}
        </aside>
      </main>
    </div>
  );
};

export default PaymentPage;
