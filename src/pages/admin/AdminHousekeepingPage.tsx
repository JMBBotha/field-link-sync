import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useUserCompanyId } from "@/hooks/useUserCompanyId";
import { loadHousekeeping } from "@/lib/housekeepingLoad";
import { formatRand } from "@/utils/formatRand";
import { Button } from "@/components/ui/button";

const FIX: Record<string, { label: string; to: string }> = {
  paid_no_job: { label: "Review paid-in-full steps", to: "/admin/quotes" },
  deposit_no_job: { label: "Open quotes", to: "/admin/quotes" },
  past_scheduled: { label: "Open jobs", to: "/admin/jobs" },
  completed_unpaid: { label: "Open invoices", to: "/admin/invoices" },
  old_drafts: { label: "Open invoices", to: "/admin/invoices" },
  unlinked_docs: { label: "Unlinked supplier docs", to: "/admin/supplier-docs?filter=unlinked" },
  dup_or_missing_docs: { label: "Supplier docs", to: "/admin/supplier-docs?filter=issues" },
  docs_to_follow: { label: "Supplier docs", to: "/admin/supplier-docs" },
  house_invoice_mismatch: { label: "Projects", to: "/admin/projects" },
  paid_orphan_invoice: { label: "Open invoices", to: "/admin/invoices" },
  unallocated_bank: { label: "Open Bank", to: "/admin/bank" },
};

export default function AdminHousekeepingPage() {
  const { companyId } = useUserCompanyId();
  const { data, isLoading } = useQuery({
    queryKey: ["admin-housekeeping", companyId],
    enabled: !!companyId,
    queryFn: () => loadHousekeeping(companyId!),
  });
  const summary = data?.summary;
  const trend = data?.trend || [];

  return (
    <div className="max-w-3xl mx-auto p-4 space-y-4" data-testid="housekeeping-page">
      <div>
        <h1 className="text-xl font-semibold">No Open Holes</h1>
        <p className="text-sm text-muted-foreground">Housekeeping for this company only. Counts refresh from live records.</p>
      </div>
      <div className="rounded-2xl border p-4" data-testid="housekeeping-total">
        <div className="text-sm text-muted-foreground">Open holes</div>
        <div className="text-3xl font-semibold">{isLoading ? "…" : summary?.totalOpen ?? 0}</div>
      </div>
      <div className="rounded-2xl border p-3 h-48" data-testid="housekeeping-trend">
        <div className="text-sm font-medium mb-2">Open holes over time</div>
        <ResponsiveContainer width="100%" height="85%">
          <LineChart data={trend}>
            <XAxis dataKey="date" tick={{ fontSize: 11 }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
            <Tooltip />
            <Line type="monotone" dataKey="total" stroke="#3D9BEB" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {(summary?.buckets || []).map((b) => (
        <section key={b.key} className="rounded-2xl border p-3 space-y-2" data-testid={`hole-${b.key}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-medium text-sm">{b.label}</div>
              <div className="text-xs text-muted-foreground">{b.count} open{b.amount ? ` · ${formatRand(b.amount)}` : ""}</div>
            </div>
            {FIX[b.key] && <Button asChild size="sm" variant="outline"><Link to={FIX[b.key].to}>{FIX[b.key].label}</Link></Button>}
          </div>
          {b.items.slice(0, 8).map((item) => (
            <Link key={item.id} to={item.href} className="flex justify-between gap-2 text-sm hover:underline">
              <span className="truncate">{item.title}{item.detail ? ` · ${item.detail}` : ""}{item.ageDays ? ` · ${item.ageDays}d` : ""}</span>
              {item.amount ? <span className="shrink-0">{formatRand(item.amount)}</span> : null}
            </Link>
          ))}
          {!b.count && <p className="text-xs text-muted-foreground">None right now.</p>}
        </section>
      ))}
    </div>
  );
}
