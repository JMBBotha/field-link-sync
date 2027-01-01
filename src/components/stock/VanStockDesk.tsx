import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { sb } from "@/components/supplierDocs/api";
import {
  groupByCategory,
  itemDetailLine,
  topUpCount,
  transferError,
  unitLabel,
  type VanBoard,
  type VanLine,
  type WarehouseLine,
} from "@/lib/vanStock";

type Tab = "warehouse" | "vans" | "topup";

const emptyBoard: VanBoard = { warehouse: null, vans: [], warehouse_lines: [], van_lines: [], top_up: [], techs: [] };

export function VanStockDesk({
  companyId,
  startTab = "vans",
  fixture,
}: {
  companyId: string | null | undefined;
  startTab?: Tab;
  /** Screenshot harness only. Live screens leave this unset. */
  fixture?: VanBoard;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>(startTab);
  const [vanId, setVanId] = useState<string>("");
  const [move, setMove] = useState<VanLine | null>(null);
  const [qty, setQty] = useState("");
  const [parEdit, setParEdit] = useState<Record<string, string>>({});

  const board = useQuery({
    queryKey: ["van-stock-board", companyId],
    enabled: !!companyId && !fixture,
    queryFn: async () => {
      const { data, error } = await sb.rpc("stock_van_board", { p_company: companyId });
      if (error) throw error;
      return (data ?? emptyBoard) as VanBoard;
    },
  });
  const data = fixture ?? board.data ?? emptyBoard;
  const vans = data.vans || [];
  const activeVan = vanId || vans[0]?.id || "";
  const vanLines = (data.van_lines || []).filter((l) => l.location_id === activeVan);
  const top = useMemo(() => data.top_up || [], [data.top_up]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["van-stock-board", companyId] });

  const transfer = useMutation({
    mutationFn: async () => {
      if (!move) return;
      const n = Number(qty);
      const problem = transferError(n, Number(move.warehouse_qty ?? 0), move.stock_unit);
      if (problem) throw new Error(problem);
      if (fixture) return;
      const { error } = await sb.rpc("stock_transfer_to_van", {
        p_van: move.location_id,
        p_lines: [{ stock_item_id: move.stock_item_id, item_label: move.item_label, stock_unit: move.stock_unit, qty: n }],
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: "Moved from warehouse", description: move ? `${move.item_label} is now on ${move.location_name}.` : undefined });
      setMove(null);
      setQty("");
      if (!fixture) refresh();
    },
    onError: (err: Error) => toast({ title: "Not moved", description: err.message, variant: "destructive" }),
  });

  const savePar = async (line: VanLine) => {
    const raw = parEdit[`${line.location_id}:${line.item_label}`];
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return toast({ title: "Par not saved", description: "Enter zero or more.", variant: "destructive" });
    if (fixture) {
      toast({ title: "Par saved" });
      return;
    }
    const { error } = await sb.rpc("stock_save_par", {
      p_location: line.location_id,
      p_label: line.item_label,
      p_qty: n,
      p_unit: line.stock_unit,
      p_item: line.stock_item_id,
    });
    if (error) return toast({ title: "Par not saved", description: error.message, variant: "destructive" });
    toast({ title: "Par saved" });
    refresh();
  };

  const assign = async (profileId: string) => {
    if (!activeVan || fixture) return;
    const { error } = await sb.rpc("stock_assign_van_tech", { p_van: activeVan, p_profile: profileId || null });
    if (error) return toast({ title: "Technician not saved", description: error.message, variant: "destructive" });
    toast({ title: profileId ? "Technician assigned to this van" : "Van has no assigned technician" });
    refresh();
  };

  const openMove = (line: VanLine) => {
    setMove(line);
    setQty(String(line.short || ""));
  };

  const missing = !fixture && board.error;
  const loading = !fixture && board.isLoading;

  const tabs = useMemo(() => ([
    ["warehouse", "Warehouse"],
    ["vans", "Van levels"],
    ["topup", `Top-up${topUpCount(top) ? ` · ${topUpCount(top)}` : ""}`],
  ] as const), [top]);

  return (
    <section className="space-y-3" data-testid="van-stock-desk">
      <div>
        <h2 className="text-lg font-semibold">Van stock</h2>
        <p className="text-xs text-muted-foreground">
          Each van is a stock place. Moving stock from {data.warehouse?.name || "the warehouse"} to a van does not change the company total.
          Count the warehouse and both vans before you trust these quantities.
        </p>
      </div>
      {missing ? (
        <p className="text-sm text-muted-foreground" data-testid="van-stock-missing">Van stock is not on the database yet. Apply the van-stock migration, then count the warehouse and both vans.</p>
      ) : loading ? (
        <p className="text-sm text-muted-foreground">Loading van stock…</p>
      ) : !data.warehouse && vans.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="van-stock-unset">Van stock is set up for Massair CT only.</p>
      ) : (
        <>
          <nav className="flex gap-1 overflow-x-auto rounded-xl border p-1" role="tablist">
            {tabs.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                data-testid={`van-tab-${key}`}
                onClick={() => setTab(key)}
                className={`h-10 flex-1 shrink-0 rounded-lg px-3 text-sm font-semibold ${tab === key ? "bg-[#136386] text-white" : "text-muted-foreground"}`}
              >
                {label}
              </button>
            ))}
          </nav>

          {tab === "warehouse" && (
            <div className="space-y-2" data-testid="van-warehouse">
              <h3 className="font-medium">{data.warehouse?.name || "Warehouse"}</h3>
              {(data.warehouse_lines || []).length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing counted into the warehouse yet. Existing materials with no van still sit here.</p>
              ) : groupByCategory(data.warehouse_lines || []).map((group) => (
                <div key={group.category} className="space-y-2">
                  <h4 className="text-sm font-semibold" data-testid={`van-cat-${group.category}`}>{group.category}</h4>
                  {group.rows.map((line: WarehouseLine) => (
                    <div key={line.stock_item_id} className="flex items-start justify-between gap-3 rounded-xl border p-3 text-sm">
                      <span>
                        <span className="block font-medium">{line.item_label}</span>
                        <span className="block text-xs text-foreground">{itemDetailLine(line)}</span>
                      </span>
                      <span className="shrink-0 font-semibold">{unitLabel(line.stock_unit, Number(line.qty))}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {tab === "vans" && (
            <div className="space-y-3" data-testid="van-levels">
              <div className="flex flex-wrap gap-2">
                {vans.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    data-testid={`van-pick-${v.name.replace(/\s+/g, "-").toLowerCase()}`}
                    onClick={() => setVanId(v.id)}
                    className={`h-10 rounded-full px-4 text-sm font-semibold ${activeVan === v.id ? "bg-[#136386] text-white" : "border"}`}
                  >
                    {v.name}
                  </button>
                ))}
              </div>
              {vans.find((v) => v.id === activeVan) && (
                <label className="block text-sm">
                  Assigned technician (optional)
                  <select
                    aria-label="Assigned technician"
                    className="mt-1 h-10 w-full rounded-md border bg-background px-2"
                    value={vans.find((v) => v.id === activeVan)?.assigned_profile_id || ""}
                    onChange={(e) => assign(e.target.value)}
                  >
                    <option value="">No technician assigned</option>
                    {(data.techs || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </label>
              )}
              {groupByCategory(vanLines).map((group) => (
                <div key={group.category} className="space-y-2">
                  <h4 className="text-sm font-semibold" data-testid={`van-cat-${group.category}`}>{group.category}</h4>
                  {group.rows.map((line) => (
                <div key={`${line.location_id}:${line.item_label}`} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[1.3fr_.7fr_.8fr_auto_9.5rem] sm:items-center">
                  <div>
                    <div className="text-sm font-medium">{line.item_label}</div>
                    <div className="text-xs text-foreground">{itemDetailLine(line)}</div>
                  </div>
                  <div>
                    <div className="text-xs font-medium text-foreground">On van</div>
                    <div className="text-sm font-semibold">{unitLabel(line.stock_unit, Number(line.qty))}</div>
                  </div>
                  <label className="text-xs font-medium text-foreground">
                    Par
                    <Input
                      aria-label={`Par ${line.item_label}`}
                      inputMode="decimal"
                      className="mt-1 text-foreground"
                      value={parEdit[`${line.location_id}:${line.item_label}`] ?? String(line.par_qty)}
                      onChange={(e) => setParEdit((s) => ({ ...s, [`${line.location_id}:${line.item_label}`]: e.target.value }))}
                    />
                  </label>
                  <Button size="sm" variant="outline" onClick={() => savePar(line)}>Save par</Button>
                  {Number(line.short) > 0 ? (
                    <Button size="sm" data-testid="move-from-warehouse" onClick={() => openMove({ ...line, warehouse_qty: line.warehouse_qty ?? data.warehouse_lines.find((w) => w.stock_item_id === line.stock_item_id)?.qty ?? 0 })}>
                      Move from warehouse
                    </Button>
                  ) : <span className="hidden sm:block" />}
                </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {tab === "topup" && (
            <div className="space-y-2" data-testid="van-topup">
              {top.length === 0 ? (
                <p className="text-sm text-muted-foreground">Both vans are at par.</p>
              ) : groupByCategory(top).map((group) => (
                <div key={group.category} className="space-y-2">
                  <h4 className="text-sm font-semibold">{group.category}</h4>
                  {group.rows.map((line) => (
                <div key={`${line.location_id}:${line.item_label}`} className="flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{line.location_name} · {line.item_label}</div>
                    <div className="text-xs text-foreground">{itemDetailLine(line)}</div>
                    <div className="text-xs text-muted-foreground">
                      <span className="whitespace-nowrap">On van {unitLabel(line.stock_unit, Number(line.qty))}</span>
                      {" · "}
                      <span className="whitespace-nowrap">par {unitLabel(line.stock_unit, Number(line.par_qty))}</span>
                      {" · "}
                      <span className="whitespace-nowrap">short {unitLabel(line.stock_unit, Number(line.short))}</span>
                      {line.warehouse_qty != null ? <>{" · "}<span className="whitespace-nowrap">warehouse {unitLabel(line.stock_unit, Number(line.warehouse_qty))}</span></> : null}
                    </div>
                  </div>
                  <Button data-testid="move-from-warehouse" onClick={() => openMove(line)}>Move from warehouse</Button>
                </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <Dialog open={!!move} onOpenChange={(open) => { if (!open) setMove(null); }}>
        <DialogContent data-testid="van-transfer-dialog">
          <DialogHeader>
            <DialogTitle>Move from warehouse</DialogTitle>
            <DialogDescription>
              {move ? `${move.item_label}${move.spec ? ` · ${move.spec}` : ""}${move.pack_label ? ` · ${move.pack_label}` : ""}${move.supplier_ref ? ` · ${move.supplier_ref}` : ""} onto ${move.location_name}. Warehouse has ${unitLabel(move.stock_unit, Number(move.warehouse_qty ?? 0))}.` : ""}
            </DialogDescription>
          </DialogHeader>
          <label className="text-sm">
            Quantity{move ? ` (${move.stock_unit === "m" ? "metres" : move.stock_unit === "kg" ? "kg" : move.stock_unit})` : ""}
            <Input aria-label="Quantity to move" inputMode="decimal" className="mt-1" value={qty} onChange={(e) => setQty(e.target.value)} />
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMove(null)}>Cancel</Button>
            <Button disabled={transfer.isPending} onClick={() => transfer.mutate()}>{transfer.isPending ? "Moving…" : "Move from warehouse"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
