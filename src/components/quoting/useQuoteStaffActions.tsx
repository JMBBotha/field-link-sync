import { assertQuotePriced } from "@/lib/quoteSend";
import { useState } from "react";
import { doneMessage } from "@/lib/doneToast";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useRole } from "@/hooks/useRole";
import { useToast } from "@/hooks/use-toast";
import { useLaneStaff } from "@/hooks/useLaneStaff";
import { ToastAction } from "@/components/ui/toast";
import { useUndoAction } from "@/components/shared/StatusUndo";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import type { RowMenuItem } from "@/components/shared/RowMenu";
import {
  canMarkQuote, canChangeSalesperson, snapshotOf, buildAcceptPatch, buildDeclinePatch,
  buildSalespersonPatch, buildLogRow, groupSalespersonPlan, type StatusLogRow,
} from "@/lib/quoteStaffActions";

export type StaffQuote = {
  id: string; company_id: string; status: string | null; quote_number?: string | null;
  accepted_at?: string | null; accepted_by?: string | null; declined_at?: string | null;
  sales_engineer_id?: string | null; created_by?: string | null; owner_id?: string | null;
  customer_id?: string | null; customer_name?: string | null; customers?: { name?: string | null } | null;
  option_group_id?: string | null;
};

type Pending = { kind: "accept" | "decline"; quote: StaffQuote } | null;

/** Menu items + dialogs for staff quote actions. Render `dialogs` once per screen. */
export function useQuoteStaffActions(onChanged?: () => void, beforeAccept?: () => boolean | Promise<boolean>) {
  const { user } = useAuth();
  const { roles } = useRole();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { salesStaff } = useLaneStaff();
  const [pending, setPending] = useState<Pending>(null);
  const [salesFor, setSalesFor] = useState<StaffQuote | null>(null);
  const [salesPick, setSalesPick] = useState<string>("");
  const [groupAsk, setGroupAsk] = useState<{ quote: StaffQuote; next: string; numbers: string[] } | null>(null);
  const userId = user?.id ?? null;
  const undo = useUndoAction();

  const { data: me } = useQuery({
    queryKey: ["quote-staff-me", userId],
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await (supabase.from("profiles") as any).select("full_name, dispatch_role").eq("id", userId).maybeSingle();
      return { name: (data?.full_name as string) || user?.email || "staff", dispatchRole: (data?.dispatch_role as string) ?? null };
    },
  });
  const access = { userId, roles: roles as string[], dispatchRole: me?.dispatchRole ?? null };

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["quotes"] });
    qc.invalidateQueries({ queryKey: ["quote-document"] });
    onChanged?.();
  };

  // No page-level check (pipeline boards): a quote with a missing price can't be marked accepted.
  const pricedOrToast = async (id: string) => {
    try { await assertQuotePriced(id); return true; } catch (e: any) { toast({ title: "Price missing", description: e.message, variant: "destructive" }); return false; }
  };
  const write = async (q: StaffQuote, patch: Record<string, unknown>, log: StatusLogRow) => {
    const { error } = await (supabase.from("quotes") as any).update(patch).eq("id", q.id);
    if (error) throw error;
    await (supabase.from("status_change_log") as any).insert(log); // audit; never blocks the change
  };

  const runStatus = async (kind: "accept" | "decline", q: StaffQuote) => {
    if (!userId) return;
    const prev = snapshotOf(q);
    const patch = kind === "accept" ? buildAcceptPatch(me?.name || "staff") : buildDeclinePatch();
    try {
      await write(q, patch, buildLogRow(q, "status", prev.status, patch.status, userId));
      refresh();
      const entry = undo.record({
        entity_type: "quote", entity_id: q.id, field: "status", old_value: prev.status, new_value: patch.status,
        extra_restore: { accepted_at: prev.accepted_at, accepted_by: prev.accepted_by, declined_at: prev.declined_at },
        label: q.quote_number || "Quote", company_id: q.company_id,
      });
      toast({
        title: doneMessage(`Quote ${q.quote_number || ""} ${kind === "accept" ? "accepted" : "declined"}`.replace("  ", " ")),
        description: kind === "accept" ? "Deposit invoice is created automatically." : undefined,
        action: undo.action(entry),
      });
    } catch (e: any) {
      toast({ title: "Could not update quote", description: e.message, variant: "destructive" });
    }
  };

  const runGroupSalesperson = async (q: StaffQuote, next: string) => {
    if (!userId) return;
    const prev = q.sales_engineer_id ?? null;
    const { error } = await (supabase.rpc as any)("set_quote_group_salesperson", { p_quote: q.id, p_user: next });
    if (error) throw error;
    refresh();
    const name = salesStaff.find((s) => s.id === next)?.full_name || "new salesperson";
    toast({
      title: `Salesperson on every option: ${name}`,
      action: prev ? (
        <ToastAction altText="Undo" onClick={async () => {
          try {
            const { error: undoError } = await (supabase.rpc as any)("set_quote_group_salesperson", { p_quote: q.id, p_user: prev });
            if (undoError) throw undoError;
            refresh();
            toast({ title: "Undone" });
          } catch (e: any) { toast({ title: "Undo failed", description: e.message, variant: "destructive" }); }
        }}>Undo</ToastAction>
      ) : undefined,
    });
  };

  const startSalesperson = async (q: StaffQuote, next: string) => {
    if (q.option_group_id) {
      const { data, error } = await (supabase.from("quotes") as any)
        .select("id, quote_number")
        .eq("option_group_id", q.option_group_id)
        .eq("company_id", q.company_id)
        .is("archived_at", null);
      if (error) { toast({ title: "Could not change salesperson", description: error.message, variant: "destructive" }); return; }
      const plan = groupSalespersonPlan(q, (data || []) as { id: string; quote_number: string | null }[]);
      if (plan) { setGroupAsk({ quote: q, next, numbers: plan.numbers }); return; }
    }
    await runSalesperson(q, next);
  };

  const runSalesperson = async (q: StaffQuote, next: string) => {
    if (!userId) return;
    const prev = q.sales_engineer_id ?? null;
    if (prev === next) return;
    try {
      await write(q, buildSalespersonPatch(next), buildLogRow(q, "sales_engineer_id", prev, next, userId));
      refresh();
      const name = salesStaff.find((s) => s.id === next)?.full_name || "new salesperson";
      toast({
        title: `Salesperson: ${name}`,
        action: (
          <ToastAction altText="Undo" onClick={async () => {
            try { await write(q, buildSalespersonPatch(prev), buildLogRow(q, "sales_engineer_id", next, prev, userId)); refresh(); toast({ title: "Undone" }); }
            catch (e: any) { toast({ title: "Undo failed", description: e.message, variant: "destructive" }); }
          }}>Undo</ToastAction>
        ),
      });
    } catch (e: any) {
      toast({ title: "Could not change salesperson", description: e.message, variant: "destructive" });
    }
  };

  const itemsFor = (q: StaffQuote): RowMenuItem[] => {
    const canMark = !!me && canMarkQuote(access, q);
    const s = String(q.status || "").toLowerCase();
    return [
      { label: "Mark accepted", hidden: !canMark || s === "accepted", onSelect: async () => { if (beforeAccept ? await beforeAccept() : await pricedOrToast(q.id)) setPending({ kind: "accept", quote: q }); }, separatorBefore: true },
      { label: "Mark declined", hidden: !canMark || s === "declined", onSelect: () => setPending({ kind: "decline", quote: q }) },
      { label: "Change salesperson…", hidden: !me || !canChangeSalesperson(access), onSelect: () => { setSalesPick(q.sales_engineer_id || ""); setSalesFor(q); } },
    ];
  };

  const pq = pending?.kind === "accept" ? pending.quote : null;
  const { data: sib } = useQuery({
    queryKey: ["accept-siblings", pq?.id, pq?.customer_id],
    enabled: !!pq?.customer_id,
    queryFn: async () => {
      const { data } = await (supabase.from("quotes") as any).select("id, quote_number, option_group_id")
        .eq("customer_id", pq!.customer_id).eq("status", "accepted").neq("id", pq!.id).is("archived_at", null).limit(5);
      return (data || []) as { id: string; quote_number: string | null; option_group_id: string | null }[];
    },
  });
  const who = pq ? (pq.customers?.name || pq.customer_name || "this client") : "";
  const dialogs = (
    <>
      <AlertDialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pending?.kind === "accept" ? `Mark ${pending.quote.quote_number || "this quote"} accepted for ${who}?` : "Mark this quote declined?"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                {pending?.kind === "accept" ? (<>
                  <p>Use this when the client accepted by phone or email. No client signature is recorded.</p>
                  <p className="font-medium">A deposit invoice is created automatically and queued to email the client.</p>
                  {!!sib?.length && (
                    <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-900 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-100">
                      {who} already has an accepted quote: {sib.map((x) => x.quote_number).join(", ")}.
                      {sib.some((x) => x.option_group_id && x.option_group_id === pending.quote.option_group_id)
                        ? " They are linked options, so the other one is set aside as not chosen." : " Check this isn't the wrong quote."}
                    </p>)}
                </>) : <p>Use this when the client declined by phone or email.</p>}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const p = pending; setPending(null); if (p) void runStatus(p.kind, p.quote); }}>
              {pending?.kind === "accept" ? "Mark accepted" : "Mark declined"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!salesFor} onOpenChange={(o) => !o && setSalesFor(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Change salesperson</DialogTitle></DialogHeader>
          <Select value={salesPick} onValueChange={setSalesPick}>
            <SelectTrigger><SelectValue placeholder="Pick a salesperson" /></SelectTrigger>
            <SelectContent>
              {salesStaff.map((s) => <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>)}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSalesFor(null)}>Cancel</Button>
            <Button disabled={!salesPick} onClick={() => { const q = salesFor; const next = salesPick; setSalesFor(null); if (q && next) void startSalesperson(q, next); }}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!groupAsk} onOpenChange={(o) => !o && setGroupAsk(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change the salesperson on every option?</AlertDialogTitle>
            <AlertDialogDescription>
              {groupAsk ? `${groupAsk.numbers.join(", ")} are one option group. All ${groupAsk.numbers.length} quotes get this salesperson.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              const ask = groupAsk;
              setGroupAsk(null);
              if (!ask) return;
              void runGroupSalesperson(ask.quote, ask.next).catch((e: any) => toast({ title: "Could not change salesperson", description: e.message, variant: "destructive" }));
            }}>Change all options</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  return { itemsFor, dialogs };
}
