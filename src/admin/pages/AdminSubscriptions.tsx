import BackendPendingState from "@/admin/components/BackendPendingState";

const AdminSubscriptions = () => (
  <div>
    <div className="mb-8">
      <h1 className="text-2xl font-semibold text-foreground">Subscription management</h1>
      <p className="text-sm text-muted-foreground mt-1">
        Active, expired, and cancelled subscriptions with renewal history.
      </p>
    </div>
    <BackendPendingState
      title="Subscriptions backend not connected"
      description="No subscriptions table or authorized admin subscription APIs exist in production yet. This screen will list real subscription rows after the proposed migration is approved and applied — no fabricated data is shown."
      dependency="subscriptions + admin-subscriptions Edge Function"
    />
  </div>
);

export default AdminSubscriptions;
