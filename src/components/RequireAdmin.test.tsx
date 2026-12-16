import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Session, User } from "@supabase/supabase-js";
import RequireAdmin from "./RequireAdmin";

const getSession = vi.fn();
const unsubscribe = vi.fn();
const onAuthStateChange = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      onAuthStateChange: (...args: unknown[]) => onAuthStateChange(...args),
      signOut: vi.fn(),
    },
  },
}));

import { AdminAuthProvider } from "@/admin/context/AdminAuthContext";

function renderAdmin(path = "/admin/dashboard") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AdminAuthProvider>
        <Routes>
          <Route path="/auth" element={<div>Auth Page</div>} />
          <Route path="/dashboard" element={<div>Organizer Dashboard</div>} />
          <Route element={<RequireAdmin />}>
            <Route path="/admin/dashboard" element={<div>Admin Dashboard</div>} />
          </Route>
        </Routes>
      </AdminAuthProvider>
    </MemoryRouter>
  );
}

function sessionFor(user: Partial<User>): Session {
  return {
    access_token: "test",
    token_type: "bearer",
    expires_in: 3600,
    refresh_token: "refresh",
    user: {
      id: "u1",
      email: "a@test.com",
      app_metadata: {},
      user_metadata: {},
      aud: "authenticated",
      created_at: "",
      ...user,
    } as User,
  } as Session;
}

describe("RequireAdmin", () => {
  beforeEach(() => {
    getSession.mockReset();
    unsubscribe.mockReset();
    onAuthStateChange.mockReset();
    onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe } },
    });
  });

  it("shows loading while session is unresolved", () => {
    getSession.mockReturnValue(new Promise(() => {}));
    renderAdmin();
    expect(screen.getByLabelText("Checking admin access")).toBeInTheDocument();
  });

  it("redirects unauthenticated users to /auth", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    renderAdmin();
    expect(await screen.findByText("Auth Page")).toBeInTheDocument();
  });

  it("redirects organizers away from admin routes", async () => {
    getSession.mockResolvedValue({
      data: {
        session: sessionFor({
          app_metadata: {},
          user_metadata: { role: "super_admin" },
        }),
      },
    });
    renderAdmin();
    expect(await screen.findByText("Organizer Dashboard")).toBeInTheDocument();
    expect(screen.queryByText("Admin Dashboard")).not.toBeInTheDocument();
  });

  it("allows super_admin from app_metadata", async () => {
    getSession.mockResolvedValue({
      data: {
        session: sessionFor({
          email: "admin@test.com",
          app_metadata: { role: "super_admin" },
        }),
      },
    });
    renderAdmin();
    expect(await screen.findByText("Admin Dashboard")).toBeInTheDocument();
  });

  it("denies demo accounts even with admin role claim", async () => {
    getSession.mockResolvedValue({
      data: {
        session: sessionFor({
          app_metadata: { role: "super_admin", is_demo: true },
        }),
      },
    });
    renderAdmin();
    expect(await screen.findByText("Organizer Dashboard")).toBeInTheDocument();
  });
});
