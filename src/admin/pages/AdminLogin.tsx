import { Navigate } from "react-router-dom";

/** Legacy /admin/login redirects to the unified Supabase Auth page. */
const AdminLogin = () => <Navigate to="/auth" replace />;

export default AdminLogin;
