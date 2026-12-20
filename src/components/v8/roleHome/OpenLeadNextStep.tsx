import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ARCHIVE_CHOICES, FOLLOWUP_CHOICES, dmyToIso, fmtOpenLeadDay, plusDaysIso } from "@/lib/openLeadNext";
import type { OpenLeadRow } from "@/lib/yardView";

export type OpenLeadPlanChoice =
  | { kind: "followup"; at: string }
  | { kind: "archiveLater"; at: string }
  | { kind: "archiveNow" };

/** Phone-sized next steps after a quote is sent, or from the row. Nothing is emailed. */
export function OpenLeadNextStep({
  open,
  rows,
  canArchive,
  busy,
  now = new Date(),
  onClose,
  onChoose,
}: {
  open: boolean;
  rows: OpenLeadRow[];
  canArchive: boolean;
  busy?: boolean;
  now?: Date;
  onClose: () => void;
  onChoose: (choice: OpenLeadPlanChoice) => void;
}) {
  const [custom, setCustom] = useState("");
  const customAt = dmyToIso(custom);
  const title = rows.length === 1
    ? `What next for ${rows[0].customer}?`
    : `What next for these ${rows.length} leads?`;
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md" data-testid="open-lead-next-step">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            The quote stays on Open leads until you archive it. A follow-up brings it back as due on that day. Nothing is emailed, and nothing is deleted.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {FOLLOWUP_CHOICES.map((choice) => (
            <Button
              key={choice.key}
              type="button"
              variant="outline"
              className="min-h-11 justify-start"
              disabled={busy}
              data-testid={`open-lead-followup-${choice.key}`}
              onClick={() => onChoose({ kind: "followup", at: plusDaysIso(now, choice.days) })}
            >
              {choice.label} · {fmtOpenLeadDay(plusDaysIso(now, choice.days))}
            </Button>
          ))}
          <label className="grid gap-1 text-sm font-medium">
            Custom follow-up date
            <span className="text-xs font-semibold text-muted-foreground">Day / month / year</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="25/01/2027"
              aria-label="Custom follow-up date, day/month/year"
              className="min-h-11 rounded-md border px-3"
              value={custom}
              data-testid="open-lead-followup-custom"
              onChange={(event) => setCustom(event.target.value)}
            />
          </label>
          {customAt && <p className="text-sm font-semibold" data-testid="open-lead-followup-custom-preview">Follow up {fmtOpenLeadDay(customAt)}</p>}
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={busy || !customAt}
            data-testid="open-lead-followup-custom-save"
            onClick={() => {
              if (customAt) onChoose({ kind: "followup", at: customAt });
            }}
          >
            Set this follow-up date
          </Button>
          {canArchive && ARCHIVE_CHOICES.map((choice) => (
            <Button
              key={choice.key}
              type="button"
              variant="outline"
              className="min-h-11 justify-start"
              disabled={busy}
              data-testid={`open-lead-archive-${choice.key}`}
              onClick={() => onChoose({ kind: "archiveLater", at: plusDaysIso(now, choice.days) })}
            >
              {choice.label} · {fmtOpenLeadDay(plusDaysIso(now, choice.days))}
            </Button>
          ))}
          {canArchive && (
            <Button
              type="button"
              className="min-h-11 bg-[#C2410C] text-white hover:bg-[#9a3412]"
              disabled={busy}
              data-testid="open-lead-archive-now"
              onClick={() => onChoose({ kind: "archiveNow" })}
            >
              Archive now
            </Button>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" className="min-h-11" disabled={busy} onClick={onClose}>Not now</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
