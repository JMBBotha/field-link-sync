import type { MandyPhase } from "@/lib/mandy/realtimeTurn";

const TICKS = 72;

export function MandyDial({ phase, level }: { phase: MandyPhase; level: number }) {
  const busy = phase === "listening" || phase === "speaking" || phase === "greeting"
    || phase === "thinking" || phase === "working" || phase === "hearing" || phase === "starting";
  const scale = 1 + Math.min(0.12, Math.max(0, level) * 0.14);

  return (
    <div className="mandy-dial" data-phase={phase} data-busy={busy ? "true" : "false"} aria-hidden>
      <svg className="mandy-dial-ring" viewBox="0 0 200 200">
        <circle className="mandy-dial-ring-track" cx="100" cy="100" r="90" />
        {Array.from({ length: TICKS }, (_, i) => {
          const angle = (i / TICKS) * Math.PI * 2 - Math.PI / 2;
          const inner = i % 6 === 0 ? 78 : 82;
          const outer = 90;
          const x1 = 100 + Math.cos(angle) * inner;
          const y1 = 100 + Math.sin(angle) * inner;
          const x2 = 100 + Math.cos(angle) * outer;
          const y2 = 100 + Math.sin(angle) * outer;
          const active = i < 16 || (i > 52 && i < 60);
          return (
            <line
              key={i}
              className={active ? "mandy-dial-tick is-active" : "mandy-dial-tick"}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
            />
          );
        })}
      </svg>
      <div className="mandy-dial-well">
        <div className="mandy-dial-orb-wrap">
          <div className="mandy-dial-orb" style={{ transform: `scale(${scale})` }} />
        </div>
      </div>
    </div>
  );
}
