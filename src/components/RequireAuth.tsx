import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isAccountSuspended, isDemoAccount, isSuperAdmin } from "@/lib/roles";
import { resolvePostAuthDestination } from "@/lib/onboarding";

const ONBOARDING_EXEMPT_PREFIXES = ["/payment", "/profile"];

const RequireAuth = () => {
  const location = useLocation();
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [onboardingPath, setOnboardingPath] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const applySession = async (next: Session | null) => {
      if (!isMounted) return;
      setSession(next);
      if (!next?.user) {
        setOnboardingPath(null);
        setIsLoading(false);
        return;
      }

      const user = next.user;
      if (isAccountSuspended(user) || isSuperAdmin(user) || isDemoAccount(user)) {
        setOnboardingPath(null);
        setIsLoading(false);
        return;
      }

      const path = location.pathname;
      if (ONBOARDING_EXEMPT_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
        setOnboardingPath(null);
        setIsLoading(false);
        return;
      }

      try {
        const decision = await resolvePostAuthDestination(user);
        if (!isMounted) return;
        // Subscribed organizers (incl. authorized sandbox) must reach /dashboard.
        // Only force payment onboarding when they truly lack entitled access.
        if (
          decision.reason === "needs_plan" ||
          decision.reason === "resume_checkout"
        ) {
          setOnboardingPath(decision.path);
        } else {
          setOnboardingPath(null);
        }
      } catch {
        // Soft-fail: never lock organizers out if billing tables are missing
        if (isMounted) setOnboardingPath(null);
      }
      if (isMounted) setIsLoading(false);
    };

    void supabase.auth
      .getSession()
      .then(({ data }) => applySession(data.session))
      .catch(() => applySession(null));

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setIsLoading(true);
      void applySession(nextSession);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [location.pathname]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-6 h-6 animate-spin text-primary" aria-label="Checking sign-in" />
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/auth" replace />;
  }

  if (isAccountSuspended(session.user)) {
    return <Navigate to="/auth?suspended=1" replace />;
  }

  if (onboardingPath && onboardingPath !== location.pathname) {
    return <Navigate to={onboardingPath} replace />;
  }

  return <Outlet />;
};

export default RequireAuth;
