import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import RequireAuth from "./RequireAuth";

const getSession = vi.fn();
const unsubscribe = vi.fn();
const onAuthStateChange = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      onAuthStateChange: (...args: unknown[]) => onAuthStateChange(...args),
    },
  },
}));

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/auth" element={<div>Auth Page</div>} />
        <Route path="/" element={<div>Public Home</div>} />
        <Route path="/payment" element={<div>Payment Page</div>} />
        <Route path="/admin/login" element={<div>Admin Login</div>} />
        <Route element={<RequireAuth />}>
          <Route path="/dashboard" element={<div>Organizer Dashboard</div>} />
          <Route path="/profile" element={<div>User Profile</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe("RequireAuth", () => {
  beforeEach(() => {
    getSession.mockReset();
    unsubscribe.mockReset();
    onAuthStateChange.mockReset();
    onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe } },
    });
  });

  it("shows a loading state before the session is known", () => {
    getSession.mockReturnValue(new Promise(() => {}));
    renderAt("/dashboard");
    expect(screen.getByLabelText("Checking sign-in")).toBeInTheDocument();
    expect(screen.queryByText("Organizer Dashboard")).not.toBeInTheDocument();
    expect(screen.queryByText("Auth Page")).not.toBeInTheDocument();
  });

  it("redirects unauthenticated visitors from /dashboard to /auth", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    renderAt("/dashboard");
    expect(await screen.findByText("Auth Page")).toBeInTheDocument();
    expect(screen.queryByText("Organizer Dashboard")).not.toBeInTheDocument();
  });

  it("renders organizer routes when a session exists", async () => {
    getSession.mockResolvedValue({
      data: { session: { access_token: "test" } as Session },
    });
    renderAt("/dashboard");
    expect(await screen.findByText("Organizer Dashboard")).toBeInTheDocument();
    expect(screen.queryByText("Auth Page")).not.toBeInTheDocument();
  });

  it("redirects to /auth after the session is cleared (logout)", async () => {
    let authListener: ((event: string, session: Session | null) => void) | undefined;
    onAuthStateChange.mockImplementation((cb) => {
      authListener = cb;
      return { data: { subscription: { unsubscribe } } };
    });
    getSession.mockResolvedValue({
      data: { session: { access_token: "test" } as Session },
    });
    renderAt("/dashboard");
    expect(await screen.findByText("Organizer Dashboard")).toBeInTheDocument();

    await act(async () => {
      authListener?.("SIGNED_OUT", null);
    });

    await waitFor(() => {
      expect(screen.getByText("Auth Page")).toBeInTheDocument();
    });
    expect(screen.queryByText("Organizer Dashboard")).not.toBeInTheDocument();
  });

  it("unsubscribes from auth changes on unmount", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    const { unmount } = renderAt("/dashboard");
    await screen.findByText("Auth Page");
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("leaves the public home route accessible without a session check", () => {
    getSession.mockReturnValue(new Promise(() => {}));
    renderAt("/");
    expect(screen.getByText("Public Home")).toBeInTheDocument();
    expect(getSession).not.toHaveBeenCalled();
  });

  it("leaves /payment accessible without a session check", () => {
    getSession.mockReturnValue(new Promise(() => {}));
    renderAt("/payment");
    expect(screen.getByText("Payment Page")).toBeInTheDocument();
    expect(getSession).not.toHaveBeenCalled();
  });

  it("leaves /admin/login accessible without a session check", () => {
    getSession.mockReturnValue(new Promise(() => {}));
    renderAt("/admin/login");
    expect(screen.getByText("Admin Login")).toBeInTheDocument();
    expect(getSession).not.toHaveBeenCalled();
  });
});

