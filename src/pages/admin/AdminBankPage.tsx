import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, CheckCircle2, EyeOff, Loader2, Search, Undo2, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatRand } from "@/utils/formatRand";
import { parseFnbCsv, summarize, type ParseResult } from "@/lib/fnbCsv";
import { EXPENSE_CATEGORIES } from "@/lib/expenses";
import { parseFnbPdf, PdfPasswordError } from "@/lib/fnbPdf";

type Parsed = Omit<ParseResult, "format"> & { format: ParseResult["format"] | "pdf"; name: string; balanceOk?: boolean; balanceProblems?: string[]; opening?: number | null; closing?: number | null };

interface Line { id: string; txn_date: string; amount: number; allocated_amount?: number | null; description: string | null; reference: string | null; status: "new" | "matched" | "ignored"; matched_payment_id: string | null; matched_expense_id: string | null; matched_credit_invoice_id?: string | null; matched_credit_amount?: number | null; created_record: boolean; account_label: string; note: string | null; unmatched_reason?: string | null }
const allocationNote = (l: Line) => {
  const note = (l.note || "").trim();
  if (!note || note === "fnb_alert") return null;
  return note;
};
interface Sugg { kind: "invoice" | "payment" | "expense"; target: string; label: string | null; who: string | null; amount: number; dt: string | null; score: number }
interface ReviewAlert { id: string; alert_key: string; subject: string | null; reason: string; account_ref: string | null; received_at: string | null }
const lineLeft = (l: Line) => Math.round(((Number(l.amount) || 0) - (Number(l.allocated_amount) || 0)) * 100) / 100;
const KIND_LABEL: Record<Sugg["kind"], string> = { invoice: "Record payment on", payment: "Already recorded payment on", expense: "Existing expense" };
const CHOOSE_CATEGORY = "__choose";

/** FNB CSV / PDF statement import + matching (office only). Suggestions need a click to confirm; a line can only be used once. */
export default function AdminBankPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [pwFile, setPwFile] = useState<{ file: File; wrong: boolean } | null>(null);
  const [pw, setPw] = useState("");
  const [reading, setReading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [filter, setFilter] = useState<"new" | "matched" | "ignored" | "review">("new");
  const [open, setOpen] = useState<string | null>(null);
  const [sugg, setSugg] = useState<Record<string, Sugg[] | "loading">>({});
  const [cat, setCat] = useState<Record<string, string>>({});
  const [vat, setVat] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [retrying, setRetrying] = useState(false);

  const { data: lines = [], isLoading } = useQuery({
    queryKey: ["bank-lines"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("bank_lines" as any) as any).select("*").order("txn_date", { ascending: false }).limit(1000);
      if (error) throw error;
      return (data || []) as Line[];
    },
  });
  const { data: review = [] } = useQuery({
    queryKey: ["fnb-alert-review"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("fnb_alert_review" as any) as any).select("id, alert_key, subject, reason, account_ref, received_at").is("resolved_at", null).order("created_at", { ascending: false }).limit(200);
      if (error) return [] as ReviewAlert[];
      return (data || []) as ReviewAlert[];
    },
  });
  const counts = useMemo(() => ({
    new: lines.filter((l) => l.status === "new").length,
    matched: lines.filter((l) => l.status === "matched").length,
    ignored: lines.filter((l) => l.status === "ignored").length,
    review: review.length,
  }), [lines, review.length]);
  const shown = lines.filter((l) => l.status === filter && (!q.trim() || `${l.description} ${l.reference} ${l.amount}`.toLowerCase().includes(q.trim().toLowerCase())));

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (/\.pdf$/i.test(f.name) || f.type === "application/pdf") return readPdf(f);
    const r = parseFnbCsv(await f.text());
    setParsed({ ...r, name: f.name });
    if (!r.lines.length) toast({ title: "No transactions found", description: "Download the CSV from FNB online banking (transaction history or statement CSV).", variant: "destructive" });
  };
  const readPdf = async (f: File, password?: string) => {
    setReading(true);
    try {
      const r = await parseFnbPdf(await f.arrayBuffer(), password);
      setPwFile(null); setPw("");
      setParsed({ ...r, name: f.name });
      if (!r.lines.length) toast({ title: "No transactions found", description: "This doesn't look like an FNB statement PDF (scanned PDFs can't be read).", variant: "destructive" });
    } catch (e: any) {
      if (e instanceof PdfPasswordError) { setParsed(null); setPwFile({ file: f, wrong: e.wrong }); }
      else toast({ title: "Couldn't read PDF", description: e?.message || String(e), variant: "destructive" });
    } finally { setReading(false); }
  };
  const doImport = async () => {
    if (!parsed?.lines.length || parsed.balanceOk === false) return;
    setImporting(true);
    const { data, error } = await (supabase as any).rpc("import_bank_lines", { p_lines: parsed.lines, p_account: parsed.account || "FNB" });
    setImporting(false);
    if (error) return toast({ title: "Import failed", description: error.message, variant: "destructive" });
    toast({ title: `Imported ${data.inserted} new line${data.inserted === 1 ? "" : "s"}`, description: data.duplicates ? `${data.duplicates} already imported — skipped.` : undefined });
    setParsed(null);
    setFilter("new");
    qc.invalidateQueries({ queryKey: ["bank-lines"] });
  };
  const loadSugg = async (l: Line) => {
    const opening = open !== l.id;
    setOpen(opening ? l.id : null);
    if (!opening) return;
    if (sugg[l.id] && sugg[l.id] !== "loading") return;
    setSugg((s) => ({ ...s, [l.id]: "loading" }));
    const { data, error } = await (supabase as any).rpc("bank_match_suggestions", { p_line: l.id });
    setSugg((s) => ({ ...s, [l.id]: error ? [] : ((data || []) as Sugg[]) }));
  };
  const confirm = async (l: Line, kind: string, target?: string, amount?: number, category?: string) => {
    const chosen = category ?? cat[l.id];
    if (kind === "new_expense" && (!chosen || chosen === CHOOSE_CATEGORY)) {
      return toast({ title: "Choose a category", description: "Pick an expense category, or Loan account / owner's drawings.", variant: "destructive" });
    }
    setBusy(l.id);
    const drawings = chosen === "owner_drawings";
    const { error } = await (supabase as any).rpc("confirm_bank_line", {
      p_line: l.id, p_kind: kind, p_target: target ?? null,
      p_category: chosen || "other",
      p_vat_claimable: drawings ? false : (vat[l.id] ?? false),
      p_note: drawings ? "Loan account / owner's drawings" : null,
      p_amount: amount ?? null,
    });
    setBusy(null);
    if (error) return toast({ title: "Not matched", description: error.message, variant: "destructive" });
    toast({
      title: kind === "ignore" ? "Line ignored" : kind === "payment" ? "Linked to the payment already recorded" : "Matched",
      description: kind === "invoice" ? "Payment recorded on the invoice. Nothing was sent to the client." : kind === "payment" ? "No second payment was created." : undefined,
    });
    setOpen(null);
    setSugg((s) => { const n = { ...s }; delete n[l.id]; return n; });
    qc.invalidateQueries({ queryKey: ["bank-lines"] });
  };
  const undo = async (l: Line) => {
    setBusy(l.id);
    const { error } = await (supabase as any).rpc("unmatch_bank_line", { p_line: l.id });
    setBusy(null);
    if (error) return toast({ title: "Could not undo", description: error.message, variant: "destructive" });
    toast({ title: "Match undone", description: l.created_record ? "The payment/expense it created was cancelled (kept for audit)." : "The existing payment or expense was left in place." });
    qc.invalidateQueries({ queryKey: ["bank-lines"] });
  };
  const retryClear = async () => {
    setRetrying(true);
    const { data, error } = await (supabase as any).rpc("bank_allocate_tick", {});
    setRetrying(false);
    if (error) return toast({ title: "Could not retry matches", description: error.message, variant: "destructive" });
    toast({ title: `Allocated ${data?.allocated ?? 0} clear line${data?.allocated === 1 ? "" : "s"}`, description: "A receipt that matches one payment already recorded is linked. No second payment is created." });
    qc.invalidateQueries({ queryKey: ["bank-lines"] });
  };

  const sum = parsed ? summarize(parsed.lines) : null;
  const overlap = useMemo(() => {
    if (!parsed || !sum?.from || !sum.to) return 0;
    const acct = parsed.account || "FNB";
    return lines.filter((l) => l.account_label === acct && l.txn_date >= sum.from! && l.txn_date <= sum.to!).length;
  }, [parsed, sum?.from, sum?.to, lines]);
  return (
    <div className="v8-scope space-y-4 p-3 md:p-6" data-testid="bank-page">
      <div className="v8-navy flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Bank (FNB CSV / PDF)</h1>
        <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border bg-card px-3 py-2 text-sm font-medium hover:bg-muted">
          {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Upload CSV or PDF
          <input type="file" accept=".csv,text/csv,.pdf,application/pdf" className="hidden" data-testid="bank-file" onChange={(e) => { onFile(e.target.files?.[0]); e.currentTarget.value = ""; }} />
        </label>
      </div>
      {pwFile && (
        <Card data-testid="bank-pdf-password"><CardContent className="space-y-2 p-3 text-sm">
          <div className="font-medium">{pwFile.file.name} is password-protected</div>
          {pwFile.wrong && <div className="text-xs text-destructive">That password didn't work. Try again.</div>}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); readPdf(pwFile.file, pw); }}>
            <Input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} placeholder="PDF password" className="h-9 max-w-xs" data-testid="bank-pdf-password-input" />
            <Button size="sm" type="submit" disabled={!pw || reading}>Open</Button>
            <Button size="sm" type="button" variant="outline" onClick={() => { setPwFile(null); setPw(""); }}>Cancel</Button>
          </form>
          <div className="text-xs text-muted-foreground">The password is only used in your browser to open the file. It isn't saved.</div>
        </CardContent></Card>
      )}
      {parsed && sum && (
        <Card data-testid="bank-preview"><CardContent className="space-y-2 p-3 text-sm">
          <div className="font-medium">{parsed.name}{parsed.account ? ` · ${parsed.account}` : ""}</div>
          <div className="text-muted-foreground">{sum.count} transactions {sum.from ? `· ${sum.from} to ${sum.to}` : ""} · in {formatRand(sum.moneyIn)} · out {formatRand(sum.moneyOut)}{parsed.skipped ? ` · ${parsed.skipped} non-transaction rows skipped` : ""}</div>
          {parsed.format === "pdf" && (parsed.balanceOk ? (
            <div className="flex items-center gap-1 text-xs font-medium text-green-700 dark:text-green-400" data-testid="bank-balance-ok"><CheckCircle2 className="h-4 w-4" /> Balances check out: opening {formatRand(parsed.opening ?? 0)} → closing {formatRand(parsed.closing ?? 0)}, every line adds up</div>
          ) : (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive" data-testid="bank-balance-fail">
              <div className="flex items-center gap-1 font-medium"><AlertTriangle className="h-4 w-4" /> Balances don't add up, so this statement can't be imported. Please use the CSV instead.</div>
              <ul className="ml-5 list-disc">{(parsed.balanceProblems || []).map((p) => <li key={p}>{p}</li>)}</ul>
            </div>
          ))}
          {overlap > 0 && (
            <div className="flex items-start gap-1 rounded-md border border-amber-400/50 bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300" data-testid="bank-overlap">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {overlap} line{overlap === 1 ? " is" : "s are"} already imported for {parsed.account || "FNB"} between {sum.from} and {sum.to}. Exact repeats are skipped, but a CSV and a PDF can word the same transaction differently, so check for doubles after importing.
            </div>
          )}
          <div className="text-xs text-muted-foreground">Lines already imported are skipped automatically (same date, amount and reference).</div>
          <div className="flex gap-2">
            <Button size="sm" onClick={doImport} disabled={importing || !sum.count || parsed.balanceOk === false} data-testid="bank-import">{importing && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Import {sum.count}</Button>
            <Button size="sm" variant="outline" onClick={() => setParsed(null)}>Cancel</Button>
          </div>
        </CardContent></Card>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(["new", "matched", "ignored", "review"] as const).map((f) => (
          <Button key={f} size="sm" variant={filter === f ? "default" : "outline"} onClick={() => setFilter(f)} data-testid={`bank-filter-${f}`}>
            {f === "new" ? "Unallocated" : f === "matched" ? "Matched" : f === "ignored" ? "Ignored" : "Could not read"} ({counts[f]})
          </Button>
        ))}
        <div className="relative min-w-[160px] flex-1"><Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="h-9 pl-8" /></div>
      </div>
      {filter === "new" && counts.new > 0 && (
        <Button size="sm" variant="outline" className="w-full sm:w-auto" onClick={retryClear} disabled={retrying} data-testid="bank-retry-clear">
          {retrying && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
          Try clear matches
        </Button>
      )}
      {filter === "review" ? (
        <Card data-testid="bank-review-list"><CardContent className="p-0">
          <ul className="divide-y">
            {review.filter((r) => !q.trim() || `${r.subject} ${r.reason} ${r.account_ref}`.toLowerCase().includes(q.trim().toLowerCase())).map((r) => (
              <li key={r.id} className="space-y-1 p-3 text-sm" data-testid="bank-review-alert">
                <div className="font-medium">{r.subject || "FNB alert"}</div>
                <div className="text-xs text-muted-foreground">{r.received_at ? r.received_at.slice(0, 10) : ""}{r.account_ref ? ` · a/c..${r.account_ref}` : ""}</div>
                <div className="text-xs text-amber-700 dark:text-amber-300">{r.reason}</div>
              </li>
            ))}
            {review.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">No FNB alerts waiting to be read. An alert the parser cannot read stays here instead of being dropped.</li>}
          </ul>
        </CardContent></Card>
      ) : (
      <Card><CardContent className="p-0">
        {isLoading ? <div className="p-6 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div> : (
          <ul className="divide-y">
            {shown.map((l) => {
              const s = sugg[l.id];
              const chosen = cat[l.id] || CHOOSE_CATEGORY;
              return (
                <li key={l.id} className="space-y-2 p-3 text-sm" data-testid="bank-line">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{l.description || "—"}</div>
                      <div className="truncate text-xs text-muted-foreground">{l.txn_date}{l.reference ? ` · ${l.reference}` : ""} · {l.account_label}</div>
                      {l.status === "new" && l.unmatched_reason && <div className="text-xs text-amber-700 dark:text-amber-300" data-testid="bank-unmatched-reason">{l.unmatched_reason}</div>}
                      {l.status === "matched" && allocationNote(l) && <div className="text-xs text-muted-foreground" data-testid="bank-allocation-note">{allocationNote(l)}</div>}
                    </div>
                    <div className={`whitespace-nowrap font-semibold ${l.amount > 0 ? "text-emerald-600 dark:text-emerald-300" : ""}`}>{l.amount > 0 ? "+" : "−"}{formatRand(Math.abs(Number(l.amount)))}{l.amount > 0 && lineLeft(l) + 0.005 < Number(l.amount) ? ` · ${formatRand(lineLeft(l))} left` : ""}</div>
                  </div>
                  {l.status === "new" ? (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" className="min-h-11 flex-1 sm:flex-none" onClick={() => loadSugg(l)} data-testid="bank-suggest">{open === l.id ? "Close" : "Allocate"}</Button>
                      <Button size="sm" variant="ghost" className="min-h-11" onClick={() => confirm(l, "ignore")} disabled={busy === l.id}><EyeOff className="mr-1 h-4 w-4" />Ignore</Button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{l.status === "ignored" ? "Ignored" : l.matched_payment_id ? (l.created_record ? "Payment recorded" : l.matched_credit_invoice_id ? "Linked to payment and credit" : "Linked to payment") : l.created_record ? "Expense created" : "Linked to expense"}</Badge>
                      <Button size="sm" variant="ghost" onClick={() => undo(l)} disabled={busy === l.id}><Undo2 className="mr-1 h-4 w-4" />Undo</Button>
                    </div>
                  )}
                  {open === l.id && l.status === "new" && (
                    <div className="space-y-3 rounded-md border bg-muted/30 p-3" data-testid="bank-suggestions">
                      {s === "loading" && <Loader2 className="h-4 w-4 animate-spin" />}
                      {Array.isArray(s) && s.length === 0 && <p className="text-xs text-muted-foreground">No matching {l.amount > 0 ? "invoice or payment already recorded" : "expense"} (same amount, ref or date ±5 days).</p>}
                      {Array.isArray(s) && s.map((c) => (
                        <div key={c.kind + c.target} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" data-testid="bank-suggestion">
                          <div className="min-w-0 flex-1 text-xs"><span className="text-muted-foreground">{KIND_LABEL[c.kind]}</span> <span className="font-medium">{c.label}</span>{c.who ? ` · ${c.who}` : ""} · {formatRand(Number(c.amount))}{c.dt ? ` · ${c.dt}` : ""}</div>
                          {c.kind === "invoice" && <Input aria-label={`Amount to book on ${c.label || "invoice"}`} className="h-11 w-full sm:h-8 sm:w-28" value={alloc[c.target] ?? String(Math.min(lineLeft(l), Number(c.amount) || lineLeft(l)))} onChange={(e) => setAlloc((x) => ({ ...x, [c.target]: e.target.value }))} />}
                          <Button size="sm" className="min-h-11 w-full sm:w-auto" onClick={() => confirm(l, c.kind, c.target, c.kind === "invoice" ? Number(alloc[c.target] ?? Math.min(lineLeft(l), Number(c.amount) || lineLeft(l))) : undefined)} disabled={busy === l.id} data-testid="bank-confirm"><Check className="mr-1 h-4 w-4" />{c.kind === "payment" ? "Link payment" : "Confirm"}</Button>
                        </div>
                      ))}
                      {l.amount < 0 && (
                        <div className="space-y-2 border-t pt-3" data-testid="bank-spend-allocate">
                          <div className="text-xs font-medium">Record this spend</div>
                          <Select value={chosen} onValueChange={(v) => setCat((x) => ({ ...x, [l.id]: v }))}>
                            <SelectTrigger className="h-11 w-full" data-testid="bank-spend-category"><SelectValue placeholder="Choose a category" /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value={CHOOSE_CATEGORY}>Choose a category</SelectItem>
                              {EXPENSE_CATEGORIES.map(([k, lab]) => <SelectItem key={k} value={k}>{lab}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          <label className="flex min-h-11 items-center gap-2 text-xs">
                            <Switch checked={chosen === "owner_drawings" ? false : (vat[l.id] ?? false)} disabled={chosen === "owner_drawings"} onCheckedChange={(v) => setVat((x) => ({ ...x, [l.id]: v }))} />
                            VAT claimable
                          </label>
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <Button size="sm" className="min-h-11 w-full sm:w-auto" variant="outline" onClick={() => confirm(l, "new_expense")} disabled={busy === l.id} data-testid="bank-new-expense">Record expense</Button>
                            <Button size="sm" className="min-h-11 w-full sm:w-auto" variant="outline" onClick={() => confirm(l, "new_expense", undefined, undefined, "owner_drawings")} disabled={busy === l.id} data-testid="bank-drawings">Loan account / owner's drawings</Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
            {shown.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">{filter === "new" ? "No unallocated payments or spends. A line stays here until it is allocated. A receipt that matches one payment already recorded is linked, and no second payment is created." : "None."}</li>}
          </ul>
        )}
      </CardContent></Card>
      )}
    </div>
  );
}
