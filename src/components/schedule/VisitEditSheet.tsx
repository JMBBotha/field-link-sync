import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TimeInput24 } from "@/components/ui/time-input-24";
import { isInProgress, kindLabel, type ScheduleVisit } from "@/lib/repSchedule";

export default function VisitEditSheet({
  visit,
  onClose,
  onSave,
}: {
  visit: ScheduleVisit;
  onClose: () => void;
  onSave: (next: { start: string; end: string; notes: string }) => Promise<void> | void;
}) {
  const [start, setStart] = useState(visit.start);
  const [end, setEnd] = useState(visit.end);
  const [notes, setNotes] = useState(visit.notes || "");
  const [editingTime, setEditingTime] = useState(false);
  const [editingNotes, setEditingNotes] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <div data-testid="visit-edit-sheet" className="fixed inset-x-0 bottom-0 z-40 rounded-t-[30px] bg-white p-4 pb-6 shadow-[0_-18px_40px_rgba(11,20,55,.18)] dark:bg-[#0B1626]" role="dialog" aria-label="Edit visit">
      <div className="mx-auto mb-2 h-1.5 w-11 rounded-full bg-[#D5DDEA]" />
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full bg-[#3D9BEB]" />
        <h2 className="text-headline font-extrabold">{kindLabel(visit.kind)}</h2>
        {isInProgress(visit.status) && <span className="rounded-full bg-[#F5C400] px-2 py-0.5 text-caption font-bold text-[#1B2128]">In progress</span>}
        <button type="button" className="frs-tap ml-auto rounded-full bg-[#F1F5FB] px-3" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <div className="mt-2 rounded-2xl border border-[#E6EDF8] bg-[#F5F8FE] p-3 dark:border-[#1F3550] dark:bg-[#122238]">
        <b className="block text-body">{visit.customerName}</b>
        <p className="mt-1 text-xs text-muted-foreground">{visit.suburb || visit.address || "Address on file"}</p>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div className="rounded-[14px] border border-[#E2E9F5] p-2 dark:border-[#1F3550]">
          <Label htmlFor="sheet-start" className="text-caption font-semibold text-muted-foreground">Start</Label>
          {editingTime ? <TimeInput24 id="sheet-start" value={start} onChange={(e) => setStart(e.target.value)} aria-label="Start" /> : <b className="mt-0.5 block text-sm">{start}</b>}
        </div>
        <div className="rounded-[14px] border border-[#E2E9F5] p-2 dark:border-[#1F3550]">
          <Label htmlFor="sheet-end" className="text-caption font-semibold text-muted-foreground">End</Label>
          {editingTime ? <TimeInput24 id="sheet-end" value={end} onChange={(e) => setEnd(e.target.value)} aria-label="End" /> : <b className="mt-0.5 block text-sm">{end}</b>}
        </div>
      </div>
      {editingNotes && (
        <div className="mt-2">
          <Label htmlFor="sheet-notes" className="text-caption font-bold">Add Notes</Label>
          <Textarea id="sheet-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1" />
        </div>
      )}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <button type="button" className="frs-tap rounded-full border border-[#BFE3F6] bg-[#E8F5FC] text-caption font-semibold text-[#11658F]" onClick={() => setEditingTime(true)}>Edit Time</button>
        <button type="button" className="frs-tap rounded-full border border-[#E2E9F5] bg-[#F4F7FC] text-caption font-semibold" onClick={() => setEditingNotes(true)}>Add Notes</button>
        <button
          type="button"
          className="frs-tap rounded-full bg-[#C2410C] text-caption font-semibold text-white"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try { await onSave({ start, end, notes }); }
            finally { setBusy(false); }
          }}
        >
          Save
        </button>
      </div>
    </div>
  );
}
