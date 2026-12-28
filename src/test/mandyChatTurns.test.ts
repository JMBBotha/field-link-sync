import { describe, expect, it } from "vitest";
import { attachAssistantCards, attachWorkingFiller, commitUserTurn, dropWorkingFillers, fullerUtterance, relatedUtterance } from "@/lib/mandy/chatTurns";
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

  it("drops Still on it once the real answer or timeout arrives", () => {
    let turns = commitUserTurn([], "Can you open the invoice for house 18 please, if we have one?");
    turns = attachWorkingFiller(turns, "Looking that up…");
    turns = attachWorkingFiller(turns, "Still on it…");
    expect(turns.map((t) => t.text)).toEqual([
      "Can you open the invoice for house 18 please, if we have one?",
      "Still on it…",
    ]);
    turns = commitUserTurn(turns, "You can sleep.");
    expect(turns.some((t) => t.filler)).toBe(true);
    turns = attachAssistantCards(turns, "That took too long, so I stopped waiting. Ask me again if you still want it.", undefined);
    expect(turns.map((t) => t.text)).toEqual([
      "Can you open the invoice for house 18 please, if we have one?",
      "You can sleep.",
      "That took too long, so I stopped waiting. Ask me again if you still want it.",
    ]);
    expect(turns.some((t) => t.filler)).toBe(false);
    expect(dropWorkingFillers(attachWorkingFiller(turns, "Still on it…")).some((t) => t.filler)).toBe(false);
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
