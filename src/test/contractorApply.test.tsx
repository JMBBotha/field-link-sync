import { readFileSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  APPLY_COPY,
  contractorApplicationRpcArgs,
  leakedInstallMaths,
  normalizeWebsiteOrFacebookUrl,
  safeHttpUrl,
  toggleWorkFocus,
  validateContractorApplication,
  type ContractorApplicationInput,
} from "@/lib/contractorApplication";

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
const VETTING_SQL = readFileSync("supabase/migrations/20261226210000_contractor_application_vetting_fields.sql", "utf8");
const VETTING_ROLLBACK = readFileSync("supabase/rollback/20261226210000_contractor_application_vetting_fields_rollback.sql", "utf8");

const VALID_INPUT: ContractorApplicationInput = {
  fullName: "Naledi Mokoena",
  companyName: "Highveld Air",
  mobile: "0820000001",
  email: "naledi@example.test",
  serviceAreas: "Gauteng",
  monthlyVolume: "11-30",
  bottleneck: "Slow quoting",
  teamCount: "2–3 teams",
  ownerInvolvement: "On the tools & quoting",
  yearsInBusiness: "5+ yrs",
  workFocus: ["Residential splits", "Service & repairs"],
  currentQuotingSetup: "Spreadsheets / PDF",
  saraccaStatus: "Yes",
  websiteOrFacebookUrl: "highveldair.example.test",
};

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
  fireEvent.click(screen.getByRole("radio", { name: "2–3 teams" }));
  fireEvent.click(screen.getByRole("radio", { name: "On the tools & quoting" }));
  fireEvent.click(screen.getByRole("radio", { name: "5+ yrs" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Residential splits" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Service & repairs" }));
  fireEvent.click(screen.getByRole("radio", { name: "Spreadsheets / PDF" }));
  fireEvent.click(screen.getByRole("radio", { name: "Yes" }));
  fireEvent.change(screen.getByLabelText("Website or Facebook page URL (optional)"), {
    target: { value: "highveldair.example.test" },
  });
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

  it("renders all 6 operational tap-pill groups and the optional website field", () => {
    renderApply();
    expect(screen.getByText("Question 4: Number of installation / service teams")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "1 team" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "2–3 teams" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "4–6 teams" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "7+ teams" })).toBeInTheDocument();

    expect(screen.getByText("Question 5: Is the owner hands-on?")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "On the tools & quoting" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Quotes & manages, techs install" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Office / director only" })).toBeInTheDocument();

    expect(screen.getByText("Question 6: Years in HVAC business")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Under 1 yr" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "1–3 yrs" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "3–5 yrs" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "5+ yrs" })).toBeInTheDocument();

    expect(screen.getByText("Question 7: Main work focus")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Residential splits" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Commercial & ducted" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Service & repairs" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Heat pumps" })).toBeInTheDocument();

    expect(screen.getByText("Question 8: Current quoting setup")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Spreadsheets / PDF" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Manual / phone" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Accounting app (Xero / Sage)" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Another field app" })).toBeInTheDocument();

    expect(screen.getByText("Question 9: SARACCA registered?")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Yes" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "In progress" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "No" })).toBeInTheDocument();

    expect(screen.getByLabelText("Website or Facebook page URL (optional)")).toBeInTheDocument();
  });

  it("lets work focus pills multi-select and toggle off", () => {
    renderApply();
    const splits = screen.getByRole("checkbox", { name: "Residential splits" });
    const heat = screen.getByRole("checkbox", { name: "Heat pumps" });
    fireEvent.click(splits);
    fireEvent.click(heat);
    expect(splits).toHaveAttribute("aria-checked", "true");
    expect(heat).toHaveAttribute("aria-checked", "true");
    fireEvent.click(splits);
    expect(splits).toHaveAttribute("aria-checked", "false");
    expect(heat).toHaveAttribute("aria-checked", "true");
    expect(toggleWorkFocus(["Residential splits"], "Heat pumps")).toEqual(["Residential splits", "Heat pumps"]);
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
    expect(validateContractorApplication(VALID_INPUT)).toBeNull();
    expect(validateContractorApplication({ ...VALID_INPUT, teamCount: "" })).toMatch(/installation or service teams/);
    expect(validateContractorApplication({ ...VALID_INPUT, workFocus: [] })).toMatch(/main work focus/);
    expect(validateContractorApplication({ ...VALID_INPUT, websiteOrFacebookUrl: "" })).toBeNull();
  });

  it("normalizes optional website URLs and rejects unsafe schemes", () => {
    expect(normalizeWebsiteOrFacebookUrl("")).toEqual({ ok: true, url: null });
    expect(normalizeWebsiteOrFacebookUrl("highveldair.example.test")).toEqual({
      ok: true,
      url: "https://highveldair.example.test/",
    });
    expect(normalizeWebsiteOrFacebookUrl("https://facebook.com/highveldair")).toEqual({
      ok: true,
      url: "https://facebook.com/highveldair",
    });
    expect(normalizeWebsiteOrFacebookUrl("http://example.test/page").ok).toBe(true);
    expect(normalizeWebsiteOrFacebookUrl("javascript:alert(1)").ok).toBe(false);
    expect(normalizeWebsiteOrFacebookUrl("data:text/html,hi").ok).toBe(false);
    expect(normalizeWebsiteOrFacebookUrl("vbscript:msgbox(1)").ok).toBe(false);
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("https://facebook.com/highveldair")).toBe("https://facebook.com/highveldair");
    expect(validateContractorApplication({ ...VALID_INPUT, websiteOrFacebookUrl: "javascript:alert(1)" })).toMatch(/website or Facebook/);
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
      p_team_count: "2–3 teams",
      p_owner_involvement: "On the tools & quoting",
      p_years_in_business: "5+ yrs",
      p_work_focus: ["Residential splits", "Service & repairs"],
      p_current_quoting_setup: "Spreadsheets / PDF",
      p_saracca_status: "Yes",
      p_website_or_facebook_url: "https://highveldair.example.test/",
    }));
    expect(contractorApplicationRpcArgs(VALID_INPUT).p_work_focus).toEqual(["Residential splits", "Service & repairs"]);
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

  it("adds nullable vetting columns and keeps the submit RPC backwards compatible", () => {
    expect(VETTING_SQL).toMatch(/ADD COLUMN IF NOT EXISTS team_count text/);
    expect(VETTING_SQL).toMatch(/ADD COLUMN IF NOT EXISTS owner_involvement text/);
    expect(VETTING_SQL).toMatch(/ADD COLUMN IF NOT EXISTS years_in_business text/);
    expect(VETTING_SQL).toMatch(/ADD COLUMN IF NOT EXISTS work_focus text\[\]/);
    expect(VETTING_SQL).toMatch(/ADD COLUMN IF NOT EXISTS current_quoting_setup text/);
    expect(VETTING_SQL).toMatch(/ADD COLUMN IF NOT EXISTS saracca_status text/);
    expect(VETTING_SQL).toMatch(/ADD COLUMN IF NOT EXISTS website_or_facebook_url text/);
    expect(VETTING_SQL).toMatch(/p_team_count text DEFAULT NULL/);
    expect(VETTING_SQL).toMatch(/p_work_focus text\[\] DEFAULT NULL/);
    expect(VETTING_SQL).toMatch(/p_website_or_facebook_url text DEFAULT NULL/);
    expect(VETTING_SQL).toMatch(/status', 'pending'/);
    expect(VETTING_SQL).toMatch(/Please wait before sending another application/);
    expect(VETTING_SQL).toMatch(/javascript\|data\|vbscript/);
    expect(VETTING_SQL).toMatch(/team_count,/);
    expect(VETTING_SQL).toMatch(/website_or_facebook_url/);
    expect(VETTING_SQL).toMatch(/is_platform_owner\(\)/);
    expect(VETTING_SQL).toMatch(/REVOKE ALL ON TABLE public\.contractor_applications FROM PUBLIC, anon/);
    expect(VETTING_SQL).not.toMatch(/GRANT SELECT ON TABLE public\.contractor_applications TO anon/);
    expect(VETTING_SQL).not.toMatch(/GRANT INSERT ON TABLE public\.contractor_applications TO anon/);
    expect(VETTING_ROLLBACK).toMatch(/DROP COLUMN IF EXISTS team_count/);
    expect(VETTING_ROLLBACK).toMatch(/submit_contractor_application\(\s*p_full_name text/);
    expect(VETTING_ROLLBACK).toMatch(/DROP FUNCTION IF EXISTS public\.submit_contractor_application\(text, text, text, text, text, text, text, text, text, text, text\[\], text, text, text\)/);
  });
});
