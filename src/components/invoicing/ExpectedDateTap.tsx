import { useEffect, useState } from "react";
import { toast } from "sonner";
import { fmtDay } from "@/lib/balanceDue";
import { saveExpectedPartDate, type ExpectedDatePart } from "@/lib/expectedDateEdit";
import { cn } from "@/lib/utils";

/** Tap the date, pick a new day, save. Screen only. */
export function ExpectedDateTap({
  invoiceId,
  part,
  date,
  label,
  preview = false,
  disabled = false,
  className,
  onSaved,
}: {
  invoiceId: string;
  part: ExpectedDatePart;
  date?: string | null;
  label: string;
  preview?: boolean;
  disabled?: boolean;
  className?: string;
  onSaved?: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState(date ? String(date).slice(0, 10) : "");
  const [shown, setShown] = useState(date ? String(date).slice(0, 10) : "");
  const [busy, setBusy] = useState(false);
  const pretty = shown ? fmtDay(shown) : "Set date";
  useEffect(() => {
    const next = date ? String(date).slice(0, 10) : "";
    setShown(next);
    setVal(next);
  }, [date]);

  const save = async () => {
    if (!val) return toast.error("Pick a date");
    if (preview) {
      setShown(val);
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      await saveExpectedPartDate(invoiceId, part, val);
      setShown(val);
      setOpen(false);
      toast.success(`${label} ${fmtDay(val)}`);
      onSaved?.(val);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that date");
    } finally {
      setBusy(false);
    }
  };

  if (disabled) {
    return <span className={className}>{label} {pretty}</span>;
  }

  return (
    <span className={cn("inline-flex max-w-full flex-col items-start gap-1", className)} data-testid={`expected-date-${part}`}>
      <button
        type="button"
        data-testid={`expected-date-tap-${part}`}
        aria-label={`${label} ${pretty}`}
        onClick={(event) => {
          event.stopPropagation();
          setVal(shown || "");
          setOpen(true);
        }}
        className="inline-flex min-h-11 max-w-full items-center rounded-lg px-1 text-left text-sm font-semibold leading-tight text-[#157098] underline decoration-dotted underline-offset-2 hover:bg-[#E8F6FE] dark:text-sky-300 dark:hover:bg-sky-500/15"
      >
        {label} {pretty}
      </button>
      {open && (
        <span
          data-testid={`expected-date-edit-${part}`}
          className="flex w-full min-w-0 flex-col gap-2 rounded-xl border bg-white p-2 dark:bg-[#0F1B2A]"
          onClick={(event) => event.stopPropagation()}
        >
          <input
            type="date"
            aria-label={`${label} date`}
            value={val}
            onChange={(event) => setVal(event.target.value)}
            className="min-h-11 w-full min-w-0 rounded-lg border bg-white px-2 text-base dark:bg-transparent"
          />
          <span className="flex w-full gap-2">
            <button type="button" data-testid={`expected-date-save-${part}`} disabled={busy || !val} onClick={() => void save()}
              className="min-h-11 flex-1 rounded-xl bg-[#C2410C] px-3 text-sm font-semibold text-white disabled:opacity-50">Save</button>
            <button type="button" onClick={() => setOpen(false)} className="min-h-11 flex-1 rounded-xl border px-3 text-sm">Cancel</button>
          </span>
        </span>
      )}
    </span>
  );
}
