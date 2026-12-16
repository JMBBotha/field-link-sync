import { useState, useEffect, useMemo, useCallback } from "react";
import Fuse from "fuse.js";
import { fuzzyFilter } from "@/lib/fuzzySearch";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCompanyClients } from "@/hooks/useCompanyClients";
import { clientMatchesSearch, clientSearchHaystack, type ClientSearchFields } from "@/lib/clientSearch";
import { Search, FileText, Receipt, Users, Briefcase, Truck, ClipboardList, Wrench, Home, MapPin, CornerDownLeft, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { goToMatches, moveIndex } from "@/lib/searchNav";

interface SearchItem {
  id: string;
  type: "quote" | "invoice" | "customer" | "lead" | "supplier" | "proposal" | "maintenance" | "room" | "location";
  title: string;
  subtitle: string;
  searchText: string;
  path: string;
  match?: ClientSearchFields;
}

const typeConfig = {
  quote: { icon: FileText, color: "bg-blue-500/20 text-blue-400 border-blue-500/30", label: "Quote" },
  invoice: { icon: Receipt, color: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30", label: "Invoice" },
  customer: { icon: Users, color: "bg-purple-500/20 text-purple-400 border-purple-500/30", label: "Client" },
  lead: { icon: Briefcase, color: "bg-amber-500/20 text-amber-400 border-amber-500/30", label: "Job" },
  supplier: { icon: Truck, color: "bg-cyan-500/20 text-cyan-400 border-cyan-500/30", label: "Supplier" },
  proposal: { icon: ClipboardList, color: "bg-indigo-500/20 text-indigo-400 border-indigo-500/30", label: "Template" },
  maintenance: { icon: Wrench, color: "bg-rose-500/20 text-rose-400 border-rose-500/30", label: "Maintenance" },
  room: { icon: Home, color: "bg-teal-500/20 text-teal-400 border-teal-500/30", label: "Room" },
  location: { icon: MapPin, color: "bg-orange-500/20 text-orange-400 border-orange-500/30", label: "Location" },
};

interface GlobalSearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ROW_LIMIT = 500;
/** Four bundled groups (Johan 4 Nov: as few links as possible, info under its natural home). */
const SEARCH_GROUPS: { key: string; label: string; types: SearchItem["type"][] }[] = [
  { key: "clients", label: "Clients", types: ["customer"] },
  { key: "jobs", label: "Jobs & maintenance", types: ["lead", "maintenance"] },
  { key: "money", label: "Quotes & invoices", types: ["quote", "invoice", "proposal"] },
  { key: "suppliers", label: "Suppliers", types: ["supplier"] },
];
const join = (...parts: (string | null | undefined | number)[]) =>
  parts.filter((p) => p !== null && p !== undefined && `${p}`.trim() !== "").join(" • ");

const GlobalSearchDialog = ({ open, onOpenChange }: GlobalSearchDialogProps) => {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const { clients: directory } = useCompanyClients(false, open);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const { data: other } = useQuery<{ rows: SearchItem[]; extraByCustomer: Record<string, string[]> }>({
    queryKey: ["global-search-items"],
    queryFn: async () => {
      const [quotes, invoices, leads, suppliers, proposals, maintenance, units, locations] =
        await Promise.all([
          supabase
            .from("quotes")
            .select("id, quote_number, customer_name, reference_text, status, total, customers(name, company_name, email, phone, address)")
            .neq("status", "superseded")
            .is("archived_at", null)
            .order("created_at", { ascending: false })
            .limit(ROW_LIMIT),
          supabase
            .from("invoices")
            .select("id, invoice_number, customer_name, customer_address, grand_total, status")
            .order("created_at", { ascending: false })
            .limit(ROW_LIMIT),
          supabase
            .from("leads")
            .select("id, customer_name, customer_phone, customer_address, company_name, email, service_type, status")
            .order("created_at", { ascending: false })
            .limit(ROW_LIMIT),
          supabase
            .from("suppliers")
            .select("id, name, contact_name, main_phone, contact_phone, supplier_type")
            .order("created_at", { ascending: false })
            .limit(ROW_LIMIT),
          supabase
            .from("proposals")
            .select("id, proposal_number, reference, status, total")
            .order("created_at", { ascending: false })
            .limit(ROW_LIMIT),
          supabase
            .from("maintenance_schedules")
            .select("id, due_date, status, notes, customers(name)")
            .order("created_at", { ascending: false })
            .limit(ROW_LIMIT),
          supabase
            .from("customer_units")
            .select("id, customer_id, label, full_address, notes")
            .order("created_at", { ascending: false })
            .limit(ROW_LIMIT),
          supabase
            .from("customer_locations")
            .select("id, customer_id, label, address")
            .order("created_at", { ascending: false })
            .limit(ROW_LIMIT),
        ]);

      // Surface failures instead of silently returning an empty source.
      Object.entries({ quotes, invoices, leads, suppliers, proposals, maintenance, units, locations }).forEach(
        ([name, res]: [string, any]) => {
          if (res?.error) console.error(`[GlobalSearch] ${name} query failed:`, res.error.message);
        }
      );

      const result: SearchItem[] = [];
      quotes.data?.forEach((q: any) =>
        result.push({
          id: q.id,
          type: "quote",
          title: join(q.quote_number, q.customer_name) || "Quote",
          subtitle: join(q.reference_text, `R${Number(q.total || 0).toLocaleString("en-ZA")}`, q.status),
          searchText: join(q.quote_number, q.customer_name, q.customers?.name, q.customers?.company_name, q.customers?.email, q.customers?.phone, q.customers?.address, q.reference_text, q.status),
          path: `/admin/estimates/${q.id}`,
        })
      );
      invoices.data?.forEach((i: any) =>
        result.push({
          id: i.id,
          type: "invoice",
          title: join(i.invoice_number, i.customer_name) || "Invoice",
          subtitle: join(i.customer_address, `R${Number(i.grand_total || 0).toLocaleString("en-ZA")}`, i.status),
          searchText: join(i.invoice_number, i.customer_name, i.customer_address, i.status),
          path: `/admin/invoices/${i.id}`,
        })
      );
      // Rooms and locations are not separate rows any more (Johan 4 Nov): their text is folded into the client row,
      // so searching an address or room name finds the client once instead of 3 times.
      const extraByCustomer: Record<string, string[]> = {};
      units.data?.forEach((u: any) => { if (u.customer_id) (extraByCustomer[u.customer_id] ||= []).push(join(u.label, u.full_address)); });
      locations.data?.forEach((loc: any) => { if (loc.customer_id) (extraByCustomer[loc.customer_id] ||= []).push(join(loc.label, loc.address)); });
      leads.data?.forEach((l: any) =>
        result.push({
          id: l.id,
          type: "lead",
          title: l.customer_name || l.company_name || "Job",
          subtitle: join(l.customer_address, l.customer_phone, l.service_type, l.status),
          searchText: join(
            l.customer_name,
            l.company_name,
            l.customer_phone,
            l.email,
            l.customer_address,
            l.service_type,
            l.status
          ),
          path: `/admin/dispatch?lead=${l.id}`,
        })
      );
      suppliers.data?.forEach((s: any) =>
        result.push({
          id: s.id,
          type: "supplier",
          title: s.name,
          subtitle: join(s.contact_name, s.main_phone || s.contact_phone, s.supplier_type),
          searchText: join(s.name, s.contact_name, s.main_phone, s.contact_phone, s.supplier_type),
          path: "/admin/suppliers",
        })
      );
      proposals.data?.forEach((p: any) =>
        result.push({
          id: p.id,
          type: "proposal",
          title: p.proposal_number || p.reference || "Proposal",
          subtitle: join(p.reference, p.status, p.total != null ? `R${Number(p.total).toLocaleString("en-ZA")}` : null),
          searchText: join(p.proposal_number, p.reference, p.status),
          path: "/admin/templates",
        })
      );
      maintenance.data?.forEach((m: any) =>
        result.push({
          id: m.id,
          type: "maintenance",
          title: m.customers?.name || "Maintenance visit",
          subtitle: join(m.due_date ? `Due ${m.due_date}` : null, m.status, m.notes),
          searchText: join(m.customers?.name, m.due_date, m.status, m.notes),
          path: "/admin/maintenance",
        })
      );
      return { rows: result, extraByCustomer };
    },
    staleTime: 60000,
    enabled: open,
  });

  const items = useMemo(() => {
    const rows = other?.rows ?? [];
    const extra = other?.extraByCustomer ?? {};
    const customers: SearchItem[] = directory.map((c) => ({
      id: c.id,
      type: "customer" as const,
      title: c.name,
      subtitle: join(c.phone, c.email, c.address || c.primary_address_line1, c.city),
      searchText: join(clientSearchHaystack(c), ...(extra[c.id] || [])),
      path: `/admin/customers/${c.id}`,
      match: c,
    }));
    return [...rows, ...customers];
  }, [other, directory]);

  const fuse = useMemo(
    () =>
      new Fuse(items, {
        keys: [
          { name: "searchText", weight: 2 },
          { name: "title", weight: 2 },
          { name: "subtitle", weight: 1 },
        ],
        threshold: 0.35,
        ignoreLocation: true,
        minMatchCharLength: 2,
      }),
    [items]
  );

  // Shared fuzzy scorer (Johan 15 Dec 2026): typo-tolerant, closest names first, company names included.
  const sharedHits = query.trim().length > 1
    ? fuzzyFilter(items, query, (item) => [item.title, item.searchText]).slice(0, 12).map((item) => ({ item }))
    : [];
  const sharedSeen = new Set(sharedHits.map(({ item }) => item.type + ":" + item.id));
  const fuseHits = [...sharedHits, ...(query.length > 1 ? fuse.search(query).filter(({ item }) => !sharedSeen.has(item.type + ":" + item.id)) : [])].slice(0, 12);
  const seen = new Set(fuseHits.map(({ item }) => `${item.type}:${item.id}`));
  const direct = query.trim().length > 1
    ? items.filter((item) => item.type === "customer" && item.match && clientMatchesSearch(item.match, query) && !seen.has(`customer:${item.id}`)).slice(0, 12)
    : [];
  const results = [...fuseHits, ...direct.map((item) => ({ item }))];
  const grouped = SEARCH_GROUPS.map((g) => ({ ...g, rows: results.filter(({ item }) => g.types.includes(item.type)) })).filter((g) => g.rows.length);

  const handleSelect = useCallback((item: { path: string }) => {
    onOpenChange(false);
    navigate(item.path);
  }, [navigate, onOpenChange]);

  // Design 11: one flat list for the arrow keys (results first, then Go to), Enter opens the highlighted row.
  const goTo = goToMatches(query).slice(0, query.trim() ? 3 : 5);
  const flat: { key: string; path: string }[] = [
    ...grouped.flatMap((g) => g.rows.map(({ item }) => ({ key: `${item.type}-${item.id}`, path: item.path }))),
    ...goTo.map((g) => ({ key: `goto-${g.id}`, path: g.path })),
  ];
  const [active, setActive] = useState(-1);
  useEffect(() => setActive(-1), [query]);
  const activeKey = active >= 0 ? flat[active]?.key : null;
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setActive((i) => moveIndex(i, e.key === "ArrowDown" ? 1 : -1, flat.length)); }
    else if (e.key === "Enter") { const row = active >= 0 ? flat[active] : flat[0]; if (row) { e.preventDefault(); handleSelect(row); } }
  };
  const enterHint = <span className="ml-1 hidden shrink-0 items-center gap-1 rounded-md bg-white px-1.5 py-0.5 text-[11px] text-slate-500 ring-1 ring-slate-200 sm:inline-flex dark:bg-white/10 dark:ring-white/10"><CornerDownLeft className="h-3 w-3" />Enter</span>;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden rounded-[20px] p-0 sm:max-w-xl" onKeyDown={onKeyDown} data-testid="search-panel">
        <div className="flex items-center border-b py-2 pl-4 pr-12">
          <Search className="mr-3 h-5 w-5 shrink-0 text-[#157098]" />
          <Input
            autoFocus
            placeholder="Search clients, suburbs, jobs, quote numbers…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search"
            className="min-h-11 border-0 px-0 text-base shadow-none focus-visible:ring-0"
          />
        </div>

        <div className="max-h-[60vh] overflow-y-auto py-1" role="listbox" aria-label="Search results">
          {query.length > 1 && results.length === 0 && (
            <div className="px-6 py-8 text-center" data-testid="search-no-results">
              <p className="text-[15px] font-semibold">No matches for "{query}"</p>
              <p className="mt-1 text-[13px] text-muted-foreground">Search looks at client names, phone numbers, suburbs and addresses, quote and invoice numbers, jobs and suppliers.</p>
            </div>
          )}
          {grouped.map((g) => (<div key={g.label} data-testid={`search-group-${g.key}`}>
            <div className="flex items-baseline justify-between px-4 pb-1 pt-3"><span className="text-[13px] font-semibold text-slate-600 dark:text-slate-300">{g.label}</span><span className="text-xs text-muted-foreground">{g.rows.length}</span></div>
          {g.rows.map(({ item }) => {
            const cfg = typeConfig[item.type];
            const Icon = cfg.icon;
            const k = `${item.type}-${item.id}`;
            const on = activeKey === k;
            return (
              <button
                key={k}
                role="option"
                aria-selected={on}
                className={cn("mx-2 flex min-h-11 w-[calc(100%-1rem)] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors", on ? "bg-sky-50 ring-1 ring-sky-200 dark:bg-sky-500/10 dark:ring-sky-400/30" : "hover:bg-muted/50")}
                onMouseEnter={() => setActive(flat.findIndex((f) => f.key === k))}
                onClick={() => handleSelect(item)}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-white/10"><Icon className="h-4 w-4 text-slate-600 dark:text-slate-300" /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium text-foreground">{item.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{item.subtitle}</p>
                </div>
                <Badge variant="outline" className={`shrink-0 text-xs ${cfg.color}`}>{cfg.label}</Badge>
                {on && enterHint}
              </button>
            );
          })}
          </div>))}
          {goTo.length > 0 && (
            <div data-testid="search-group-goto">
              <div className="px-4 pb-1 pt-3 text-[13px] font-semibold text-slate-600 dark:text-slate-300">Go to</div>
              {goTo.map((g) => {
                const k = `goto-${g.id}`; const on = activeKey === k;
                return (
                  <button key={k} role="option" aria-selected={on} onMouseEnter={() => setActive(flat.findIndex((f) => f.key === k))} onClick={() => handleSelect(g)}
                    className={cn("mx-2 flex min-h-11 w-[calc(100%-1rem)] items-center gap-3 rounded-xl px-3 py-2 text-left", on ? "bg-sky-50 ring-1 ring-sky-200 dark:bg-sky-500/10" : "hover:bg-muted/50")}>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-[#157098] dark:bg-sky-500/10"><ArrowRight className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{g.title}</span><span className="block truncate text-xs text-muted-foreground">{g.subtitle}</span></span>
                    {on && enterHint}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="hidden items-center gap-4 border-t px-4 py-2 text-xs text-muted-foreground sm:flex" data-testid="search-keys">
          <span>↑ ↓ to move</span><span>Enter to open</span><span>Esc to close</span>
          <span className="ml-auto">Clients, jobs, quotes, invoices, suppliers</span>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default GlobalSearchDialog;
