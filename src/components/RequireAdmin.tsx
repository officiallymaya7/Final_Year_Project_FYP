import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAdminAuth } from "@/admin/context/AdminAuthContext";
import { isAccountSuspended } from "@/lib/roles";

/**
 * Protects /admin/* routes. Requires a Supabase Auth session with
 * server-controlled app_metadata.role of super_admin (or legacy admin).
 * Demo accounts and organizers are denied.
 */
const RequireAdmin = () => {
  const { user, isAdmin, isLoading } = useAdminAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-6 h-6 animate-spin text-primary" aria-label="Checking admin access" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" replace state={{ from: location.pathname }} />;
  }

  if (isAccountSuspended(user)) {
    return <Navigate to="/auth?suspended=1" replace />;
  }

  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
};

export default RequireAdmin;
