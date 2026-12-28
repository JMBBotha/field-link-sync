import type { MandyPhase } from "@/lib/mandy/realtimeTurn";
import { mandyDialMood } from "@/lib/mandy/overlayStatus";

const TICKS = 72;

export function MandyDial({ phase, level, micMuted = false, live = true }: { phase: MandyPhase; level: number; micMuted?: boolean; live?: boolean }) {
  const mood = mandyDialMood(phase, { micMuted, live });
  const busy = mood === "listening" || mood === "speaking" || mood === "thinking";
  const scale = 1 + Math.min(0.12, Math.max(0, level) * 0.14);

  return (
    <div className="mandy-dial" data-phase={phase} data-mood={mood} data-busy={busy ? "true" : "false"} aria-hidden>
      <div className="mandy-dial-halo">
        <svg className="mandy-dial-ring" viewBox="0 0 200 200">
          <circle className="mandy-dial-ring-track" cx="100" cy="100" r="78" />
          {Array.from({ length: TICKS }, (_, i) => {
            const angle = (i / TICKS) * Math.PI * 2 - Math.PI / 2;
            const inner = i % 6 === 0 ? 66 : 70;
            const outer = 78;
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
      </div>
      <div className="mandy-dial-well">
        <div className="mandy-dial-aurora" />
        <div className="mandy-dial-orb-wrap">
          <div className="mandy-dial-orb" style={{ transform: `scale(${scale})` }}>
            <span className="mandy-dial-orb-shine" />
            <span className="mandy-dial-orb-caustic" />
          </div>
        </div>
      </div>
    </div>
  );
}
