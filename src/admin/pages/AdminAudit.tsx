import BackendPendingState from "@/admin/components/BackendPendingState";

const AdminAudit = () => (
  <div>
    <div className="mb-8">
      <h1 className="text-2xl font-semibold text-foreground">Audit logs</h1>
      <p className="text-sm text-muted-foreground mt-1">
        Sensitive administrative actions with actor, target, and timestamp.
      </p>
    </div>
    <BackendPendingState
      title="Audit log store not connected"
      description="admin_audit_logs must be created with RLS that blocks ordinary users from inserting or modifying rows. Until approved, no audit entries are fabricated."
      dependency="admin_audit_logs + append-only policies"
    />
  </div>
);

export default AdminAudit;
