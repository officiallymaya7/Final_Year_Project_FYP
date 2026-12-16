import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Auth, { isLoginFromSearch } from "./Auth";

const getSession = vi.fn();
const signInWithPassword = vi.fn();
const signUp = vi.fn();
const verifyOtp = vi.fn();
const resend = vi.fn();
const signOut = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      signInWithPassword: (...args: unknown[]) => signInWithPassword(...args),
      signUp: (...args: unknown[]) => signUp(...args),
      verifyOtp: (...args: unknown[]) => verifyOtp(...args),
      resend: (...args: unknown[]) => resend(...args),
      signOut: (...args: unknown[]) => signOut(...args),
    },
  },
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

function renderAuth(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/auth" element={<Auth />} />
        <Route path="/dashboard" element={<div>Organizer Dashboard</div>} />
        <Route path="/admin/dashboard" element={<div>Admin Dashboard</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("isLoginFromSearch", () => {
  it("defaults to login when mode is missing", () => {
    expect(isLoginFromSearch(new URLSearchParams(""))).toBe(true);
  });

  it("uses login for mode=login and unknown values", () => {
    expect(isLoginFromSearch(new URLSearchParams("mode=login"))).toBe(true);
    expect(isLoginFromSearch(new URLSearchParams("mode=other"))).toBe(true);
  });

  it("uses signup only for mode=signup", () => {
    expect(isLoginFromSearch(new URLSearchParams("mode=signup"))).toBe(false);
  });
});

describe("Auth URL mode", () => {
  beforeEach(() => {
    getSession.mockReset();
    signInWithPassword.mockReset();
    signUp.mockReset();
    verifyOtp.mockReset();
    resend.mockReset();
    signOut.mockReset();
    // Unauthenticated visitors stay on the unified login/signup page.
    getSession.mockResolvedValue({ data: { session: null } });
  });

  it("shows Login mode on /auth (protected-route default)", async () => {
    renderAuth("/auth");
    expect(await screen.findByRole("heading", { name: "Welcome Back" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Login" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Full Name")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(getSession).toHaveBeenCalled();
    });
  });

  it("shows Signup mode on /auth?mode=signup", async () => {
    renderAuth("/auth?mode=signup");
    expect(await screen.findByRole("heading", { name: "Create Account" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Account" })).toBeInTheDocument();
    expect(screen.getByLabelText("Full Name")).toBeInTheDocument();
  });

  it("toggles from Login to Signup and back without leaving /auth", async () => {
    renderAuth("/auth");
    expect(await screen.findByRole("heading", { name: "Welcome Back" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
    expect(await screen.findByRole("heading", { name: "Create Account" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Login" }));
    expect(await screen.findByRole("heading", { name: "Welcome Back" })).toBeInTheDocument();
  });
});
