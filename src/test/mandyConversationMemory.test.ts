import { beforeEach, describe, expect, it } from "vitest";
import {
  clearMandyConversation,
  loadMandyConversation,
  mandyConversationKey,
  saveMandyConversation,
  shouldSkipMandyGreeting,
} from "@/lib/mandy/conversationMemory";

describe("Mandy conversation memory", () => {
  beforeEach(() => localStorage.clear());

  it("stores turns per user and company and restores them", () => {
    saveMandyConversation("user-a", "co-1", {
      turns: [{ role: "user", text: "Open the last quote" }, { role: "assistant", text: "Opened Q-1." }],
      greeted: true,
    });
    saveMandyConversation("user-a", "co-2", {
      turns: [{ role: "user", text: "Other company" }],
      greeted: true,
    });
    expect(loadMandyConversation("user-a", "co-1").turns.map((t) => t.text)).toEqual(["Open the last quote", "Opened Q-1."]);
    expect(loadMandyConversation("user-a", "co-2").turns[0].text).toBe("Other company");
    expect(loadMandyConversation("user-b", "co-1").turns).toEqual([]);
    expect(mandyConversationKey("user-a", "co-1")).toBe("mandy.chat.user-a.co-1");
  });

  it("skips the canned greeting after a greet or when a chat is being resumed", () => {
    expect(shouldSkipMandyGreeting({ turns: [], greeted: false })).toBe(false);
    expect(shouldSkipMandyGreeting({ turns: [], greeted: true })).toBe(true);
    expect(shouldSkipMandyGreeting({ turns: [{ role: "user", text: "Hi" }], greeted: false })).toBe(true);
  });

  it("clears only that user and company chat", () => {
    saveMandyConversation("user-a", "co-1", { turns: [{ role: "user", text: "Hello" }], greeted: true });
    clearMandyConversation("user-a", "co-1");
    expect(loadMandyConversation("user-a", "co-1")).toMatchObject({ turns: [], greeted: false });
  });
});
