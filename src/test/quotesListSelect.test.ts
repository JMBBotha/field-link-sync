import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import {
  QUOTES_LIST_SELECT,
  VISUAL_PROPOSALS_LIST_SELECT,
} from "@/components/quoting/QuotesList";

const HEAVY = ["terms_text", "accepted_signature", "visual_sections"] as const;

const QUOTE_FIELDS = [
  "id", "company_id", "customer_id", "customer_name", "quote_number", "status", "total",
  "created_at", "updated_at", "archived_at", "public_token", "notes", "reference_text",
  "client_summary", "valid_until", "sent_at", "viewed_at", "accepted_at", "accepted_by",
  "declined_at", "sales_engineer_id", "created_by", "owner_id", "option_group_id",
  "sent_method", "sent_channel", "variation_job_id",
] as const;

const QUOTE_CUSTOMER_FIELDS = [
  "name", "phone", "email", "company_name", "first_name", "last_name",
  "address", "primary_address_line1", "city", "search_aliases",
] as const;

const PROPOSAL_FIELDS = [
  "id", "client_id", "title", "status", "total", "created_at", "updated_at",
  "created_by", "public_token", "proposal_number", "reference",
  "sent_at", "viewed_at", "accepted_at",
] as const;

const cols = (select: string) =>
  select.split(",").map((s) => s.trim()).filter(Boolean);

describe("Quotes list query columns", () => {
  it("uses an explicit quotes column list and never fetches heavy blobs", () => {
    expect(QUOTES_LIST_SELECT).not.toMatch(/(^|,\s*)\*/);
    expect(QUOTES_LIST_SELECT).not.toContain('select("*")');
    for (const heavy of HEAVY) expect(QUOTES_LIST_SELECT).not.toContain(heavy);
    for (const field of QUOTE_FIELDS) expect(cols(QUOTES_LIST_SELECT.split(", customers(")[0])).toContain(field);
    const customers = QUOTES_LIST_SELECT.match(/customers\(([^)]+)\)/)?.[1] ?? "";
    for (const field of QUOTE_CUSTOMER_FIELDS) expect(cols(customers)).toContain(field);
  });

  it("uses an explicit visual_proposals column list and keeps client_id for opening a row", () => {
    expect(VISUAL_PROPOSALS_LIST_SELECT).not.toMatch(/(^|,\s*)\*/);
    expect(VISUAL_PROPOSALS_LIST_SELECT).toContain("client_id");
    expect(VISUAL_PROPOSALS_LIST_SELECT).not.toContain("sections");
    expect(VISUAL_PROPOSALS_LIST_SELECT).not.toContain("style");
    for (const heavy of HEAVY) expect(VISUAL_PROPOSALS_LIST_SELECT).not.toContain(heavy);
    const proposalCols = cols(VISUAL_PROPOSALS_LIST_SELECT.split(", customers:")[0]);
    for (const field of PROPOSAL_FIELDS) expect(proposalCols).toContain(field);
  });

  it("QuotesList.tsx selects those explicit lists and does not use select(\"*\")", () => {
    const src = readFileSync("src/components/quoting/QuotesList.tsx", "utf8");
    expect(src).toContain(".select(QUOTES_LIST_SELECT)");
    expect(src).toContain(".select(VISUAL_PROPOSALS_LIST_SELECT)");
    expect(src).not.toMatch(/\.select\(\s*["'`]\*/);
    expect(src).not.toContain('select("*")');
    for (const heavy of HEAVY) {
      expect(src).not.toMatch(new RegExp(`from\\("quotes"\\)[\\s\\S]{0,400}${heavy}`));
    }
  });
});
