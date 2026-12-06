import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Johan 6 Dec 2026: the "not sure" photo flag is internal. It is never shown on quotes, invoices, client views, PDFs or emails.
 * Only the admin Unit content screen, the lookup code and the shared types may mention it.
 */
const ALLOWED = [
  "src/pages/admin/AdminUnitContentPage.tsx",
  "src/lib/unitPhotoSource.ts",
  "src/lib/unitPhotoAuto.ts",
  "src/integrations/supabase/types.ts",
];
const FLAG = /photo_confidence|photoConfidence|\bnot_sure\b/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (!["node_modules", "test"].includes(name)) walk(p, out); }
    else if (/\.(tsx?|css)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

describe("the not-sure photo flag stays internal", () => {
  it("is not referenced by any client, quote, invoice, PDF or email code", () => {
    const offenders = [...walk("src"), ...walk("supabase/functions")]
      .filter((f) => !ALLOWED.includes(f) && !f.includes("find-unit-photo") && !f.includes("unitPhoto"))
      .filter((f) => FLAG.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
