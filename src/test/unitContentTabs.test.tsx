import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { mediaRows } = vi.hoisted(() => ({ mediaRows: [] as Record<string, unknown>[] }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ order: async () => ({ data: mediaRows, error: null }) }) }),
    storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
    auth: { getUser: async () => ({ data: { user: null } }) },
    functions: { invoke: async () => ({ data: null, error: null }) },
  },
}));
vi.mock("@/components/quoting/QuoteUnitCards", () => ({
  QuoteUnitCardsView: () => <div>preview</div>,
  ensureUnitContent: vi.fn(),
}));

import AdminUnitContentPage from "@/pages/admin/AdminUnitContentPage";

const draft = (model_code: string, display_name: string, image_url: string | null, image_status = "none") => ({
  model_key: model_code,
  model_code,
  display_name,
  status: "draft",
  image_url,
  image_status,
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminUnitContentPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Unit content tabs", () => {
  beforeAll(() => { Element.prototype.scrollIntoView = () => {}; });
  beforeEach(() => { mediaRows.splice(0, mediaRows.length); });

  it("counts and lists only drafts that have a photo under To approve", async () => {
    mediaRows.push(
      draft("WITH", "Has a photo", "https://cdn.example/with.png", "ready"),
      draft("NONE", "Missing a photo", null, "none"),
      draft("CUT", "Needs a cutout", null, "needs_cutout"),
      { ...draft("OK", "Already approved", "https://cdn.example/ok.png", "ready"), status: "approved" },
    );
    renderPage();

    expect(await screen.findByRole("button", { name: "To approve (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Needs a photo (2)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approved (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "All (4)" })).toBeInTheDocument();
    expect(screen.getByText("Has a photo")).toBeInTheDocument();
    expect(screen.queryByText("Missing a photo")).not.toBeInTheDocument();
    expect(screen.queryByText("Needs a cutout")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Needs a photo (2)" }));
    expect(screen.getByText("Missing a photo")).toBeInTheDocument();
    expect(screen.getByText("Needs a cutout")).toBeInTheDocument();
    expect(screen.queryByText("Has a photo")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Missing a photo"));
    expect(screen.getByText("Cut-out PNG")).toBeInTheDocument();
    expect(screen.getByText(/Use Cut-out PNG above to add one/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Needs a cutout"));
    expect(screen.getByText("Cut-out PNG")).toBeInTheDocument();
    expect(screen.getByText(/transparent PNG cut-out/)).toBeInTheDocument();
  });

  it("shows a friendly empty line that matches the open tab", async () => {
    renderPage();
    expect(await screen.findByRole("button", { name: "To approve (0)" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Loading…")).not.toBeInTheDocument());
    expect(screen.getByTestId("unit-content-empty")).toHaveTextContent("Nothing to approve");
    fireEvent.click(screen.getByRole("button", { name: "Needs a photo (0)" }));
    expect(screen.getByTestId("unit-content-empty")).toHaveTextContent("No drafts are waiting for a photo");
    fireEvent.click(screen.getByRole("button", { name: "Approved (0)" }));
    expect(screen.getByTestId("unit-content-empty")).toHaveTextContent("No unit cards have been approved yet");
    fireEvent.click(screen.getByRole("button", { name: "All (0)" }));
    expect(screen.getByTestId("unit-content-empty")).toHaveTextContent("No unit content yet");
  });
});
