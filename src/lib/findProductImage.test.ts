import { beforeEach, describe, expect, it, vi } from "vitest";

// A stand-in for supabase.functions that, like the real FunctionsClient, reads `this.region`.
// Calling invoke detached from the client (const call = supabase.functions.invoke) throws
// "Cannot read properties of undefined (reading 'region')".
const mocks = vi.hoisted(() => {
  const functions = {
    region: "any",
    invoke: vi.fn(async function (this: { region: string }, _name: string, _opts: unknown) {
      void this.region;
      return { data: { results: [{ product_id: "p1", status: "found", image_url: "u" }] }, error: null } as { data: unknown; error: unknown };
    }),
  };
  const auth = { refreshSession: vi.fn(async () => ({ data: { session: { access_token: "t" } }, error: null })) };
  return { functions, auth };
});

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: mocks.functions, auth: mocks.auth, storage: {}, from: vi.fn() } }));

import { requestProductImage } from "@/lib/findProductImage";

describe("find-product-image call", () => {
  beforeEach(() => {
    mocks.functions.invoke.mockClear();
    mocks.auth.refreshSession.mockClear();
  });

  it("calls invoke on the functions client (never detached)", async () => {
    const row = await requestProductImage("p1", { retry: true });
    expect(row.status).toBe("found");
    expect(mocks.functions.invoke).toHaveBeenCalledTimes(1);
  });

  it("refreshes the session once and retries after a 401", async () => {
    mocks.functions.invoke.mockImplementationOnce(async function () {
      return { data: null, error: Object.assign(new Error("Edge Function returned a non-2xx status code"), { context: { status: 401 } }) };
    });
    const row = await requestProductImage("p2");
    expect(mocks.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(mocks.functions.invoke).toHaveBeenCalledTimes(2);
    expect(row.status).toBe("found");
  });

  it("says the session expired when the refresh fails, and never throws", async () => {
    mocks.functions.invoke.mockImplementationOnce(async function () {
      return { data: null, error: Object.assign(new Error("x"), { context: { status: 401 } }) };
    });
    mocks.auth.refreshSession.mockResolvedValueOnce({ data: { session: null }, error: new Error("expired") } as never);
    const row = await requestProductImage("p3");
    expect(row.status).toBe("error");
    expect(row.error).toMatch(/sign in again/i);
  });

  it("turns a thrown error into an error result instead of crashing the dialog", async () => {
    mocks.functions.invoke.mockImplementationOnce(async function () {
      throw new TypeError("network down");
    });
    const row = await requestProductImage("p4");
    expect(row.status).toBe("error");
    expect(row.error).toBe("network down");
  });
});
