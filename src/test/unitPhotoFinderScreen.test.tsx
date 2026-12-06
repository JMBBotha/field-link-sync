import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { mediaRows, invoke, updates } = vi.hoisted(() => ({
  mediaRows: [] as Record<string, unknown>[],
  invoke: vi.fn(),
  updates: [] as Record<string, unknown>[],
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({ order: async () => ({ data: mediaRows, error: null }) }),
      update: (patch: Record<string, unknown>) => ({ eq: async () => { updates.push(patch); return { error: null }; } }),
    }),
    storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    functions: { invoke },
  },
}));
vi.mock("@/components/quoting/QuoteUnitCards", () => ({
  QuoteUnitCardsView: () => <div>preview</div>,
  ensureUnitContent: vi.fn(),
}));

import AdminUnitContentPage from "@/pages/admin/AdminUnitContentPage";

const row = (model_code: string, extra: Record<string, unknown> = {}) => ({
  model_key: model_code, model_code, display_name: `Unit ${model_code}`, status: "draft", image_url: null, image_status: "none", ...extra,
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><AdminUnitContentPage /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Unit content: Find photos", () => {
  beforeAll(() => { Element.prototype.scrollIntoView = () => {}; });
  beforeEach(() => { mediaRows.splice(0); updates.length = 0; invoke.mockReset(); });

  it("Find photos only asks about units that need a photo, 2 at a time, and never sends prices or client data", async () => {
    mediaRows.push(row("NEED-1"), row("NEED-2"), row("NEED-3"), row("HAS", { image_url: "https://x/y.png", image_status: "ready" }), row("OK", { status: "approved" }));
    invoke.mockResolvedValue({ data: { results: [{ model_key: "NEED-1", status: "found" }, { model_key: "NEED-2", status: "not_found" }] }, error: null });
    renderPage();
    await screen.findByRole("button", { name: "Needs a photo (3)" });
    fireEvent.click(screen.getByTestId("find-photos"));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    expect(invoke.mock.calls[0][0]).toBe("find-unit-photo");
    expect(invoke.mock.calls[0][1]).toEqual({ body: { model_keys: ["NEED-1", "NEED-2"], action: "find" } });
    expect(invoke.mock.calls[1][1]).toEqual({ body: { model_keys: ["NEED-3"], action: "find" } });
  });

  it("shows the source of a found photo and its kind", async () => {
    mediaRows.push(row("AR40", { image_url: "https://x.supabase.co/storage/v1/object/public/product-media/photos/ar40.jpg", image_status: "ready", image_source_url: "https://www.samsung.com/za/ar40/" }));
    renderPage();
    fireEvent.click(await screen.findByText("Unit AR40"));
    expect(await screen.findByText("Photo source: Manufacturer · samsung.com")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open the source page/i })).toHaveAttribute("href", "https://www.samsung.com/za/ar40/");
  });

  it("approving a linked photo saves it to our storage first, and never approves when that fails", async () => {
    mediaRows.push(row("LINKED", { image_url: "https://images.samsung.com/is/image/x.png", image_status: "needs_cutout", image_source_url: "https://www.samsung.com/za/l/" }));
    renderPage();
    fireEvent.click(await screen.findByText("Unit LINKED"));
    invoke.mockResolvedValueOnce({ data: { results: [{ model_key: "LINKED", status: "error" }] }, error: null });
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(invoke.mock.calls[0][1]).toEqual({ body: { model_keys: ["LINKED"], action: "rehost" } });
    expect(updates).toHaveLength(0);

    invoke.mockResolvedValueOnce({ data: { results: [{ model_key: "LINKED", status: "rehosted", image_url: "https://x.supabase.co/storage/v1/object/public/product-media/photos/linked.png" }] }, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]).toMatchObject({ status: "approved", image_url: "https://x.supabase.co/storage/v1/object/public/product-media/photos/linked.png", image_status: "ready" });
  });
});
