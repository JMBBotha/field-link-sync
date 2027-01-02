import { useSearchParams } from "react-router-dom";
import { Bell, FileText, ChevronRight } from "lucide-react";
import { PreVisitSalesBriefCard } from "@/components/sales/PreVisitSalesBriefCard";
import { PublicVisitPrepView } from "@/pages/PublicVisitPrepPage";
import {
  buildPreVisitBrief,
  buildPrivacySafeBriefNotification,
  type DbPriceOption,
} from "@/lib/presalesBrief";

// POPIA-safe fictional data for local preview & screenshot verification only.
const FICTIONAL_DB_PRICES: DbPriceOption[] = [
  { productId: "p-9k-entry", supplierId: "sup-sam", brand: "Samsung", model: "AR3000 9,000 BTU", btu: 9000, tier: "entry", sellPriceInclVat: 11199 },
  { productId: "p-9k-best", supplierId: "sup-sam", brand: "Samsung", model: "AR40 Inverter 9,000 BTU", btu: 9000, tier: "best_seller", sellPriceInclVat: 14399 },
  { productId: "p-9k-prem", supplierId: "sup-sam", brand: "Samsung", model: "WindFree Comfort 9,000 BTU", btu: 9000, tier: "premium", sellPriceInclVat: 17499 },
  { productId: "p-18k-entry", supplierId: "sup-sam", brand: "Samsung", model: "AR3000 18,000 BTU", btu: 18000, tier: "entry", sellPriceInclVat: 16999 },
  { productId: "p-18k-best", supplierId: "sup-sam", brand: "Samsung", model: "AR40 Inverter 18,000 BTU", btu: 18000, tier: "best_seller", sellPriceInclVat: 21499 },
  { productId: "p-18k-prem", supplierId: "sup-sam", brand: "Samsung", model: "WindFree Comfort 18,000 BTU", btu: 18000, tier: "premium", sellPriceInclVat: 25999 },
];

const LOW_INFO_BRIEF = buildPreVisitBrief({
  jobId: "demo-low-001",
  jobNumber: "DEMO-LOW-001",
  scheduledForIso: "2027-01-04T08:00:00Z", // 10:00 SAST
  generatedAtIso: "2027-01-03T16:00:00Z", // 18:00 SAST
  salespersonName: "Alex Demo",
  client: {
    name: "Sipho Fictional",
    phone: "+27 00 000 0101",
    leadSource: "website_form",
  },
  site: {
    address: "14 Protea Lane, Durbanville (fictional)",
    lat: 0, // 0,0 treated as missing
    lng: 0,
  },
});

const RICH_BRIEF = buildPreVisitBrief({
  jobId: "demo-rich-002",
  jobNumber: "DEMO-RICH-002",
  scheduledForIso: "2027-01-05T12:00:00Z", // 14:00 SAST
  generatedAtIso: "2027-01-04T16:00:00Z", // 18:00 SAST
  salespersonName: "Alex Demo",
  client: {
    name: "Thandi Example",
    phone: "+27 00 000 0202",
    preferredContact: "phone call",
    leadSource: "website_form",
  },
  needs: {
    summary: "Quiet wall-mounted units for main bedroom and open-plan lounge.",
    preferredBrand: "Samsung",
  },
  site: {
    address: "28 Oak Crescent, Bellville (fictional)",
    lat: -33.8943,
    lng: 18.6294,
    accessNote: "Townhouse complex — visitor parking inside main gate.",
    accessFlags: ["Intercom at gate", "Small dog on property"],
  },
  history: {
    pastJobs: [
      { id: "pj-1", title: "AC Super Service — study unit", jobType: "service", status: "completed", dateLabel: "2026-04-12" },
    ],
    pastQuotes: [
      { id: "pq-1", quoteNumber: "Q-DEMO-104", status: "accepted", totalInclVat: 14850, dateLabel: "2025-11-08" },
    ],
    equipment: [
      { label: "Samsung AR40 12,000 BTU", location: "Study" },
    ],
  },
  customerPrep: {
    roomCount: "2",
    roomTypes: ["bedroom", "lounge"],
    photoUrls: ["fictional/room-1.jpg"],
    submittedAt: "2027-01-03T11:30:00Z",
  },
  rooms: [
    { name: "Main bedroom", lengthM: 3.5, widthM: 4 },
    { name: "Open lounge & dining", lengthM: 5, widthM: 6 },
  ],
  installChecks: [
    "Check outdoor unit placement against townhouse complex rules",
    "Check pipe run from upstairs main bedroom to ground-level condenser",
  ],
  dbPriceOptions: FICTIONAL_DB_PRICES,
});

export default function PreVisitBriefPreviewHarness() {
  const [params] = useSearchParams();
  const view = params.get("view") || "low-info";

  if (view === "customer-prep") {
    return (
      <PublicVisitPrepView
        initialData={{
          companyName: "Massair CT (Pty) Ltd",
          marketingName: "0800-BE-COOL",
          visitWhen: "Monday 4 January at 10:00 SAST",
          answers: {
            roomCount: "2",
            roomTypes: ["bedroom", "lounge"],
          },
        }}
        onSubmit={async () => {}}
      />
    );
  }

  if (view === "notification") {
    const notif = buildPrivacySafeBriefNotification({ isUpdate: false });
    const updatedNotif = buildPrivacySafeBriefNotification({ isUpdate: true });
    return (
      <div className="min-h-screen bg-[#F4F7F9] p-4 sm:p-8 flex justify-center">
        <div className="w-full max-w-md space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="bg-[#0E4A6B] px-4 py-3 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-[#F5C400]" />
                <h1 className="text-headline font-semibold text-white">Notifications</h1>
              </div>
              <span className="rounded-md bg-[#F5C400] px-2 py-0.5 text-caption font-semibold text-[#1E293B]">
                2 unread
              </span>
            </div>

            <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-caption font-semibold text-slate-600">
              Jobs
            </div>

            <div className="divide-y divide-slate-100">
              {[
                { id: "n1", ...notif, time: "Just now", unread: true },
                { id: "n2", ...updatedNotif, time: "18:00 SAST", unread: true },
              ].map((item) => (
                <div
                  key={item.id}
                  data-testid={`notif-item-${item.id}`}
                  className="flex items-start gap-3 px-4 py-3.5 bg-[#0E4A6B]/[0.04] hover:bg-[#0E4A6B]/[0.08] transition-colors cursor-pointer"
                >
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0E4A6B]/10 text-[#0E4A6B]">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-body font-semibold text-[#0F172A] truncate">{item.title}</p>
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[#F5C400]" aria-label="Unread" />
                    </div>
                    <p className="text-caption text-[#475569]">{item.body}</p>
                    <p className="text-caption text-slate-400">{item.time}</p>
                  </div>
                  <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-slate-400" />
                </div>
              ))}
            </div>
          </div>

          <p className="text-center text-caption text-slate-500">
            Privacy check: no client name, phone number or street address appears in notification previews.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F7F9] px-3 py-5 sm:px-6">
      <div className="mx-auto max-w-2xl">
        <PreVisitSalesBriefCard
          brief={view === "rich" ? RICH_BRIEF : LOW_INFO_BRIEF}
          quoteHref="/admin/quotes"
        />
      </div>
    </div>
  );
}
