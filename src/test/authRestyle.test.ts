import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { passwordStrength } from "@/components/auth/FlAuthFrame";

describe("Sign-in restyle (19 Oct)", () => {
  const frame = readFileSync("src/components/auth/FlAuthFrame.tsx", "utf8");
  const auth = readFileSync("src/pages/Auth.tsx", "utf8");
  it("never shows the old number on logged-out pages", () => {
    for (const src of [frame, auth]) expect(src).not.toMatch(/0800[- ]?232[- ]?665/);
  });
  it("uses the Field Lynk Sync title and the 0800-BE-COOL logo only", () => {
    expect(frame).toContain('"Field Lynk Sync"');
    expect(frame).toContain("fieldlynk-logo-card.png");
    expect(auth).not.toContain("fieldlynk-logo-white.png");
    expect(frame).toContain("samsung-logo.png");
    expect(frame).toContain("auth-samsung-footer");
  });
  it("adds no new auth providers", () => {
    expect(auth).not.toMatch(/signInWithOAuth|signInWithIdToken/);
  });
  it("password strength is display-only (0-3)", () => {
    expect(passwordStrength("")).toBe(0);
    expect(passwordStrength("abc")).toBe(1);
    expect(passwordStrength("abcdefgh")).toBe(1);
    expect(passwordStrength("Cool2026")).toBe(2);
    expect(passwordStrength("Cool2026!")).toBe(3);
    expect(auth).not.toMatch(/disabled=\{[^}]*passwordStrength/);
  });
  it("paints autofilled sign-in fields with the slate and frost well colours", () => {
    const css = readFileSync("src/pages/auth.css", "utf8");
    expect(css).toContain("color-scheme: dark");
    expect(css).toContain("color-scheme: light");
    expect(css).toContain(".fl-auth.dark .f input:-webkit-autofill");
    expect(css).toContain(".fl-auth.light .f input:-webkit-autofill");
    expect(css).toContain("-webkit-text-fill-color: #f1f5fb");
    expect(css).toContain("-webkit-text-fill-color: #0f1b2a");
    expect(css).toContain("box-shadow: 0 0 0 1000px #080d16 inset");
    expect(css).toContain("box-shadow: 0 0 0 1000px #f4f8fb inset");
    expect(css).toContain(".fl-auth .f:hover:not(:focus-within) { border-color: rgba(41, 169, 225, 0.45); }");
    expect(css).toContain(".fl-auth .f input:focus-visible");
    expect(css).not.toMatch(/autofill[\s\S]{0,400}(#fef|#fff7|#facc|#eab3|#f5c400|yellow)/i);
  });
});
