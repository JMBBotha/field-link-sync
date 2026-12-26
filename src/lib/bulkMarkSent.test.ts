import { describe, expect, it, vi } from "vitest";
import {
  bulkMarkSentDisabledHint,
  bulkMarkSentResultCopy,
  classifySkip,
  listDocToTarget,
  markSentDialogCopy,
  runBulkMarkSent,
  splitMarkSent,
  type MarkSentTarget,
} from "@/lib/bulkMarkSent";

const row = (over: Partial<MarkSentTarget> & { id: string }): MarkSentTarget => ({ kind: "quote", status: "draft", ...over });

describe("bulk mark sent selection", () => {
  it("marks drafts and skips sent, viewed, accepted, and paid", () => {
    const rows = [
      row({ id: "draft" }),
      row({ id: "sent", status: "sent" }),
      row({ id: "viewed", status: "viewed" }),
      row({ id: "accepted", status: "accepted" }),
      row({ id: "paid", status: "paid" }),
      row({ id: "declined", status: "declined" }),
      row({ id: "archived", archived: true }),
      row({ id: "proposal", kind: "proposal" }),
      row({ id: "" }),
    ];
    const split = splitMarkSent(rows);
    expect(split.mark.map((r) => r.id)).toEqual(["draft"]);
    expect(split.already).toBe(4);
    expect(split.other).toBe(4);
    expect(classifySkip(row({ id: "sent", status: "sent" }))).toBe("already");
    expect(classifySkip(listDocToTarget({ id: "e1", kind: "estimate", status: "draft", ref: "Q-1" }))).toBe("mark");
    expect(classifySkip(listDocToTarget({ id: "p1", kind: "proposal", status: "draft", ref: "Visual" }))).toBe("other");
  });

  it("says how many were skipped and that nothing is emailed", () => {
    expect(markSentDialogCopy(2, 1, 0)).toEqual({
      title: "Mark 2 quotes as sent?",
      body: "This doesn't email the client. 1 already sent, accepted, or paid was skipped.",
    });
    expect(markSentDialogCopy(1, 0, 0).body).toBe("This doesn't email the client.");
    expect(markSentDialogCopy(0, 24, 0)).toEqual({
      title: "Nothing to mark as sent",
      body: "None of the selected quotes are drafts. They are already sent, accepted, or paid.",
    });
    expect(bulkMarkSentResultCopy(2, 1, 0, 0)).toMatchObject({
      title: "2 quotes marked as sent",
      ok: true,
    });
    expect(bulkMarkSentResultCopy(0, 3, 0, 0).title).toBe("None marked as sent");
  });

  it("calls mark_document_sent once per draft and not for skipped quotes", async () => {
    const rpc = vi.fn(async (args: { p_id: string }) => (args.p_id === "bad" ? { error: { message: "Not allowed" } } : { error: null }));
    const result = await runBulkMarkSent(
      [
        row({ id: "ok", label: "Q-1" }),
        row({ id: "sent", status: "sent", label: "Q-2" }),
        row({ id: "accepted", status: "accepted" }),
        row({ id: "paid", status: "paid" }),
        row({ id: "bad", label: "Q-9" }),
      ],
      "whatsapp",
      rpc,
    );
    expect(rpc.mock.calls.map((call) => call[0])).toEqual([
      { p_kind: "quote", p_id: "ok", p_channel: "whatsapp", p_note: null },
      { p_kind: "quote", p_id: "bad", p_channel: "whatsapp", p_note: null },
    ]);
    expect(result.marked).toEqual(["ok"]);
    expect(result.failed.map((f) => f.label)).toEqual(["Q-9"]);
    expect(result.already).toBe(3);
    expect(result.skipped).toBe(3);
  });

  it("explains why the bulk Mark sent button is disabled when nothing selected is a draft", () => {
    expect(bulkMarkSentDisabledHint(1, 2, 0)).toBeUndefined();
    expect(bulkMarkSentDisabledHint(0, 3, 0)).toBe("None of the selected quotes are drafts. They are already sent, accepted, or paid.");
    expect(bulkMarkSentDisabledHint(0, 0, 2)).toMatch(/None of the selected quotes are drafts/);
    expect(bulkMarkSentDisabledHint(0, 1, 1)).toMatch(/None of the selected quotes are drafts/);
  });
});
