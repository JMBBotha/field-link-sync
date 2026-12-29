import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TimeInput24 } from "@/components/ui/time-input-24";
import { kindLabel, type ScheduleRep, type ScheduleVisit } from "@/lib/repSchedule";

export default function VisitEditPopover({
  visit,
  reps,
  canAssign,
  onCancel,
  onSave,
}: {
  visit: ScheduleVisit;
  reps: ScheduleRep[];
  canAssign: boolean;
  onCancel: () => void;
  onSave: (next: { start: string; end: string; notes: string; agentId: string | null }) => Promise<void> | void;
}) {
  const [start, setStart] = useState(visit.start);
  const [end, setEnd] = useState(visit.end);
  const [notes, setNotes] = useState(visit.notes || "");
  const [agentId, setAgentId] = useState(visit.agentId);
  const [busy, setBusy] = useState(false);
  const assigned = reps.find((r) => r.id === agentId);

  return (
    <div data-testid="visit-edit-popover" className="frs-card w-[280px] p-4 shadow-xl" role="dialog" aria-label="Edit visit">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <i className="h-2.5 w-2.5 rounded-full bg-[#3D9BEB]" />
          <h3 className="text-headline font-extrabold">{kindLabel(visit.kind)}</h3>
        </div>
      </div>
      <div className="border-b border-[#EEF2F8] py-2 dark:border-[#1F3550]">
        <Label className="text-caption font-bold">Edit Schedule</Label>
        <p className="mt-1 text-xs text-muted-foreground">{visit.customerName}{visit.suburb ? ` • ${visit.suburb}` : ""}</p>
      </div>
      <div className="border-b border-[#EEF2F8] py-2 dark:border-[#1F3550]">
        <Label htmlFor="visit-notes" className="text-caption font-bold">Add Visit Notes</Label>
        <Textarea id="visit-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 min-h-[64px]" />
      </div>
      <div className="grid grid-cols-2 gap-2 border-b border-[#EEF2F8] py-2 dark:border-[#1F3550]">
        <div>
          <Label htmlFor="visit-start" className="text-caption font-bold">Start Time</Label>
          <TimeInput24 id="visit-start" value={start} onChange={(e) => setStart(e.target.value)} aria-label="Start Time" />
        </div>
        <div>
          <Label htmlFor="visit-end" className="text-caption font-bold">End Time</Label>
          <TimeInput24 id="visit-end" value={end} onChange={(e) => setEnd(e.target.value)} aria-label="End Time" />
        </div>
      </div>
      <div className="py-2">
        <Label htmlFor="visit-rep" className="text-caption font-bold">Assigned Rep</Label>
        {canAssign ? (
          <select
            id="visit-rep"
            className="mt-1 h-10 w-full rounded-md border bg-background px-2 text-sm"
            value={agentId ?? ""}
            onChange={(e) => setAgentId(e.target.value || null)}
          >
            {reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        ) : (
          <p className="mt-1 text-sm">{assigned?.name || "You"} · Confirmed</p>
        )}
      </div>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" className="frs-pill" onClick={onCancel}>Cancel</button>
        <button
          type="button"
          className="frs-primary h-9 px-4 text-sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try { await onSave({ start, end, notes, agentId }); }
            finally { setBusy(false); }
          }}
        >
          Save
        </button>
      </div>
    </div>
  );
}
