import { AlertTriangle } from "lucide-react";

type BackendPendingStateProps = {
  title: string;
  description: string;
  dependency?: string;
};

const BackendPendingState = ({ title, description, dependency }: BackendPendingStateProps) => {
  return (
    <div className="rounded-lg border border-border bg-card p-8 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-md bg-warning/10">
        <AlertTriangle className="h-6 w-6 text-warning" />
      </div>
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      <p className="mt-2 text-sm text-muted-foreground max-w-lg mx-auto">{description}</p>
      {dependency && (
        <p className="mt-4 text-xs text-muted-foreground">
          Pending approval: <span className="text-foreground">{dependency}</span>
        </p>
      )}
    </div>
  );
};

export default BackendPendingState;
