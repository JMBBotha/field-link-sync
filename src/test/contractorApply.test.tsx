import { readFileSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { APPLY_COPY, leakedInstallMaths, validateContractorApplication } from "@/lib/contractorApplication";

const rpc = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc },
}));
vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({ resolvedTheme: "dark", toggleTheme: vi.fn() }),
}));

import ContractorApplyPage from "@/pages/public/ContractorApplyPage";

const PAGE_SRC = readFileSync("src/pages/public/ContractorApplyPage.tsx", "utf8");
const APP_SRC = readFileSync("src/App.tsx", "utf8");
const SQL = readFileSync("supabase/migrations/20261226190000_contractor_applications.sql", "utf8");

function renderApply() {
  return render(
    <MemoryRouter initialEntries={["/apply"]}>
      <ContractorApplyPage />
    </MemoryRouter>,
  );
}

function fillValidForm() {
  fireEvent.change(screen.getByLabelText("Full Name"), { target: { value: "Naledi Mokoena" } });
  fireEvent.change(screen.getByLabelText("Company Name"), { target: { value: "Highveld Air" } });
  fireEvent.change(screen.getByLabelText("Mobile Number"), { target: { value: "082 000 0001" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "naledi@example.test" } });
  fireEvent.change(screen.getByLabelText("Question 1: Which province / metro areas in South Africa do you service?"), {
    target: { value: "Gauteng, Johannesburg" },
  });
  fireEvent.click(screen.getByRole("radio", { name: "11–30" }));
  fireEvent.click(screen.getByRole("radio", { name: "Slow quoting" }));
}

describe("/apply contractor application page", () => {
  beforeEach(() => {
    cleanup();
    rpc.mockReset();
    rpc.mockResolvedValue({ data: { ok: true, status: "pending" }, error: null });
  });

  it("renders the specified hero, before-target table, example maths, fit check and form labels", () => {
    renderApply();
    expect(screen.getByTestId("apply-page")).toBeInTheDocument();
    expect(screen.getByText(APPLY_COPY.eyebrow)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: APPLY_COPY.headline })).toBeInTheDocument();
    expect(screen.getByText(APPLY_COPY.subheadline)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Apply for Contractor Access$/ })).toBeInTheDocument();
    expect(screen.getByText(APPLY_COPY.trustLine)).toBeInTheDocument();
    expect(screen.getByText("Typical HVAC Contractor (Before)")).toBeInTheDocument();
    expect(screen.getByText("On Field Lynk Sync (Target)")).toBeInTheDocument();
    expect(screen.getByLabelText(APPLY_COPY.calcLabel)).toBeInTheDocument();
    expect(screen.getAllByText(/Example maths/i).length).toBeGreaterThan(0);
    expect(screen.getByText(APPLY_COPY.calcNote)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: APPLY_COPY.calcCta })).toBeInTheDocument();
    expect(screen.getByText(/Who is this built for\?/)).toBeInTheDocument();
    expect(screen.getByText(/Do I get instant access\?/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: APPLY_COPY.formHeading })).toBeInTheDocument();
    expect(screen.getByLabelText("Full Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Company Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Mobile Number")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Question 1: Which province / metro areas in South Africa do you service?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: APPLY_COPY.submit })).toBeInTheDocument();
    expect(screen.getByTestId("site-footer")).toHaveTextContent("Powered by");
    expect(APP_SRC).toMatch(/path="\/apply"/);
  });

  it("defaults the leak calculator to 20 quotes and updates from the slider or number input", () => {
    renderApply();
    expect(leakedInstallMaths(20)).toEqual({ quotes: 20, leakedJobs: 3, monthlyRand: 45000, yearlyRand: 540000 });
    const output = screen.getByTestId("apply-calc-output");
    expect(output).toHaveTextContent("~3 leaked installs/month");
    expect(output).toHaveTextContent("R45,000/month");
    expect(output).toHaveTextContent("R540,000/year");
    expect(screen.getByLabelText(APPLY_COPY.calcLabel)).toHaveValue(20);

    fireEvent.change(screen.getByLabelText(APPLY_COPY.calcLabel), { target: { value: "40" } });
    expect(screen.getByTestId("apply-calc-output")).toHaveTextContent("~6 leaked installs/month");
    expect(screen.getByTestId("apply-calc-output")).toHaveTextContent("R90,000/month");
    expect(screen.getByTestId("apply-calc-output")).toHaveTextContent("R1,080,000/year");

    fireEvent.change(document.getElementById("apply-quote-slider") as HTMLInputElement, { target: { value: "10" } });
    expect(screen.getByLabelText(APPLY_COPY.calcLabel)).toHaveValue(10);
    expect(screen.getByTestId("apply-calc-output")).toHaveTextContent("~2 leaked installs/month");
    expect(screen.getByTestId("apply-calc-output")).toHaveTextContent("R30,000/month");
    expect(screen.getByTestId("apply-calc-output")).toHaveTextContent("R360,000/year");
  });

  it("blocks submit until every required field is filled", () => {
    renderApply();
    fireEvent.click(screen.getByRole("button", { name: APPLY_COPY.submit }));
    expect(screen.getByRole("alert")).toHaveTextContent("Please enter your full name.");
    expect(rpc).not.toHaveBeenCalled();
    expect(validateContractorApplication({
      fullName: "Naledi Mokoena",
      companyName: "Highveld Air",
      mobile: "0820000001",
      email: "naledi@example.test",
      serviceAreas: "Gauteng",
      monthlyVolume: "11-30",
      bottleneck: "Slow quoting",
    })).toBeNull();
  });

  it("keeps brand guardrails: national SA, pending vetting, no PayFast, t/a, 0800 number or WhatsApp", () => {
    renderApply();
    const text = screen.getByTestId("apply-page").textContent || "";
    expect(text).toMatch(/South African/);
    expect(text).not.toMatch(/Western Cape only|Cape Town only/i);
    expect(text).toMatch(/pending/i);
    expect(text).not.toMatch(/sign up and you're in/i);
    expect(text).not.toMatch(/PayFast/i);
    expect(text).not.toMatch(/\bt\/a\b/i);
    expect(text).not.toMatch(/0800 232 665/);
    expect(text).not.toMatch(/WhatsApp/i);
    expect(PAGE_SRC).not.toMatch(/PayFast|0800 232 665|WhatsApp/i);
    expect(PAGE_SRC).not.toMatch(/\bt\/a\b/);
  });

  it("shows the pending confirmation after a successful submit and never claims instant access", async () => {
    renderApply();
    fillValidForm();
    fireEvent.click(screen.getByRole("button", { name: APPLY_COPY.submit }));
    await waitFor(() => expect(screen.getByTestId("apply-received")).toBeInTheDocument());
    expect(screen.getByRole("heading", { name: APPLY_COPY.receivedHeadline })).toBeInTheDocument();
    expect(screen.getByText(APPLY_COPY.receivedBody)).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith("submit_contractor_application", expect.objectContaining({
      p_company_name: "Highveld Air",
      p_monthly_volume: "11-30",
      p_bottleneck: "Slow quoting",
    }));
    expect(screen.queryByText(/instant access/i)).not.toBeInTheDocument();
  });
});

describe("contractor_applications migration", () => {
  it("lets the public submit only through a pending RPC and locks reads to the platform owner", () => {
    expect(SQL).toMatch(/CREATE TABLE IF NOT EXISTS public\.contractor_applications/);
    expect(SQL).toMatch(/status text NOT NULL DEFAULT 'pending'/);
    expect(SQL).toMatch(/submit_contractor_application/);
    expect(SQL).toMatch(/GRANT EXECUTE ON FUNCTION public\.submit_contractor_application/);
    expect(SQL).toMatch(/TO anon, authenticated, service_role/);
    expect(SQL).toMatch(/is_platform_owner\(\)/);
    expect(SQL).toMatch(/contractor_applications_owner_select/);
    expect(SQL).toMatch(/No INSERT \/ DELETE policies/);
    expect(SQL).toMatch(/Approving never creates a company/);
    expect(SQL).not.toMatch(/GRANT SELECT ON TABLE public\.contractor_applications TO anon/);
    expect(SQL).not.toMatch(/FOR INSERT TO anon/);
  });
});
