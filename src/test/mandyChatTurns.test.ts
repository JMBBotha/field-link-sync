import { describe, expect, it } from "vitest";
import { commitUserTurn, fullerUtterance, relatedUtterance } from "@/lib/mandy/chatTurns";
import { mandyStopActive } from "@/lib/mandy/overlayStatus";
import { isQuoteOrInvoiceRoute, recordIdFromRoute } from "@/lib/mandy/chatDocument";

describe("Mandy chat utterance commit", () => {
  it("treats growing partials as one utterance", () => {
    expect(relatedUtterance("Can you", "Can you open the last quote for me?")).toBe(true);
    expect(fullerUtterance("Can you", "Can you open the last quote for me please?")).toBe("Can you open the last quote for me please?");
  });

  it("replaces the in-progress user bubble instead of stacking partials", () => {
    let turns = commitUserTurn([], "Can you");
    turns = commitUserTurn(turns, "Can you open the last quote for me?");
    turns = commitUserTurn(turns, "Can you open the last quote for me please?");
    expect(turns).toEqual([{ role: "user", text: "Can you open the last quote for me please?" }]);
  });

  it("starts a new bubble after Mandy has answered", () => {
    const turns = commitUserTurn(
      [{ role: "user", text: "Can you open the last quote for me please?" }, { role: "assistant", text: "Here is Q-2026-0079." }],
      "Can you open it?",
    );
    expect(turns.map((t) => t.text)).toEqual([
      "Can you open the last quote for me please?",
      "Here is Q-2026-0079.",
      "Can you open it?",
    ]);
  });
});

describe("Mandy Stop and in-chat document routes", () => {
  it("only treats Stop as active while Mandy is listening, thinking, or speaking", () => {
    expect(mandyStopActive("listening", { live: true })).toBe(true);
    expect(mandyStopActive("thinking")).toBe(true);
    expect(mandyStopActive("speaking")).toBe(true);
    expect(mandyStopActive("idle")).toBe(false);
    expect(mandyStopActive("listening", { live: false })).toBe(false);
  });

  it("recognises quote and invoice record routes", () => {
    expect(isQuoteOrInvoiceRoute("/admin/estimates/abc")).toBe(true);
    expect(isQuoteOrInvoiceRoute("/admin/invoices/xyz")).toBe(true);
    expect(isQuoteOrInvoiceRoute("/admin/customers/xyz")).toBe(false);
    expect(recordIdFromRoute("/admin/estimates/q-1")).toEqual({ kind: "quote", id: "q-1" });
  });
});
