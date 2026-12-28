import { useContext, useEffect, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { toast } from "@/components/ui/sonner";
import { EXPECTED_DATE_QUERY_KEYS, saveExpectedPartDate, type ExpectedDatePart } from "@/lib/expectedDateEdit";
import { cn } from "@/lib/utils";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** South African reading: 1 Dec 2026. Never month/day. */
export function fmtSaDate(iso?: string | null): string {
  const day = String(iso || "").slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return "";
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

function partsOf(iso: string): { day: string; month: string; year: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return { day: "", month: "", year: "" };
  return { year: m[1], month: m[2], day: String(Number(m[3])) };
}

function isoOf(day: string, month: string, year: string): string {
  if (!day || !month || !year) return "";
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

/** Tap the date, pick a new day, save. Screen only. Dates read day then month. */
export function ExpectedDateTap({
  invoiceId,
  part,
  date,
  label,
  preview = false,
  disabled = false,
  className,
  toneClass,
  onSaved,
}: {
  invoiceId: string;
  part: ExpectedDatePart;
  date?: string | null;
  label: string;
  preview?: boolean;
  disabled?: boolean;
  className?: string;
  /** Optional colour for the date text, used by the compact payment lines. */
  toneClass?: string;
  onSaved?: (date: string) => void;
}) {
  const qc = useContext(QueryClientContext);
  const initial = date ? String(date).slice(0, 10) : "";
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState(initial);
  const [shown, setShown] = useState(initial);
  const [picked, setPicked] = useState(() => partsOf(initial));
  const [busy, setBusy] = useState(false);
  const pretty = shown ? fmtSaDate(shown) : "Set date";
  useEffect(() => {
    const next = date ? String(date).slice(0, 10) : "";
    setShown(next);
    setVal(next);
    setPicked(partsOf(next));
  }, [date]);

  const setPart = (next: { day?: string; month?: string; year?: string }) => {
    const day = next.day ?? picked.day;
    const month = next.month ?? picked.month;
    const year = next.year ?? picked.year;
    setPicked({ day, month, year });
    setVal(isoOf(day, month, year));
  };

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
      toast.success(`${label} ${fmtSaDate(val)}`);
      if (qc) for (const queryKey of EXPECTED_DATE_QUERY_KEYS) void qc.invalidateQueries({ queryKey: [...queryKey] });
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

  const years = Array.from({ length: 12 }, (_, i) => String(2024 + i));
  const daysInMonth = picked.month && picked.year
    ? new Date(Number(picked.year), Number(picked.month), 0).getDate()
    : 31;

  return (
    <span className={cn("inline-flex max-w-full flex-col items-start gap-1", className)} data-testid={`expected-date-${part}`}>
      <button
        type="button"
        data-testid={`expected-date-tap-${part}`}
        aria-label={`${label} ${pretty}`}
        onClick={(event) => {
          event.stopPropagation();
          setVal(shown || "");
          setPicked(partsOf(shown || ""));
          setOpen(true);
        }}
        className={cn("inline-flex min-h-11 max-w-full items-center rounded-lg px-1 text-left text-sm font-semibold leading-tight underline decoration-dotted underline-offset-2 hover:bg-[#E8F6FE] dark:hover:bg-sky-500/15", toneClass || "text-[#157098] dark:text-sky-300")}
      >
        {label} {pretty}
      </button>
      {open && (
        <span
          data-testid={`expected-date-edit-${part}`}
          className="flex w-full min-w-0 flex-col gap-2 rounded-xl border bg-white p-2 dark:bg-[#0F1B2A]"
          onClick={(event) => event.stopPropagation()}
        >
          <span className="text-sm font-semibold text-[#0F1B2A] dark:text-[#EAF2FA]" data-testid={`expected-date-picked-${part}`}>
            {val ? fmtSaDate(val) : "Pick a day, month and year"}
          </span>
          <span className="grid grid-cols-3 gap-2">
            <label className="text-xs font-semibold text-muted-foreground">Day
              <select aria-label={`${label} day`} value={picked.day} onChange={(event) => setPart({ day: event.target.value })}
                className="mt-1 min-h-11 w-full rounded-lg border bg-white px-2 text-base dark:bg-transparent">
                <option value="">Day</option>
                {Array.from({ length: daysInMonth }, (_, i) => String(i + 1)).map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-muted-foreground">Month
              <select aria-label={`${label} month`} value={picked.month} onChange={(event) => setPart({ month: event.target.value })}
                className="mt-1 min-h-11 w-full rounded-lg border bg-white px-2 text-base dark:bg-transparent">
                <option value="">Month</option>
                {MONTHS.map((name, i) => <option key={name} value={String(i + 1).padStart(2, "0")}>{name}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-muted-foreground">Year
              <select aria-label={`${label} year`} value={picked.year} onChange={(event) => setPart({ year: event.target.value })}
                className="mt-1 min-h-11 w-full rounded-lg border bg-white px-2 text-base dark:bg-transparent">
                <option value="">Year</option>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          </span>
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
