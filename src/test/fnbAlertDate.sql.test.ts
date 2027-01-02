import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

describe("FNB alert parser dates the movement from the email received date", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    `);
    await db.exec(readFileSync("supabase/migrations/20270102094500_fnb_alert_year_from_received.sql", "utf8"));
  });

  it("a 31 Dec alert received 1 Jan 2027 gives 2026-12-31", async () => {
    const got = await db.query<{ parse_fnb_alert_email: { txn_date: string } }>(`
      SELECT public.parse_fnb_alert_email(
        'FNB :-) R1500.00 paid to Current a/c..563591 @ Eft. Ref.YearEnd.  31Dec 09:00',
        '',
        TIMESTAMPTZ '2027-01-01 08:00:00+02'
      )`);
    expect(got.rows[0].parse_fnb_alert_email.txn_date).toBe("2026-12-31");
  });

  it("a normal same-year alert keeps the received year", async () => {
    const got = await db.query<{ parse_fnb_alert_email: { txn_date: string } }>(`
      SELECT public.parse_fnb_alert_email(
        'FNB :-) R1500.00 paid to Current a/c..563591 @ Eft. Ref.HandBooked.  3Dec 09:00',
        '',
        TIMESTAMPTZ '2026-12-03 09:00:00+02'
      )`);
    expect(got.rows[0].parse_fnb_alert_email.txn_date).toBe("2026-12-03");
  });

  it("the leap-day edge stays on a real 29 Feb on or before the received date", async () => {
    const leap = await db.query<{ d: string }>(`
      SELECT public.fnb_alert_txn_date(29, 2, TIMESTAMPTZ '2028-03-01 08:00:00+02')::text AS d`);
    expect(leap.rows[0].d).toBe("2028-02-29");
    const nonLeap = await db.query<{ d: string }>(`
      SELECT public.fnb_alert_txn_date(29, 2, TIMESTAMPTZ '2027-03-01 08:00:00+02')::text AS d`);
    expect(nonLeap.rows[0].d).toBe("2024-02-29");
  });
});
