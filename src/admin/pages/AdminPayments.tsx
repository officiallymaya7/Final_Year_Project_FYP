import BackendPendingState from "@/admin/components/BackendPendingState";

const AdminPayments = () => (
  <div>
    <div className="mb-8">
      <h1 className="text-2xl font-semibold text-foreground">Payments and revenue</h1>
      <p className="text-sm text-muted-foreground mt-1">
        Verified provider transactions only. URL query success is never treated as payment proof.
      </p>
    </div>
    <BackendPendingState
      title="Payment records unavailable"
      description="create-payment currently starts a gateway session but does not persist verified settlements. MRR, revenue by plan, and transaction tables require an approved payments schema plus provider webhook confirmation before paid subscriptions activate."
      dependency="payments table + PayFast (or provider) webhook verification"
    />
  </div>
);

export default AdminPayments;
