import { Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { ProgressRing } from "@/components/shared/ProgressRing";
import EmptyState from "@/components/shared/EmptyState";
import { formatRandWhole } from "@/lib/rand";
import { NEXT_STEP_TEXT, jobProgress, jobSteps } from "@/lib/jobProgress";
import { clientHistory, consentLine, lastVisit, lifetimeInvoiced, openJobs } from "@/lib/clientOverview";

const day = (iso: string | null) => iso ? new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", year: "numeric" }) : "None yet";

/** Design 10: key figures, what is open now, consent and a short history, all from rows the page already has. */
export default function ClientOverview({ customer, invoices, quotes, jobs, onSeeAll }: {
  customer: Record<string, any>; invoices: any[]; quotes: any[]; jobs: any[]; onSeeAll: () => void;
}) {
  const open = openJobs(jobs).slice(0, 2);
  const history = clientHistory({ jobs, invoices, quotes });
  const consent = consentLine(customer);
  const done = jobs.filter((j) => String(j.status || "").toLowerCase() === "completed").length;
  const tile = "rounded-[20px] border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-card";
  return (
    <section className="space-y-3" data-testid="client-overview">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={tile}><div className="text-caption text-slate-500">Lifetime invoiced</div><div className="mt-1 text-headline font-semibold tabular-nums">{formatRandWhole(lifetimeInvoiced(invoices))}</div></div>
        {/* Owing / overdue stay in the header money tiles above (orange when overdue), so not repeated here. */}
        <div className={tile} data-testid="client-open-jobs"><div className="text-caption text-slate-500">Open jobs</div><div className="mt-1 text-headline font-semibold tabular-nums">{openJobs(jobs).length}</div></div>
        <div className={tile}><div className="text-caption text-slate-500">Jobs done</div><div className="mt-1 text-headline font-semibold tabular-nums">{done}</div></div>
        <div className={tile}><div className="text-caption text-slate-500">Last visit</div><div className="mt-1 text-headline font-semibold">{day(lastVisit(jobs))}</div></div>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className={tile}>
          <h2 className="text-body font-semibold">Open now</h2>
          {open.length === 0 ? <EmptyState compact className="mt-2" title="Nothing open" why="No booked or running jobs for this client." /> : (
            <ul className="mt-2 space-y-2">
              {open.map((j) => {
                const p = jobProgress(jobSteps({ status: j.status, quote_id: j.quote_id ?? (j.lead_id ? "lead" : null), scheduled_for: j.scheduled_for, completed_at: j.completed_at, invoice: null }));
                return (
                  <li key={j.id}>
                    <Link to={`/admin/jobs/${j.id}`} className="flex min-h-11 items-center gap-3 rounded-2xl bg-slate-50 p-2 dark:bg-white/5">
                      <ProgressRing percent={(p.done / p.total) * 100} size={44} />
                      <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{j.title || "Job"}</span>
                        <span className="block text-caption text-slate-500">Next: {p.next ? NEXT_STEP_TEXT[p.next.key] : "All done"}</span></span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className={tile}>
          <div className="flex items-center justify-between"><h2 className="text-body font-semibold">History</h2>
            <button type="button" onClick={onSeeAll} className="min-h-11 px-2 text-caption font-semibold text-[#157098]">See all</button></div>
          {history.length === 0 ? <p className="text-caption text-slate-500">No jobs, quotes or invoices yet.</p> : (
            <ul className="space-y-1">{history.map((h, i) => (
              <li key={i} className="flex items-baseline gap-3 text-caption"><span className="w-24 shrink-0 text-slate-500">{day(h.at)}</span>
                {h.href ? <Link to={h.href} className="min-w-0 truncate hover:underline">{h.text}</Link> : <span>{h.text}</span>}</li>))}</ul>
          )}
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-slate-50 p-2 text-caption text-slate-600 dark:bg-white/5 dark:text-slate-300" data-testid="client-consent">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#157098]" /><span>{consent.popia}. {consent.messages}.</span>
          </div>
        </div>
      </div>
    </section>
  );
}
