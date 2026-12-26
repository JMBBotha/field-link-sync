import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "fs";

const authState = vi.hoisted(() => ({
  session: null as { user: { id: string } } | null,
}));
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
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      resetPasswordForEmail: vi.fn(),
    },
  },
}));
vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({ resolvedTheme: "light", toggleTheme: vi.fn() }),
}));
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigate };
});

import Auth, { SIGN_IN_REDIRECT_TIMEOUT_MS } from "@/pages/Auth";

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={["/login"]}>
      <Auth />
    </MemoryRouter>,
  );
}

describe("sign-in redirect never sticks", () => {
  beforeEach(() => {
    authState.session = null;
    navigate.mockReset();
    resolvePostLoginPath.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("frees the Sign in button when the session drops during redirect", async () => {
    resolvePostLoginPath.mockReturnValue(new Promise(() => {}));
    authState.session = { user: { id: "u1" } };
    const view = renderLogin();
    expect(await screen.findByRole("button", { name: /signing you in/i })).toBeDisabled();

    authState.session = null;
    view.rerender(
      <MemoryRouter initialEntries={["/login"]}>
        <Auth />
      </MemoryRouter>,
    );

    const button = await screen.findByRole("button", { name: /^sign in$/i });
    expect(button).not.toBeDisabled();
  });

  it("unlocks the form if post-login redirect never finishes", async () => {
    vi.useFakeTimers();
    resolvePostLoginPath.mockReturnValue(new Promise(() => {}));
    authState.session = { user: { id: "u1" } };
    renderLogin();
    expect(screen.getByRole("button", { name: /signing you in/i })).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SIGN_IN_REDIRECT_TIMEOUT_MS);
    });

    expect(screen.getByRole("button", { name: /^sign in$/i })).not.toBeDisabled();
  });
});

describe("sign-in hang guards in source", () => {
  it("defers getSession out of the auth callback", () => {
    const src = readFileSync("src/contexts/AuthContext.tsx", "utf8");
    expect(src).toContain("window.setTimeout");
    expect(src).toContain("restoreStartupSession(() => supabase.auth.getSession())");
  });

  it("does not keep role loading true after a failed lookup", () => {
    const src = readFileSync("src/hooks/useRole.ts", "utf8");
    expect(src).toContain("withTimeout");
    expect(src).not.toContain("isError && roles.length === 0)");
    expect(src).toContain("error: !!userId && isError && roles.length === 0");
  });
});
