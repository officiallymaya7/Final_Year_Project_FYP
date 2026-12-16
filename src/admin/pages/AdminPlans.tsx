import BackendPendingState from "@/admin/components/BackendPendingState";

const AdminPlans = () => (
  <div>
    <div className="mb-8">
      <h1 className="text-2xl font-semibold text-foreground">Plan management</h1>
      <p className="text-sm text-muted-foreground mt-1">
        Free, Pro, and Enterprise entitlements — separate from authentication roles.
      </p>
    </div>
    <BackendPendingState
      title="Plan catalog backend not connected"
      description="Landing-page plan prices are marketing copy only. Configurable plans, limits, and activation require the proposed subscription_plans table and admin mutation APIs. Nothing here is hardcoded as live product data."
      dependency="subscription_plans schema + admin plan APIs"
    />
  </div>
);

export default AdminPlans;
