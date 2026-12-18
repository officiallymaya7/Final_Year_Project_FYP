import { Link } from "react-router-dom";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  hasEntitlement,
  type EntitlementFlags,
  type UserPlanSnapshot,
} from "@/lib/entitlements";
import { displayNameForPlanCode } from "@/lib/plans";

type Props = {
  snapshot: UserPlanSnapshot | null;
  loading?: boolean;
  flag: keyof EntitlementFlags;
  featureLabel: string;
  children: React.ReactNode;
};

/**
 * Client-side upgrade gate. Server/RLS must still enforce entitlements.
 */
export default function FeatureGate({
  snapshot,
  loading,
  flag,
  featureLabel,
  children,
}: Props) {
  if (loading || !snapshot) {
    return (
      <div className="min-h-[40vh] flex items-center justify-center text-muted-foreground text-sm">
        Checking plan access…
      </div>
    );
  }

  if (hasEntitlement(snapshot, flag)) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-[50vh] flex items-center justify-center px-4">
      <div className="max-w-md w-full text-center rounded-2xl border border-border/50 bg-card/60 p-8">
        <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
          <Lock className="h-5 w-5 text-primary" />
        </div>
        <h2 className="text-xl font-semibold mb-2">Upgrade required</h2>
        <p className="text-sm text-muted-foreground mb-6">
          {featureLabel} is not included in your{" "}
          <span className="text-foreground font-medium">
            {displayNameForPlanCode(snapshot.planCode)}
          </span>{" "}
          plan. Upgrade to Pro or Enterprise to unlock this feature.
        </p>
        <Button asChild>
          <Link to="/payment">View plans</Link>
        </Button>
      </div>
    </div>
  );
}
