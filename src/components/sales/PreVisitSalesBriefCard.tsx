import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Camera,
  CheckSquare,
  ClipboardList,
  Clock,
  ExternalLink,
  FileText,
  HelpCircle,
  History,
  MapPin,
  MessageSquare,
  Phone,
  Sparkles,
  Tag,
  User,
  Wrench,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import type { PreVisitBrief } from "@/lib/presalesBrief";

export interface BriefDeliveryMeta {
  id: string;
  status: "pending" | "sent" | "superseded" | "cancelled" | "conflict" | "failed";
  generatedAt?: string | null;
  sentAt?: string | null;
  readAt?: string | null;
  appointmentVersion?: number;
  recipientConflict?: boolean;
  recipientConflictDetails?: {
    scheduleAgentId?: string | null;
    assignmentProfileId?: string | null;
    leadAgentId?: string | null;
  } | null;
}

interface PreVisitSalesBriefCardProps {
  brief: PreVisitBrief | null;
  delivery?: BriefDeliveryMeta | null;
  quoteHref?: string;
}

export function PreVisitSalesBriefCard({ brief, delivery, quoteHref }: PreVisitSalesBriefCardProps) {
  const [checkedSurvey, setCheckedSurvey] = useState<Record<string, boolean>>({});

  if (delivery?.recipientConflict) {
    return (
      <section
        id="pre-visit-brief"
        data-testid="presales-brief-conflict"
        className="rounded-2xl border border-[#F5C400] bg-[#FEFCE8] p-4 text-[#1E293B] shadow-sm dark:bg-[#2A240B] dark:text-[#FEF9C3]"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309] dark:text-[#F5C400]" />
          <div className="space-y-1">
            <h2 className="text-headline font-semibold">Pre-visit brief paused — conflicting assignment</h2>
            <p className="text-body">
              The schedule, job assignment and lead owner point to different people. Confirm who is attending this
              sales visit so the brief goes to the right salesperson.
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (!brief) return null;

  const toggleSurvey = (item: string) => {
    setCheckedSurvey((prev) => ({ ...prev, [item]: !prev[item] }));
  };

  return (
    <article
      id="pre-visit-brief"
      data-testid="presales-brief-card"
      className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm overflow-hidden"
    >
      {/* Header band — Field Lynk teal-navy with #F5C400 accent */}
      <header className="bg-[#0E4A6B] px-4 py-4 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-[#F5C400]" />
            <h2 className="text-title font-semibold tracking-tight text-white">
              {brief.isUpdate ? "Updated pre-visit brief" : "Pre-visit sales brief"}
            </h2>
          </div>
          <span className="inline-flex items-center rounded-md bg-[#F5C400] px-2.5 py-0.5 text-caption font-semibold text-[#1E293B]">
            {brief.jobLabel}
          </span>
        </div>

        <p className="mt-1 text-caption text-white/85">
          {brief.companyName} · {brief.marketingName} · Internal
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-caption text-white/90">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-[#F5C400]" />
            <span className="font-semibold text-white">{brief.visitWhenLabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <User className="h-4 w-4 text-[#F5C400]" />
            Sales: <span className="font-semibold text-white">{brief.salespersonName}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-4 w-4 text-white/75" />
            Updated {brief.generatedLabel}
          </span>
        </div>
      </header>

      <div className="space-y-4 p-4">
        {/* Client summary */}
        <section className="rounded-lg bg-muted/50 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-[#0E4A6B] dark:text-[#38BDF8]" />
              <span className="text-headline font-semibold">{brief.client.name}</span>
            </div>
            {brief.client.leadSource && (
              <span className="rounded-md bg-background px-2 py-0.5 text-caption text-muted-foreground border border-border">
                Source: {brief.client.leadSource}
              </span>
            )}
          </div>
          {(brief.client.phone || brief.client.preferredContact) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
              {brief.client.phone && (
                <a
                  href={`tel:${brief.client.phone}`}
                  className="inline-flex items-center gap-1.5 text-foreground font-semibold hover:underline"
                >
                  <Phone className="h-3.5 w-3.5 text-[#0E4A6B] dark:text-[#38BDF8]" />
                  {brief.client.phone}
                </a>
              )}
              {brief.client.preferredContact && <span>Prefers {brief.client.preferredContact}</span>}
            </div>
          )}
          {brief.needsSection && (
            <p className="text-body text-foreground pt-1 border-t border-border/60">
              {brief.needsSection.lines.join(" ")}
            </p>
          )}
        </section>

        {/* Site & Google Maps link — omitted completely if nothing known */}
        {brief.siteSection && (
          <section data-testid="brief-site-section" className="rounded-lg border border-border/80 p-3 space-y-2">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#0E4A6B] dark:text-[#38BDF8]" />
              <h3 className="text-headline font-semibold">Site</h3>
            </div>
            {brief.siteSection.address && <p className="text-body text-foreground">{brief.siteSection.address}</p>}
            {(brief.siteSection.mapsUrl || brief.siteSection.streetViewUrl) && (
              <div className="flex flex-wrap gap-2">
                {brief.siteSection.mapsUrl && (
                  <a
                    href={brief.siteSection.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-3 text-caption font-semibold text-[#0E4A6B] hover:bg-muted dark:text-[#38BDF8]"
                  >
                    <MapPin className="h-4 w-4" />
                    Open in Google Maps
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                {brief.siteSection.streetViewUrl && (
                  <a
                    href={brief.siteSection.streetViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-3 text-caption font-semibold text-[#0E4A6B] hover:bg-muted dark:text-[#38BDF8]"
                  >
                    Street View
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            )}
            {brief.siteSection.accessNotes.length > 0 && (
              <ul className="list-disc pl-5 space-y-1 text-caption text-muted-foreground">
                {brief.siteSection.accessNotes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            )}
            {brief.siteSection.photoCount > 0 && (
              <div className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
                <Camera className="h-4 w-4 text-[#0E4A6B] dark:text-[#38BDF8]" />
                <span>
                  {brief.siteSection.photoCount} {brief.siteSection.photoCount === 1 ? "photo" : "photos"} on file
                </span>
              </div>
            )}
          </section>
        )}

        {/* Customer optional 3-tap answers — omitted if skipped or unanswered */}
        {brief.customerPrepSection && (
          <section
            data-testid="brief-customer-prep-section"
            className="rounded-lg border border-[#0E4A6B]/25 bg-[#0E4A6B]/5 p-3 space-y-1.5 dark:bg-[#0E4A6B]/20"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#0E4A6B] dark:text-[#F5C400]" />
              <h3 className="text-headline font-semibold">Shared by client before visit</h3>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {brief.customerPrepSection.roomCountLabel && (
                <span className="rounded-md bg-background px-2.5 py-1 text-caption font-semibold border border-border">
                  {brief.customerPrepSection.roomCountLabel}
                </span>
              )}
              {brief.customerPrepSection.roomTypeLabels.map((lbl) => (
                <span
                  key={lbl}
                  className="rounded-md bg-background px-2.5 py-1 text-caption border border-border text-foreground"
                >
                  {lbl}
                </span>
              ))}
              {brief.customerPrepSection.photoCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md bg-background px-2.5 py-1 text-caption border border-border">
                  <Camera className="h-3.5 w-3.5" />
                  {brief.customerPrepSection.photoCount}{" "}
                  {brief.customerPrepSection.photoCount === 1 ? "photo" : "photos"}
                </span>
              )}
            </div>
          </section>
        )}

        {/* History: past jobs, quotes, equipment — omitted if new client */}
        {brief.historySection && (
          <section data-testid="brief-history-section" className="rounded-lg border border-border/80 p-3 space-y-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#0E4A6B] dark:text-[#38BDF8]" />
              <h3 className="text-headline font-semibold">Client history</h3>
            </div>
            <ul className="space-y-1.5 text-caption text-foreground">
              {brief.historySection.pastJobs.map((pj) => (
                <li key={pj.id}>
                  <span className="font-semibold">Past job:</span> {pj.title || pj.jobType || "Visit"}
                  {pj.dateLabel ? ` · ${pj.dateLabel}` : ""}
                  {pj.status ? ` (${pj.status})` : ""}
                </li>
              ))}
              {brief.historySection.pastQuotes.map((pq) => (
                <li key={pq.id}>
                  <span className="font-semibold">Past quote:</span> {pq.quoteNumber || pq.id.slice(0, 8)}
                  {pq.status ? ` (${pq.status})` : ""}
                  {pq.dateLabel ? ` · ${pq.dateLabel}` : ""}
                </li>
              ))}
              {brief.historySection.equipment.map((eq, i) => (
                <li key={i}>
                  <span className="font-semibold">Existing unit:</span> {eq.label}
                  {eq.location ? ` · ${eq.location}` : ""}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Rooms & BTU sizing — omitted if no room info exists */}
        {brief.roomsSection && (
          <section data-testid="brief-rooms-section" className="rounded-lg border border-border/80 p-3 space-y-2">
            <h3 className="text-headline font-semibold">Rooms — estimates, measure on site</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border text-caption text-muted-foreground">
                    <th className="py-1.5 pr-2 font-semibold">Room</th>
                    <th className="py-1.5 px-2 text-right font-semibold">Est. m²</th>
                    <th className="py-1.5 pl-2 text-right font-semibold">Start with</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 text-caption">
                  {brief.roomsSection.rows.map((r, idx) => (
                    <tr key={idx}>
                      <td className="py-2 pr-2 font-semibold text-foreground">{r.name}</td>
                      <td className="py-2 px-2 text-right tabular-nums text-muted-foreground">{r.estAreaLabel}</td>
                      <td className="py-2 pl-2 text-right tabular-nums font-semibold text-[#0E4A6B] dark:text-[#38BDF8]">
                        {r.btuLabel}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-caption text-muted-foreground">
              ≤15 m²: 9,000 BTU · 16–24: 12,000 · 25–35: 18,000 · 36–48: 24,000 · Above 48 m²: refer to HVAC Design.
            </p>
          </section>
        )}

        {/* Options & DB prices — ONLY shown when sized rooms & DB prices exist */}
        {brief.optionsSection && (
          <section data-testid="brief-options-section" className="rounded-lg border border-border/80 p-3 space-y-3">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-[#0E4A6B] dark:text-[#38BDF8]" />
              <h3 className="text-headline font-semibold">Options from live price book</h3>
            </div>
            <div className="space-y-3">
              {brief.optionsSection.groups.map((g) => (
                <div key={`${g.btu}-${g.supplierId}`} className="rounded-lg bg-muted/40 p-2.5 space-y-1.5">
                  <p className="text-caption font-semibold text-foreground">
                    {g.btuLabel} · {g.brand}
                  </p>
                  <ul className="space-y-1 text-caption">
                    {g.tiers.map((t) => (
                      <li key={t.tier} className="flex flex-wrap items-baseline justify-between gap-2">
                        <span>
                          <span className="font-semibold text-foreground">{t.tierLabel}:</span> {t.model}
                        </span>
                        <span className="tabular-nums font-semibold text-[#0E4A6B] dark:text-[#38BDF8]">
                          {t.priceFormatted}{" "}
                          <span className="font-normal text-muted-foreground">({t.priceNote})</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <p className="text-caption text-muted-foreground">{brief.optionsSection.disclaimer}</p>
          </section>
        )}

        {/* Install checks — omitted if none */}
        {brief.installChecksSection && (
          <section data-testid="brief-install-section" className="rounded-lg border border-border/80 p-3 space-y-1.5">
            <div className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-[#0E4A6B] dark:text-[#38BDF8]" />
              <h3 className="text-headline font-semibold">Install checks</h3>
            </div>
            <ul className="list-disc pl-5 space-y-1 text-caption text-foreground">
              {brief.installChecksSection.items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </section>
        )}

        {/* Find out on site — ALWAYS shown; first item is always winter heating */}
        <section
          data-testid="brief-find-out-section"
          className="rounded-lg border border-[#F5C400]/70 bg-[#FEFCE8]/60 p-3 space-y-2 dark:bg-[#2A240B]/50"
        >
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-[#0E4A6B] dark:text-[#F5C400]" />
            <h3 className="text-headline font-semibold">Find out on site</h3>
          </div>
          <ol className="list-decimal pl-5 space-y-1.5 text-body text-foreground">
            {brief.findOutOnSite.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ol>
        </section>

        {/* If the client says… — ALWAYS shown */}
        <section data-testid="brief-objections-section" className="rounded-lg border border-border/80 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[#0E4A6B] dark:text-[#38BDF8]" />
            <h3 className="text-headline font-semibold">If the client says…</h3>
          </div>
          <ul className="space-y-2 text-caption text-foreground">
            {brief.objections.map((obj, i) => (
              <li key={i} className="rounded-lg bg-muted/40 p-2.5">
                <p className="font-semibold text-foreground">"{obj.prompt}"</p>
                <p className="mt-0.5 text-muted-foreground">{obj.response}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Capture in Field Lynk survey checklist */}
        <section data-testid="brief-survey-section" className="rounded-lg border border-border/80 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-[#0E4A6B] dark:text-[#38BDF8]" />
            <h3 className="text-headline font-semibold">Capture in the Field Lynk survey</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {brief.surveyChecklist.map((item) => {
              const checked = !!checkedSurvey[item];
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => toggleSurvey(item)}
                  className={`flex min-h-[44px] items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-caption transition-colors ${
                    checked
                      ? "border-[#0E4A6B]/40 bg-[#0E4A6B]/10 text-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted/50"
                  }`}
                >
                  <CheckSquare
                    className={`h-4 w-4 shrink-0 ${
                      checked ? "text-[#0E4A6B] dark:text-[#F5C400]" : "text-muted-foreground"
                    }`}
                  />
                  <span className={checked ? "line-through opacity-75" : ""}>{item}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Next step + CTA */}
        <footer className="rounded-lg bg-[#0E4A6B]/5 border border-[#0E4A6B]/20 p-3 space-y-2.5 dark:bg-[#0E4A6B]/20">
          <p className="text-caption text-foreground">
            <span className="font-semibold">Next step:</span> {brief.nextStep}
          </p>
          {quoteHref && (
            <Button asChild className="min-h-[44px] w-full sm:w-auto bg-[#0E4A6B] hover:bg-[#0B3B56] !text-white">
              <Link to={quoteHref}>
                Start quote from job
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Link>
            </Button>
          )}
        </footer>
      </div>
    </article>
  );
}

/**
 * Live job-page loader: fetches the latest sales_visit_briefs row for a job,
 * marks read_at for the assigned salesperson, and renders nothing if no brief exists.
 */
export function PreVisitSalesBriefLive({ jobId, quoteHref }: { jobId: string; quoteHref?: string }) {
  const [brief, setBrief] = useState<PreVisitBrief | null>(null);
  const [delivery, setDelivery] = useState<BriefDeliveryMeta | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await (supabase.from as any)("sales_visit_briefs")
        .select(
          "id, status, brief_payload, generated_at, sent_at, read_at, appointment_version, recipient_user_id, recipient_conflict, recipient_conflict_details",
        )
        .eq("job_id", jobId)
        .in("status", ["sent", "pending", "conflict"])
        .order("appointment_version", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (cancelled || error || !data) return;

      setDelivery({
        id: data.id,
        status: data.status,
        generatedAt: data.generated_at,
        sentAt: data.sent_at,
        readAt: data.read_at,
        appointmentVersion: data.appointment_version,
        recipientConflict: !!data.recipient_conflict,
        recipientConflictDetails: data.recipient_conflict_details ?? null,
      });

      if (data.brief_payload && typeof data.brief_payload === "object" && data.brief_payload.jobId) {
        setBrief(data.brief_payload as PreVisitBrief);
      }

      // Mark read_at when opened by the assigned salesperson
      if (!data.read_at && data.status === "sent") {
        const { data: userData } = await supabase.auth.getUser();
        if (userData?.user?.id && userData.user.id === data.recipient_user_id) {
          await (supabase.from as any)("sales_visit_briefs")
            .update({ read_at: new Date().toISOString() })
            .eq("id", data.id);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [jobId]);

  if (!delivery) return null;
  return <PreVisitSalesBriefCard brief={brief} delivery={delivery} quoteHref={quoteHref} />;
}

export default PreVisitSalesBriefLive;
