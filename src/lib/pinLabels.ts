import type { Pin } from "@/lib/pins";

/**
 * Labels for pinned items, read from rows already on screen (the React Query cache). No extra query and nothing stored.
 * Jobs show their title (never the client's name); clients show their name only inside the signed-in app.
 */
type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);

function collect(data: unknown, want: Set<string>, out: Map<string, Row[]>, depth = 0): void {
  if (depth > 3 || data == null) return;
  if (Array.isArray(data)) { for (const v of data) collect(v, want, out, depth + 1); return; }
  if (!isRow(data)) return;
  const id = typeof data.id === "string" ? data.id : null;
  if (id && want.has(id)) out.set(id, [...(out.get(id) || []), data]);
  for (const v of Object.values(data)) if (Array.isArray(v) || isRow(v)) collect(v, want, out, depth + 1);
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function pinLabel(pin: Pin, rows: Row[] = []): string {
  if (pin.kind === "job") {
    for (const r of rows) {
      if (!("scheduled_for" in r) && !("job_type" in r)) continue;
      const t = str(r.title) || str(r.job_type)?.replace(/_/g, " ");
      if (t) return t.length > 28 ? t.slice(0, 27) + "…" : t;
    }
    return "Pinned job";
  }
  for (const r of rows) {
    if ("quote_number" in r || "invoice_number" in r || "scheduled_for" in r) continue;
    const n = str(r.company_name) || str(r.name);
    if (n) return n.length > 28 ? n.slice(0, 27) + "…" : n;
  }
  return "Pinned client";
}

export function pinLabelsFrom(datas: unknown[], pins: Pin[]): Record<string, string> {
  const want = new Set(pins.map((p) => p.id));
  const found = new Map<string, Row[]>();
  if (want.size) for (const d of datas) collect(d, want, found);
  return Object.fromEntries(pins.map((p) => [`${p.kind}:${p.id}`, pinLabel(p, found.get(p.id))]));
}
