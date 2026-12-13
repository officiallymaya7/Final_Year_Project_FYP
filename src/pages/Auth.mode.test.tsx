import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Auth, { isLoginFromSearch } from "./Auth";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      verifyOtp: vi.fn(),
      resend: vi.fn(),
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
  it("shows Login mode on /auth (protected-route default)", () => {
    renderAuth("/auth");
    expect(screen.getByRole("heading", { name: "Welcome Back" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Login" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Full Name")).not.toBeInTheDocument();
  });

  it("shows Signup mode on /auth?mode=signup", () => {
    renderAuth("/auth?mode=signup");
    expect(screen.getByRole("heading", { name: "Create Account" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Account" })).toBeInTheDocument();
    expect(screen.getByLabelText("Full Name")).toBeInTheDocument();
  });

  it("toggles from Login to Signup and back without leaving /auth", () => {
    renderAuth("/auth");
    fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
    expect(screen.getByRole("heading", { name: "Create Account" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Login" }));
    expect(screen.getByRole("heading", { name: "Welcome Back" })).toBeInTheDocument();
  });
});
