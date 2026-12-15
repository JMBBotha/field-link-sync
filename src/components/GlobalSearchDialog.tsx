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
import { Search, FileText, Receipt, Users, Briefcase, Command, Truck, ClipboardList, Wrench, Home, MapPin } from "lucide-react";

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

  const handleSelect = useCallback((item: SearchItem) => {
    onOpenChange(false);
    navigate(item.path);
  }, [navigate, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg p-0 gap-0 overflow-hidden">
        <div className="flex items-center border-b px-4 py-3">
          <Search className="h-4 w-4 text-muted-foreground mr-3 shrink-0" />
          <Input
            autoFocus
            placeholder="Search clients, jobs, quotes, invoices, suppliers…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="border-0 shadow-none focus-visible:ring-0 px-0 text-base"
          />
          <kbd className="hidden sm:inline-flex items-center gap-1 rounded border bg-muted px-1.5 py-0.5 text-xs text-muted-foreground ml-2 shrink-0">
            ESC
          </kbd>
        </div>

        <div className="max-h-[60vh] overflow-y-auto">
          {query.length > 1 && results.length === 0 && (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No results for "{query}"
            </div>
          )}
          {grouped.map((g) => (<div key={g.label} data-testid={`search-group-${g.key}`}>
            <div className="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{g.label}</div>
          {g.rows.map(({ item }) => {
            const cfg = typeConfig[item.type];
            const Icon = cfg.icon;
            return (
              <button
                key={`${item.type}-${item.id}`}
                className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition-colors text-left"
                onClick={() => handleSelect(item)}
              >
                <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate text-foreground">{item.title}</p>
                  <p className="text-xs text-muted-foreground truncate">{item.subtitle}</p>
                </div>
                <Badge variant="outline" className={`text-xs shrink-0 ${cfg.color}`}>
                  {cfg.label}
                </Badge>
              </button>
            );
          })}
          </div>))}
          {query.length <= 1 && (
            <div className="py-12 text-center text-sm text-muted-foreground">
              <Command className="h-5 w-5 mx-auto mb-2 opacity-40" />
              Start typing to search across all records
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default GlobalSearchDialog;
