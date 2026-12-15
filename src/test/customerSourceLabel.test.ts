import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { customerSourceLabel, IND_CC_COPY_LABEL } from "@/lib/leadSources";

describe("customerSourceLabel (15 Dec 2026)", () => {
  it("labels Ind CC client cards copied into CT", () => {
    expect(customerSourceLabel({ lead_source: "csv_import", notes: "FreshBooks Ind CC 196685\n\nClient record imported from FreshBooks (Massair Ind CC) 12 Oct 2026" })).toBe(IND_CC_COPY_LABEL);
    expect(customerSourceLabel({ lead_source: "csv_import", notes: "Company registration no: 2017/018621\n\nFreshBooks Ind CC 196685" })).toBe("Copied from Ind CC client list");
    expect(customerSourceLabel({ lead_source: "csv_import", notes: "Client record imported from FreshBooks (Massair Ind CC) 12 Oct 2026" })).toBe(IND_CC_COPY_LABEL);
  });
  it("keeps Csv Import for CT's own FreshBooks import and other sources", () => {
    expect(customerSourceLabel({ lead_source: "csv_import", notes: "FreshBooks (Massair CT) 12 Oct 2026. FreshBooks record: {}" })).toBe("Csv Import");
    expect(customerSourceLabel({ lead_source: "csv_import", notes: null })).toBe("Csv Import");
    expect(customerSourceLabel({ lead_source: "manual", notes: "FreshBooks Ind CC 201077" })).toBe("Manual");
    expect(customerSourceLabel(null)).toBe("Manual");
  });
});

describe("company-scope SQL (15 Dec 2026)", () => {
  const sql = readFileSync("supabase/manual/20261215_company_scope_applied.sql", "utf8");
  it("limits the three paths to the caller's own company", () => {
    expect(sql).toContain("v_co := public.get_user_company_id(v_uid)");
    expect(sql).toContain("COALESCE(qt.company_id, v_master) = v_co");
    expect(sql).not.toMatch(/OR public\.is_ops_user\(auth\.uid\(\)\)\s*\n\s*OR q\.sales_engineer_id/);
    expect(sql).toContain("USING (company_id = (SELECT public.get_user_company_id(auth.uid())))");
  });
});
