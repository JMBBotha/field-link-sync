import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MandyDockView } from "@/components/mandy/MandyDockView";
import { liveInputValue } from "@/lib/mandy/overlayStatus";

function renderDock(handlers: Partial<Parameters<typeof MandyDockView>[0]> = {}) {
  return render(
    <MandyDockView
      botName="Mandy"
      mode="default"
      phase="listening"
      level={0.4}
      heard=""
      reply=""
      choices={[]}
      confirm={null}
      typed=""
      muted={false}
      micMuted={false}
      live
      home
      onTyped={() => undefined}
      onClose={() => undefined}
      onToggleMute={() => undefined}
      onMic={() => undefined}
      onSend={() => undefined}
      onChoice={() => undefined}
      onConfirm={() => undefined}
      onCancelConfirm={() => undefined}
      onStop={() => undefined}
      onReconnect={() => undefined}
      {...handlers}
    />,
  );
}

describe("Mandy live captions and mute controls", () => {
  it("puts the live transcript in the input while she is listening", () => {
    expect(liveInputValue("", "open the last quote", true)).toBe("open the last quote");
    expect(liveInputValue("typed", "open the last quote", true)).toBe("typed");
    renderDock({ heard: "open the last quote" });
    expect(screen.getByTestId("mandy-input")).toHaveValue("open the last quote");
    expect(screen.getByTestId("mandy-listen-bar")).toHaveTextContent("Hearing: open the last quote");
    expect(screen.getByTestId("mandy-stop")).toHaveTextContent("Stop");
    expect(screen.getByTestId("mandy-status")).toHaveTextContent("LISTENING");
    expect(screen.getByTestId("mandy-mic")).toHaveAttribute("aria-pressed", "true");
  });

  it("shows THINKING as soon as a turn is processing", () => {
    renderDock({
      phase: "thinking",
      home: false,
      heard: "open the last quote",
      turns: [{ role: "user", text: "open the last quote" }],
    });
    expect(screen.getByTestId("mandy-status")).toHaveTextContent("THINKING");
    expect(screen.getByTestId("mandy-step")).toHaveTextContent("Thinking…");
  });

  it("makes mic and speaker mute unmistakable and tappable", () => {
    const onMic = vi.fn();
    const onToggleMute = vi.fn();
    const { rerender } = renderDock({ onMic, onToggleMute });
    fireEvent.click(screen.getByTestId("mandy-mic"));
    fireEvent.click(screen.getByTestId("mandy-speaker"));
    expect(onMic).toHaveBeenCalledTimes(1);
    expect(onToggleMute).toHaveBeenCalledTimes(1);

    rerender(
      <MandyDockView
        botName="Mandy"
        mode="default"
        phase="idle"
        level={0}
        heard=""
        reply=""
        choices={[]}
        confirm={null}
        typed=""
        muted
        micMuted
        live
        home
        onTyped={() => undefined}
        onClose={() => undefined}
        onToggleMute={onToggleMute}
        onMic={onMic}
        onSend={() => undefined}
        onChoice={() => undefined}
        onConfirm={() => undefined}
        onCancelConfirm={() => undefined}
        onStop={() => undefined}
        onReconnect={() => undefined}
      />,
    );
    expect(screen.getByTestId("mandy-status")).toHaveTextContent("MUTED");
    expect(screen.getByTestId("mandy-mic")).toHaveAttribute("aria-label", "Unmute microphone");
    expect(screen.getByTestId("mandy-speaker")).toHaveAttribute("aria-label", "Unmute speaker");
    expect(screen.getByTestId("mandy-mic").querySelector("svg")).toBeTruthy();
    expect(screen.getByPlaceholderText("Mic muted — tap the mic to talk")).toBeInTheDocument();
  });

  it("does not repeat a finished utterance under the reply", () => {
    renderDock({
      phase: "speaking",
      home: false,
      heard: "Open the last quote",
      reply: "Opened Q-2026-0056 for Smith.",
      turns: [
        { role: "user", text: "Open the last quote" },
        { role: "assistant", text: "Opened Q-2026-0056 for Smith." },
      ],
    });
    expect(screen.queryByTestId("mandy-live-heard")).toBeNull();
    expect(screen.queryByTestId("mandy-listen-bar")).toBeNull();
    expect(screen.getByTestId("mandy-input")).toHaveValue("");
    expect(screen.getByTestId("mandy-status")).toHaveTextContent("SPEAKING");
    expect(screen.getByTestId("mandy-mic")).toHaveAttribute("aria-label", "Microphone");
  });

  it("offers New chat in the header", () => {
    const onNewChat = vi.fn();
    renderDock({ onNewChat, home: false, turns: [{ role: "user", text: "Hi" }] });
    fireEvent.click(screen.getByTestId("mandy-new-chat"));
    expect(onNewChat).toHaveBeenCalledTimes(1);
  });

  it("hides the visible Stop button once Mandy is idle", () => {
    renderDock({ phase: "idle", live: false, home: false, turns: [{ role: "assistant", text: "Ready." }] });
    expect(screen.getByTestId("mandy-stop")).toHaveClass("sr-only");
  });

  it("renders a quote card with PDF, WhatsApp, Email and Open full page", () => {
    renderDock({
      phase: "idle",
      live: false,
      home: false,
      turns: [{
        role: "assistant",
        text: "Here is Q-2026-0079.",
        cards: [{
          kind: "quote",
          id: "q1",
          title: "Q-2026-0079",
          subtitle: "Built Construction Solutions (Pty) Ltd",
          amount: "R19 883",
          status: "sent",
          href: "/admin/estimates/demo",
          lines: ["1 × Samsung 24K"],
          share: { kind: "quote", quoteId: "q1", previewHref: "/admin/estimates/demo", emailReady: false, whatsappReady: false },
        }],
      }],
    });
    expect(screen.getByText("Q-2026-0079")).toBeInTheDocument();
    expect(screen.getByTestId("mandy-share-pdf")).toHaveTextContent("PDF");
    expect(screen.getByTestId("mandy-share-open")).toHaveTextContent("Open full page");
    expect(screen.getByTestId("mandy-share-whatsapp")).toBeInTheDocument();
    expect(screen.getByTestId("mandy-share-email")).toBeInTheDocument();
  });
});
