import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatWhen } from "@/lib/superAdmin";
import { volumeLabel, type ContractorApplicationRow } from "@/lib/contractorApplication";

const STATUS_TONE: Record<string, "secondary" | "destructive" | "outline"> = {
  pending: "secondary",
  reviewed: "outline",
  approved: "secondary",
  declined: "destructive",
};

export default function ContractorApplicationsPanel({
  rows,
  busy,
  onStatus,
}: {
  rows: ContractorApplicationRow[];
  busy: string | null;
  onStatus: (row: ContractorApplicationRow, status: "reviewed" | "approved" | "declined" | "pending") => void;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="contractor-applications-empty">
        No contractor applications yet.
      </p>
    );
  }

  return (
    <div className="space-y-3" data-testid="contractor-applications">
      <p className="rounded-md bg-[#F4F5F7] px-3 py-2 text-xs text-[#2B3138] dark:bg-white/5 dark:text-white/80">
        Applications stay pending until you review them. Approving records the review only — it does not create a company or open access.
      </p>
      {rows.map((row) => (
        <article key={row.id} className="rounded-xl border bg-white p-4 shadow-sm dark:bg-[#0F2A44]" data-testid="contractor-application-row">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-semibold">{row.company_name}</p>
              <p className="text-sm">{row.full_name} · {row.mobile} · {row.email}</p>
              <p className="mt-1 text-xs text-muted-foreground">{formatWhen(row.created_at, "—")}</p>
            </div>
            <Badge variant={STATUS_TONE[row.status] ?? "outline"}>{row.status}</Badge>
          </div>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted-foreground">Province / metro</dt>
              <dd>{row.service_areas}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Monthly volume</dt>
              <dd>{volumeLabel(row.monthly_volume)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Bottleneck</dt>
              <dd>{row.bottleneck}</dd>
            </div>
          </dl>
          <div className="mt-3 flex flex-wrap gap-1">
            <Button size="sm" variant="outline" disabled={busy !== null || row.status === "reviewed"} onClick={() => onStatus(row, "reviewed")}>
              Mark reviewed
            </Button>
            <Button size="sm" variant="outline" disabled={busy !== null || row.status === "approved"} onClick={() => onStatus(row, "approved")}>
              Approve
            </Button>
            <Button size="sm" variant="outline" disabled={busy !== null || row.status === "declined"} onClick={() => onStatus(row, "declined")}>
              Decline
            </Button>
            {row.status !== "pending" ? (
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => onStatus(row, "pending")}>
                Return to pending
              </Button>
            ) : null}
          </div>
        </article>
      ))}
    </div>
  );
}
