import { describe, expect, it } from "vitest";
import { countQuoteTabs, filterQuoteTab, isMyQuote, quoteNextStep, quoteTabOf } from "@/lib/quoteTabs";

const now = new Date("2026-12-16T10:00:00+02:00");
const d = (status: string, raw: Record<string, unknown> = {}) => ({ status, raw: { valid_until: "2027-01-15", ...raw } });

describe("quote tabs", () => {
  it("sorts each quote into one tab", () => {
    expect(quoteTabOf(d("draft"), now)).toBe("draft");
    expect(quoteTabOf(d("sent"), now)).toBe("sent");
    expect(quoteTabOf(d("viewed"), now)).toBe("viewed");
    expect(quoteTabOf(d("accepted"), now)).toBe("accepted");
    expect(quoteTabOf(d("declined"), now)).toBe("lost");
    expect(quoteTabOf(d("expired"), now)).toBe("expired");
    expect(quoteTabOf(d("sent", { valid_until: "2026-12-01" }), now)).toBe("expired");
    expect(quoteTabOf(d("accepted", { valid_until: "2026-12-01" }), now)).toBe("accepted");
    expect(quoteTabOf(d("superseded"), now)).toBeNull();
  });

  it("counts and filters", () => {
    const docs = [d("draft"), d("sent"), d("sent", { valid_until: "2026-11-01" }), d("declined"), d("viewed")];
    expect(countQuoteTabs(docs, now)).toEqual({ all: 5, draft: 1, sent: 1, viewed: 1, accepted: 0, expired: 1, lost: 1 });
    expect(filterQuoteTab(docs, "expired", now)).toHaveLength(1);
    expect(filterQuoteTab(docs, "all", now)).toHaveLength(5);
  });

  it("knows my quotes", () => {
    expect(isMyQuote(d("sent", { sales_engineer_id: "u1" }), "u1")).toBe(true);
    expect(isMyQuote(d("sent", { sales_engineer_id: "u2", created_by: "u1" }), "u1")).toBe(false);
    expect(isMyQuote(d("draft", { created_by: "u1" }), "u1")).toBe(true);
    expect(isMyQuote(d("draft"), null)).toBe(false);
  });

  it("names the next step", () => {
    expect(quoteNextStep(d("sent", { sent_at: "2026-12-14T09:00:00+02:00" }), now)).toEqual({ text: "Follow up Thu 17 Dec", sub: "Sent Mon 14 Dec", overdue: false });
    expect(quoteNextStep(d("sent", { sent_at: "2026-12-10T09:00:00+02:00" }), now).text).toBe("Follow up, 6 days waiting");
    expect(quoteNextStep(d("viewed", { sent_at: "2026-12-14T09:00:00+02:00", viewed_at: "2026-12-15T09:00:00+02:00" }), now).text).toBe("Follow up today");
    expect(quoteNextStep(d("accepted", { accepted_at: "2026-12-15T10:00:00+02:00" }), now)).toEqual({ text: "Book the job", sub: "Accepted Tue 15 Dec", overdue: false });
    expect(quoteNextStep(d("expired"), now).text).toBe("Ask if still interested");
    expect(quoteNextStep(d("draft"), now).text).toBe("Finish and send");
  });
});
