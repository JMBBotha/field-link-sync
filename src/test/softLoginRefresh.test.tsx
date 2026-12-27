import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "fs";

const authState = vi.hoisted(() => ({
  session: null as { user: { id: string } } | null,
}));
const signInWithPassword = vi.hoisted(() => vi.fn());
const resolvePostLoginPath = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    session: authState.session,
    user: authState.session?.user ?? null,
    loading: false,
  }),
}));
vi.mock("@/lib/postLoginRedirect", () => ({
  resolvePostLoginPath: (...args: unknown[]) => resolvePostLoginPath(...args),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      signInWithPassword: (...args: unknown[]) => signInWithPassword(...args),
      signUp: vi.fn(),
      resetPasswordForEmail: vi.fn(),
    },
  },
}));
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigate };
});

import Auth from "@/pages/Auth";
import { signInSuccessBeatMs } from "@/components/auth/FlAuthFrame";

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={["/login"]}>
      <Auth />
    </MemoryRouter>,
  );
}

describe("Soft Login refresh", () => {
  beforeEach(() => {
    authState.session = null;
    navigate.mockReset();
    resolvePostLoginPath.mockReset();
    signInWithPassword.mockReset();
    localStorage.clear();
    document.documentElement.classList.remove("light", "dark");
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("shows Sign in / Sign up tabs for the supported password flows only", () => {
    renderLogin();
    expect(screen.getByRole("tab", { name: "Sign in" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Sign up" })).toHaveAttribute("aria-selected", "false");
    expect(screen.queryByRole("tab", { name: /magic/i })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Sign up" }));
    expect(screen.getByRole("tab", { name: "Sign up" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Full name")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create account" })).toBeInTheDocument();
  });

  it("keeps real field labels, password visibility, the 0800 logo and the Samsung footer", () => {
    renderLogin();
    expect(screen.getByLabelText("Email address")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "0800-BE-COOL! AC Super Service" })).toBeInTheDocument();
    expect(screen.getByTestId("auth-samsung-footer")).toHaveTextContent("Powered by");
    expect(screen.getByRole("img", { name: "Samsung" })).toBeInTheDocument();
    const eye = screen.getByRole("button", { name: "Show password" });
    fireEvent.click(eye);
    expect(screen.getByRole("button", { name: "Hide password" })).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
  });

  it("persists the login theme toggle into localStorage", () => {
    localStorage.setItem("theme", "light");
    renderLogin();
    fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
    expect(localStorage.getItem("theme")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
    expect(localStorage.getItem("theme")).toBe("light");
  });

  it("shows the inline You're in checkmark after a successful password sign-in", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    renderLogin();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "tech@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret1" } });
    fireEvent.submit(screen.getByRole("tabpanel"));
    expect(await screen.findByTestId("signed-in-beat")).toHaveTextContent("You're in");
    expect(screen.getByTestId("signed-in-beat")).toHaveTextContent("Signed in securely");
  });

  it("holds navigation for the success beat, then continues", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    resolvePostLoginPath.mockResolvedValue({ path: "/admin" });
    const view = renderLogin();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "tech@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret1" } });
    fireEvent.submit(screen.getByRole("tabpanel"));
    expect(await screen.findByTestId("signed-in-beat")).toBeInTheDocument();

    authState.session = { user: { id: "u1" } };
    view.rerender(
      <MemoryRouter initialEntries={["/login"]}>
        <Auth />
      </MemoryRouter>,
    );
    expect(resolvePostLoginPath).not.toHaveBeenCalled();
    await waitFor(() => expect(resolvePostLoginPath).toHaveBeenCalledWith("u1"), { timeout: 1500 });
  });

  it("skips the success-beat delay when reduced motion is requested", () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    expect(signInSuccessBeatMs()).toBe(0);
    window.matchMedia = original;
  });
});

describe("Soft Login source tokens", () => {
  it("uses Gloaming + Prism card tokens, named transitions, and reduced-motion rules", () => {
    const css = readFileSync("src/pages/auth.css", "utf8");
    expect(css).toContain("#121a2a");
    expect(css).toContain("#0b111c");
    expect(css).toContain("--gp-card-edge");
    expect(css).toContain("--gp-top-sheen");
    expect(css).toContain("--shadow-modal");
    expect(css).toContain("#080d16");
    expect(css).toContain("#293a50");
    expect(css).toContain("#17212f");
    expect(css).toContain("cubic-bezier(0.23, 1, 0.32, 1)");
    expect(css).toContain("transform: scale(0.97)");
    expect(css).not.toMatch(/transition:\s*all/);
    expect(css).toContain("@media (hover: hover) and (pointer: fine)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain(".fl-auth-samsung");
    expect(css).toContain("width: 157px");
    expect(css).toContain("height: 97px");
    expect(css).toContain("object-fit: contain");
    expect(css).toContain("--auth-cta-brand: #29a9e1");
    expect(css).toContain("--auth-cta-deep: #0284c7");
    expect(css).toContain("color: #ffffff");
    expect(css).not.toContain("#c2410c");
    expect(css).not.toContain("#9a3412");
  });

  it("does not add a public magic-link tab or OAuth providers", () => {
    const auth = readFileSync("src/pages/Auth.tsx", "utf8");
    expect(auth).not.toMatch(/signInWithOtp|signInWithOAuth|Magic link/);
    expect(auth).toContain("signInWithPassword");
    expect(auth).toContain("resetPasswordForEmail");
    expect(auth).toContain("signUp");
  });
});
