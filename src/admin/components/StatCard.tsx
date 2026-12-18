import type { LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

interface StatCardProps {
  label: string;
  value: string | number | null;
  icon: LucideIcon;
  loading?: boolean;
  unavailable?: boolean;
  hint?: string;
}

const StatCard = ({ label, value, icon: Icon, loading, unavailable, hint }: StatCardProps) => {
  return (
    <div className="bg-card border border-border rounded-lg p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{label}</p>
          {loading ? (
            <Skeleton className="h-8 w-20 mt-2" />
          ) : unavailable || value == null ? (
            <p className="text-lg font-medium text-muted-foreground mt-1">Unavailable</p>
          ) : (
            <p className="text-xl sm:text-2xl font-semibold text-foreground mt-1 break-words leading-snug">
              {value}
            </p>
          )}
          {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
        </div>
        <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5 text-primary" />
        </div>
      </div>
    </div>
  );
};

export default StatCard;
