/**
 * One line under a Home list client name, plus the facts for the hover card.
 * Display only. Nothing here is counted, saved, or sent.
 *
 * The line is the most specific name already stored:
 * project + house (quotes.project_house_id → project_houses / projects),
 * else the quote title or description (client summary, reference, notes, area names),
 * else a short site address (customer location, lead address, or job address).
 */
import { fmtDay } from "@/lib/balanceDue";

export interface HomeRowSource {
  client?: string | null;
  projectName?: string | null;
  houseNo?: string | null;
  title?: string | null;
  siteAddress?: string | null;
  ref?: string | null;
  amount?: string | null;
  status?: string | null;
  sentAt?: string | null;
  viewedAt?: string | null;
  createdAt?: string | null;
  lineNames?: string[] | null;
}

export interface HomeRowDetail {
  client: string;
  projectHouse: string | null;
  siteAddress: string | null;
  ref: string | null;
  amount: string | null;
  status: string | null;
  sentOn: string | null;
  viewedOn: string | null;
  createdOn: string | null;
  /** First few line items, or the quote title when the quote has no lines. */
  lines: string[];
  linesLabel: "Lines" | "Quote" | null;
}

export function oneLine(value?: string | null): string | null {
  const text = String(value || "").split(/\r?\n/)[0].replace(/\s+/g, " ").trim();
  return text || null;
}

function sameText(left?: string | null, right?: string | null): boolean {
  const a = oneLine(left);
  const b = oneLine(right);
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

/** Drop a title that only repeats the client name. */
export function distinctFrom(value: string | null, client?: string | null): string | null {
  if (!value || sameText(value, client)) return null;
  return value;
}

/** "18" → "House 18". A 5-digit erf stays "ERF 17528", the same reading as expected money. */
export function houseWord(houseNo?: string | null): string | null {
  const raw = oneLine(houseNo);
  if (!raw) return null;
  const erf = /^erf\s+(.+)$/i.exec(raw);
  if (erf) return `ERF ${erf[1]}`;
  const house = /^house\s+(.+)$/i.exec(raw);
  if (house) return `House ${house[1]}`;
  if (/^\d{5,}$/.test(raw)) return `ERF ${raw}`;
  return `House ${raw}`;
}

/** "Paarl Estate · House 18". House alone is still a house. Project alone is not. */
export function projectHouseLabel(projectName?: string | null, houseNo?: string | null): string | null {
  const house = houseWord(houseNo);
  const project = oneLine(projectName);
  if (project && house) return `${project} · ${house}`;
  return house;
}

/** Project, house, or both, for the card. A project with no house is named here only. */
export function projectHouseFact(projectName?: string | null, houseNo?: string | null): string | null {
  return projectHouseLabel(projectName, houseNo) || oneLine(projectName);
}

/** Street, not the suburb and postal code that follow the first comma. */
export function shortSiteAddress(address?: string | null): string | null {
  const line = oneLine(address);
  if (!line) return null;
  const parts = line.split(",").map((part) => part.trim()).filter(Boolean);
  return parts.length >= 2 ? parts[0] : line;
}

export function quotePlaceTitle(input: {
  clientSummary?: string | null;
  reference?: string | null;
  notes?: string | null;
  areaNames?: string[] | null;
  quoteNumber?: string | null;
}): string | null {
  const summary = oneLine(input.clientSummary);
  if (summary) return summary;
  const reference = oneLine(input.reference);
  if (reference && !sameText(reference, input.quoteNumber)) return reference;
  const notes = oneLine(input.notes);
  if (notes) return notes;
  const areas = (input.areaNames || []).map((name) => oneLine(name)).filter((name): name is string => !!name);
  return areas.length ? areas.slice(0, 2).join(", ") : null;
}

/** A job title that only repeats the job type is not a place. */
export function usefulJobTitle(title?: string | null, jobType?: string | null): string | null {
  const text = oneLine(title);
  if (!text) return null;
  const type = (jobType || "").replace(/_/g, " ").trim().toLowerCase();
  if (type && text.toLowerCase() === type) return null;
  if (/^(job|install|installation|service|repair|quote|quote visit)$/i.test(text)) return null;
  return text;
}

export function homeRowSubtitle(input: HomeRowSource): string | null {
  const house = projectHouseLabel(input.projectName, input.houseNo);
  if (house) return house;
  const title = distinctFrom(oneLine(input.title), input.client);
  if (title) return title;
  return distinctFrom(shortSiteAddress(input.siteAddress), input.client);
}

const LABOUR = new Set(["labour", "labor"]);

export function firstLineNames(rows: { name?: string | null; kind?: string | null }[] | null | undefined, limit = 3): string[] {
  const out: string[] = [];
  for (const row of rows || []) {
    if (LABOUR.has(String(row.kind || "").trim().toLowerCase())) continue;
    const name = oneLine(row.name);
    if (!name || /^labour\b/i.test(name)) continue;
    if (out.includes(name)) continue;
    out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}

function day(value?: string | null): string | null {
  if (!value) return null;
  return fmtDay(value) || null;
}

export function buildHomeRowDetail(input: HomeRowSource): HomeRowDetail {
  const title = distinctFrom(oneLine(input.title), input.client);
  const lines = firstLineNames((input.lineNames || []).map((name) => ({ name })));
  const summary = lines.length ? lines : title ? [title] : [];
  return {
    client: oneLine(input.client) || "Client",
    projectHouse: projectHouseFact(input.projectName, input.houseNo),
    siteAddress: oneLine(input.siteAddress),
    ref: oneLine(input.ref),
    amount: oneLine(input.amount),
    status: oneLine(input.status),
    sentOn: day(input.sentAt),
    viewedOn: day(input.viewedAt),
    createdOn: day(input.createdAt),
    lines: summary,
    linesLabel: lines.length ? "Lines" : title ? "Quote" : null,
  };
}

export interface HouseLookup {
  id: string;
  house_no?: string | null;
  project?: { name?: string | null } | { name?: string | null }[] | null;
}

export interface SiteLookup {
  id: string;
  address?: string | null;
  label?: string | null;
}

function projectNameOf(project: HouseLookup["project"]): string | null {
  const row = Array.isArray(project) ? project[0] : project;
  return oneLine(row?.name);
}

function siteText(site?: SiteLookup): string | null {
  const address = oneLine(site?.address);
  if (address) return address;
  const label = oneLine(site?.label);
  if (!label || /^(home|site|address|location)$/i.test(label)) return null;
  return label;
}

export interface QuoteDisplayFields {
  project_name: string | null;
  house_no: string | null;
  site_address: string | null;
  area_names: string[] | null;
  line_names: string[] | null;
}

/** Join houses, sites, areas, and the first line names onto quotes already loaded. */
export function enrichQuoteDisplay<T extends {
  id: string;
  project_house_id?: string | null;
  location_id?: string | null;
}>(
  quotes: T[],
  houses: HouseLookup[],
  sites: SiteLookup[],
  areas: { quote_id?: string | null; name?: string | null; sort_order?: number | null }[],
  items: { quote_id?: string | null; item_name?: string | null; item_type?: string | null; sort_order?: number | null }[],
): (T & QuoteDisplayFields)[] {
  const houseById = new Map(houses.map((house) => [house.id, house]));
  const siteById = new Map(sites.map((site) => [site.id, site]));
  const areasByQuote = new Map<string, { name?: string | null; sort_order?: number | null }[]>();
  for (const area of [...areas].sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0))) {
    if (!area.quote_id) continue;
    const list = areasByQuote.get(area.quote_id) || [];
    list.push(area);
    areasByQuote.set(area.quote_id, list);
  }
  const itemsByQuote = new Map<string, { item_name?: string | null; item_type?: string | null; sort_order?: number | null }[]>();
  for (const item of [...items].sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0))) {
    if (!item.quote_id) continue;
    const list = itemsByQuote.get(item.quote_id) || [];
    list.push(item);
    itemsByQuote.set(item.quote_id, list);
  }
  return quotes.map((quote) => {
    const house = quote.project_house_id ? houseById.get(quote.project_house_id) : undefined;
    const site = quote.location_id ? siteById.get(quote.location_id) : undefined;
    const areaNames = (areasByQuote.get(quote.id) || []).map((area) => oneLine(area.name)).filter((name): name is string => !!name);
    const lineNames = firstLineNames((itemsByQuote.get(quote.id) || []).map((item) => ({ name: item.item_name, kind: item.item_type })));
    return {
      ...quote,
      project_name: projectNameOf(house?.project),
      house_no: oneLine(house?.house_no),
      site_address: siteText(site),
      area_names: areaNames.length ? areaNames : null,
      line_names: lineNames.length ? lineNames : null,
    };
  });
}
