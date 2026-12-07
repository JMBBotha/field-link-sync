import { resolveProductMarkupPercent } from "@/lib/pricing";
import { liveProducts } from "@/lib/liveProducts";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchVisualCatalogAllowlist, filterToVisualCatalog } from "@/lib/catalogSoT";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { useOptionalQuoteContext } from "@/contexts/QuoteContext";
import type { PaletteProduct } from "@/components/catalog/QuoteBuilderTab";

/**
 * Live catalogue for the quote builder.
 *
 * On a quote page this waits until QuoteContext.serverReady so the heavy
 * live_supplier_products read cannot run in parallel with quote / quote_items
 * / quote_lock_state (those timed out at 1.6–4s per catalog call).
 * Callers outside a QuoteProvider still fetch immediately.
 */
export function useQuoteBuilderProducts(opts?: { enabled?: boolean }) {
  const quote = useOptionalQuoteContext();
  const quoteReady = !quote || quote.serverReady;
  const { data: products = [], isLoading } = useQuery<PaletteProduct[]>({
    queryKey: ["quote-builder-products"],
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    enabled: (opts?.enabled ?? true) && quoteReady,
    queryFn: async () => {
      const allowPromise = fetchVisualCatalogAllowlist();
      const { data, error } = await fetchAllPages<any>((from, to) => liveProducts()
        .select(`
          id, product_code, short_name, brand, product_category, category,
          cost_excl_vat, cost_incl_vat, cost_price, default_markup_percent,
          selling_price, description, is_pinned, pin_order, price_per_metre,
          sold_in_length, unit_length, pipe_size, pipe_liquid, pipe_gas, is_material_favorite,
          suggested_consumables, pack_qty, supplier_discount_percent,
          markup_percent, btu_rating, kw, pdf_upload_id,
          unit_type, price_per_unit_qty, price_per_unit_label,
          allows_decimal_qty, qty_step, min_qty, search_aliases, search_tags,

          suppliers(name, supplier_type)
        `)
        .or("archived.is.null,archived.eq.false")
        .eq("is_active", true)
        .order("is_pinned", { ascending: false })
        .order("pin_order", { ascending: true, nullsFirst: false })
        .order("id", { ascending: true })
        .range(from, to));

      if (error) throw error;

      // Equipment/materials SoT: only rows still on the current Visual PDF book.
      const allow = await allowPromise;
      const scoped = filterToVisualCatalog((data || []) as any[], allow);

      type RawRow = Record<string, unknown> & {

        product_category?: string | null;
        category?: string | null;
        suppliers?: { name?: string | null; supplier_type?: string | null } | null;
        price_per_metre?: number | null;
        sold_in_length?: boolean | null;
        unit_length?: number | null;
        pipe_size?: string | null;
        is_material_favorite?: boolean | null;
        pack_qty?: number | null;
        cost_price?: number | null;
        default_markup_percent?: number | null;
      };

      return (scoped as unknown as RawRow[]).map((p) => ({
        ...p,
        product_category: p.product_category || p.category || "",
        supplier_name: p.suppliers?.name || "",
        supplier_type: p.suppliers?.supplier_type || "both",
        price_per_metre: p.price_per_metre || null,
        sold_in_length: p.sold_in_length || false,
        unit_length: p.unit_length || null,
        pipe_size: p.pipe_size || null,
        is_material_favorite: p.is_material_favorite || false,
        pack_qty: p.pack_qty || null,
        cost_price: p.cost_price ?? 0,
        default_markup_percent: resolveProductMarkupPercent(p as any),
      })) as unknown as PaletteProduct[];
    },
  });

  return { products, isLoading };
}