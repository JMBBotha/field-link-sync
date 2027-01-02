/**
 * Pre-visit sales brief engine for Massair CT (Pty) Ltd (0800-BE-COOL).
 *
 * Pure, deterministic logic shared between the Field Lynk web app and the
 * Supabase Edge Function scheduler. Keep browser & edge copies identical.
 *
 * Key rules:
 * - Only booked SALES jobs at Massair CT with an assigned salesperson and a date/time.
 * - Uses ONLY data already on record + optional customer prep answers + live DB prices.
 * - Never shows empty sections or "Not recorded" / "None recorded" filler.
 * - Every unknown becomes a concise "Find out on site" question.
 * - First "Find out on site" question is ALWAYS "How do you heat the house in winter now?".
 * - Never asks "cooling only or heating too" (every unit we sell does both).
 * - Always includes the "Aircons use too much power." objection (never says "zero").
 * - Room & BTU suggestions only appear when room info exists; prices only appear when
 *   sized rooms exist and come strictly from supplier_products / quote builder (never hardcoded).
 * - Never shows supplier costs or margins.
 */

export const MASSAIR_COMPANY_ID = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";

export type PrepRoomCount = "1" | "2" | "3" | "4+";
export type PrepRoomType = "bedroom" | "lounge" | "office" | "kitchen" | "other";

export const PREP_ROOM_COUNT_OPTIONS: readonly PrepRoomCount[] = ["1", "2", "3", "4+"] as const;
export const PREP_ROOM_TYPE_OPTIONS: readonly { value: PrepRoomType; label: string }[] = [
  { value: "bedroom", label: "Bedroom" },
  { value: "lounge", label: "Lounge" },
  { value: "office", label: "Office" },
  { value: "kitchen", label: "Kitchen" },
  { value: "other", label: "Other" },
] as const;

export const FIRST_ONSITE_QUESTION = "How do you heat the house in winter now?";

export const SURVEY_CHECKLIST: readonly string[] = [
  "Measured length × width per room",
  "Indoor and outdoor positions",
  "Wall type and floor",
  "Pipe run and core holes",
  "Drain route",
  "Power / DB board",
  "Photos",
  "Preferred tier, finish and budget",
] as const;

export const NEXT_STEP_LINE =
  "Quote from this job → /quote/:token → accept → deposit invoice first → Technical/Installation.";

export interface BriefObjection {
  prompt: string;
  response: string;
}

export const STANDARD_OBJECTIONS: readonly BriefObjection[] = [
  {
    prompt: "Aircons use too much power.",
    response:
      "Every unit also heats. In heating mode it gives about 3–4 units of heat per unit of electricity, against 1 for 1 with a bar or oil heater, so it uses roughly a third of the power. The winter savings can cover much of the summer cooling cost.",
  },
  {
    prompt: "That's expensive.",
    response:
      "Let's compare the three options. Each quote will show exactly what's included.",
  },
  {
    prompt: "I need to think about it.",
    response:
      '"Of course. What would help you decide?" Agree a follow-up date.',
  },
] as const;

export interface RecipientCandidates {
  scheduleAgentId?: string | null;
  assignmentProfileId?: string | null;
  leadAgentId?: string | null;
}

export type RecipientSource = "job_schedule" | "assignment" | "lead_agent" | "conflict" | "none";

export interface RecipientResolution {
  status: "resolved" | "conflict" | "none";
  recipientUserId: string | null;
  source: RecipientSource;
  conflict: boolean;
  candidates: {
    scheduleAgentId: string | null;
    assignmentProfileId: string | null;
    leadAgentId: string | null;
  };
}

function cleanId(v?: string | null): string | null {
  const s = String(v ?? "").trim();
  return s.length > 0 ? s : null;
}

/**
 * Recipient rule:
 * Priority is job_schedule > assignment > lead_agent when only one distinct person
 * is assigned. If two or more sources name DIFFERENT people, STOP and flag a conflict
 * on the job rather than guessing.
 */
export function resolveBriefRecipient(input: RecipientCandidates): RecipientResolution {
  const scheduleAgentId = cleanId(input.scheduleAgentId);
  const assignmentProfileId = cleanId(input.assignmentProfileId);
  const leadAgentId = cleanId(input.leadAgentId);

  const candidates = { scheduleAgentId, assignmentProfileId, leadAgentId };
  const distinct = new Set([scheduleAgentId, assignmentProfileId, leadAgentId].filter((v): v is string => !!v));

  if (distinct.size === 0) {
    return { status: "none", recipientUserId: null, source: "none", conflict: false, candidates };
  }

  if (distinct.size > 1) {
    return { status: "conflict", recipientUserId: null, source: "conflict", conflict: true, candidates };
  }

  const winner = scheduleAgentId ?? assignmentProfileId ?? leadAgentId!;
  const source: RecipientSource = scheduleAgentId
    ? "job_schedule"
    : assignmentProfileId
      ? "assignment"
      : "lead_agent";

  return { status: "resolved", recipientUserId: winner, source, conflict: false, candidates };
}

export type BriefEligibilityReason =
  | "eligible"
  | "wrong_company"
  | "not_sales_job"
  | "inactive_status"
  | "already_quoted"
  | "missing_schedule"
  | "missing_recipient"
  | "recipient_conflict";

export interface BriefEligibilityInput {
  companyId: string;
  jobType?: string | null;
  leadPrimaryIntent?: string | null;
  jobStatus?: string | null;
  quoteId?: string | null;
  hasActiveQuote?: boolean;
  scheduledFor?: string | null;
  recipients: RecipientCandidates;
}

const SALES_JOB_TYPES = new Set([
  "sales",
  "sales_visit",
  "quote",
  "quote_visit",
  "site_visit",
  "assessment",
  "survey",
]);

const NON_SALES_JOB_TYPES = new Set([
  "service",
  "service_call",
  "repair",
  "maintenance",
  "installation",
  "install",
]);

const SKIP_STATUSES = new Set(["cancelled", "canceled", "completed", "done", "closed", "archived"]);

export function checkBriefEligibility(input: BriefEligibilityInput): {
  eligible: boolean;
  reason: BriefEligibilityReason;
  recipient: RecipientResolution;
} {
  const recipient = resolveBriefRecipient(input.recipients);

  if (input.companyId !== MASSAIR_COMPANY_ID) {
    return { eligible: false, reason: "wrong_company", recipient };
  }

  const status = String(input.jobStatus ?? "").trim().toLowerCase();
  if (SKIP_STATUSES.has(status)) {
    return { eligible: false, reason: "inactive_status", recipient };
  }

  const jt = String(input.jobType ?? "").trim().toLowerCase();
  const intent = String(input.leadPrimaryIntent ?? "").trim().toLowerCase();
  const isSales = SALES_JOB_TYPES.has(jt) || (!NON_SALES_JOB_TYPES.has(jt) && intent === "sales");
  if (!isSales) {
    return { eligible: false, reason: "not_sales_job", recipient };
  }

  if (cleanId(input.quoteId) || input.hasActiveQuote) {
    return { eligible: false, reason: "already_quoted", recipient };
  }

  if (!input.scheduledFor || Number.isNaN(new Date(input.scheduledFor).getTime())) {
    return { eligible: false, reason: "missing_schedule", recipient };
  }

  if (recipient.conflict) {
    return { eligible: false, reason: "recipient_conflict", recipient };
  }

  if (recipient.status === "none") {
    return { eligible: false, reason: "missing_recipient", recipient };
  }

  return { eligible: true, reason: "eligible", recipient };
}

export interface BriefTimingInput {
  scheduledForIso: string;
  bookedOrAssignedAtIso: string;
  nowIso: string;
  jobStatus?: string | null;
  existingBrief?: {
    status: "pending" | "sent" | "superseded" | "cancelled" | "conflict" | "failed";
    scheduledForIso: string;
    recipientUserId: string | null;
    appointmentVersion: number;
  } | null;
  recipientUserId: string;
}

export type BriefTimingAction =
  | "schedule"
  | "send_now"
  | "replace_pending"
  | "send_update"
  | "reassign"
  | "cancel"
  | "noop";

export interface BriefTimingDecision {
  action: BriefTimingAction;
  sendAtIso: string | null;
  isUpdate: boolean;
  appointmentVersion: number;
  reason: string;
}

const SAST_OFFSET_MS = 2 * 60 * 60 * 1000;
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

/**
 * Returns the UTC timestamp for 18:00 SAST on the calendar day BEFORE the given visit in SAST.
 * South Africa (Africa/Johannesburg) has no DST and is fixed at UTC+2.
 */
export function eveningBefore1800Sast(scheduledForIso: string): Date {
  const visitMs = new Date(scheduledForIso).getTime();
  // Shift into SAST wall-clock coordinates to extract YYYY-MM-DD cleanly
  const sastWall = new Date(visitMs + SAST_OFFSET_MS);
  const prevDayUtcMidnight = Date.UTC(
    sastWall.getUTCFullYear(),
    sastWall.getUTCMonth(),
    sastWall.getUTCDate() - 1,
    18, // 18:00 SAST
    0,
    0,
    0,
  );
  // Convert SAST 18:00 back to UTC by subtracting 2 hours
  return new Date(prevDayUtcMidnight - SAST_OFFSET_MS);
}

/**
 * Timing rule:
 * - Default: 18:00 SAST the evening before the visit.
 * - If booked or assigned after that 18:00 SAST cutoff: 2 hours before the visit.
 * - If less than 2 hours before the visit (and still in the future): send immediately.
 * - Reschedule: replace pending brief, or send a short "updated" brief if already sent.
 * - Reassign: send only to the new person.
 * - Cancel: send nothing further.
 */
export function decideBriefTiming(input: BriefTimingInput): BriefTimingDecision {
  const status = String(input.jobStatus ?? "").trim().toLowerCase();
  const existing = input.existingBrief ?? null;

  if (status === "cancelled" || status === "canceled") {
    return {
      action: existing && existing.status === "pending" ? "cancel" : "noop",
      sendAtIso: null,
      isUpdate: false,
      appointmentVersion: existing?.appointmentVersion ?? 1,
      reason: "job_cancelled",
    };
  }

  const visitMs = new Date(input.scheduledForIso).getTime();
  const bookedMs = new Date(input.bookedOrAssignedAtIso).getTime();
  const nowMs = new Date(input.nowIso).getTime();

  if (Number.isNaN(visitMs) || Number.isNaN(nowMs)) {
    return { action: "noop", sendAtIso: null, isUpdate: false, appointmentVersion: 1, reason: "invalid_timestamp" };
  }

  // Visit already passed
  if (visitMs <= nowMs) {
    return {
      action: "noop",
      sendAtIso: null,
      isUpdate: false,
      appointmentVersion: existing?.appointmentVersion ?? 1,
      reason: "visit_in_past",
    };
  }

  const eveningCutoffMs = eveningBefore1800Sast(input.scheduledForIso).getTime();
  const twoHoursBeforeMs = visitMs - TWO_HOURS_MS;

  let targetSendMs: number;
  if (bookedMs > eveningCutoffMs) {
    // Booked or assigned after 18:00 SAST the evening before
    targetSendMs = twoHoursBeforeMs <= nowMs ? nowMs : twoHoursBeforeMs;
  } else {
    targetSendMs = eveningCutoffMs <= nowMs ? nowMs : eveningCutoffMs;
  }

  const dueNow = targetSendMs <= nowMs;
  const sendAtIso = new Date(targetSendMs).toISOString();

  // Reassigned to a different salesperson
  if (existing && existing.recipientUserId && existing.recipientUserId !== input.recipientUserId) {
    return {
      action: "reassign",
      sendAtIso,
      isUpdate: false,
      appointmentVersion: existing.appointmentVersion + 1,
      reason: dueNow ? "reassigned_due_now" : "reassigned_scheduled",
    };
  }

  // Rescheduled to a different appointment time
  if (existing && new Date(existing.scheduledForIso).getTime() !== visitMs) {
    const nextVersion = existing.appointmentVersion + 1;
    if (existing.status === "sent") {
      return {
        action: "send_update",
        sendAtIso: dueNow ? new Date(nowMs).toISOString() : sendAtIso,
        isUpdate: true,
        appointmentVersion: nextVersion,
        reason: "rescheduled_after_send",
      };
    }
    return {
      action: "replace_pending",
      sendAtIso,
      isUpdate: false,
      appointmentVersion: nextVersion,
      reason: "rescheduled_before_send",
    };
  }

  // Already sent for this exact version and recipient
  if (existing && existing.status === "sent") {
    return {
      action: "noop",
      sendAtIso: null,
      isUpdate: false,
      appointmentVersion: existing.appointmentVersion,
      reason: "already_sent",
    };
  }

  return {
    action: dueNow ? "send_now" : "schedule",
    sendAtIso,
    isUpdate: false,
    appointmentVersion: existing?.appointmentVersion ?? 1,
    reason: dueNow ? "due_now" : "scheduled_for_window",
  };
}

export interface BtuBand {
  btu: 9000 | 12000 | 18000 | 24000 | null;
  label: string;
  referToDesign: boolean;
}

/**
 * Room area -> BTU sizing bands:
 * <= 15 m²: 9,000 BTU
 * 16–24 m²: 12,000 BTU (fractional >15 up to 24 rounds up to 12,000)
 * 25–35 m²: 18,000 BTU
 * 36–48 m²: 24,000 BTU
 * > 48 m²: Refer to HVAC Design
 */
export function btuBandForArea(areaSqm: number): BtuBand {
  if (areaSqm <= 15) return { btu: 9000, label: "9,000 BTU", referToDesign: false };
  if (areaSqm <= 24) return { btu: 12000, label: "12,000 BTU", referToDesign: false };
  if (areaSqm <= 35) return { btu: 18000, label: "18,000 BTU", referToDesign: false };
  if (areaSqm <= 48) return { btu: 24000, label: "24,000 BTU", referToDesign: false };
  return { btu: null, label: "Refer to HVAC Design", referToDesign: true };
}

export function isValidCoords(lat?: number | null, lng?: number | null): boolean {
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  // Website intake stores 0,0 when geocoding fails — treat as missing.
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function isPlaceholderAddress(addr?: string | null): boolean {
  const s = String(addr ?? "").trim();
  return !s || /^address (pending|to be confirmed|tbc)/i.test(s);
}

export interface SiteLocationResolved {
  address: string | null;
  mapsUrl: string | null;
  streetViewUrl: string | null;
}

export function resolveSiteLocation(input: {
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
}): SiteLocationResolved | null {
  const address = isPlaceholderAddress(input.address) ? null : String(input.address).trim();
  const hasCoords = isValidCoords(input.lat, input.lng);

  if (!address && !hasCoords) return null;

  const mapsUrl = hasCoords
    ? `https://www.google.com/maps/search/?api=1&query=${input.lat},${input.lng}`
    : address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
      : null;

  const streetViewUrl = hasCoords
    ? `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${input.lat},${input.lng}`
    : null;

  return { address, mapsUrl, streetViewUrl };
}

export interface BriefRoomInput {
  name: string;
  areaSqm?: number | null;
  lengthM?: number | null;
  widthM?: number | null;
  basis?: string | null;
}

export interface BriefPastJob {
  id: string;
  title?: string | null;
  jobType?: string | null;
  dateLabel?: string | null;
  status?: string | null;
}

export interface BriefPastQuote {
  id: string;
  quoteNumber?: string | null;
  status?: string | null;
  totalInclVat?: number | null;
  dateLabel?: string | null;
}

export interface BriefEquipmentItem {
  label: string;
  location?: string | null;
}

export interface CustomerPrepAnswers {
  roomCount?: PrepRoomCount | null;
  roomTypes?: PrepRoomType[] | null;
  photoUrls?: string[] | null;
  skipped?: boolean;
  submittedAt?: string | null;
}

/**
 * Live catalogue option from supplier_products / shop_tier_map.
 * Deliberately excludes cost_price, markup_percent, and margin fields.
 */
export interface DbPriceOption {
  productId: string;
  supplierId: string;
  brand: string;
  model: string;
  btu: 9000 | 12000 | 18000 | 24000;
  tier: "entry" | "best_seller" | "premium";
  sellPriceInclVat: number;
}

export interface PreVisitBriefInput {
  jobId: string;
  jobNumber?: string | null;
  scheduledForIso: string;
  generatedAtIso: string;
  salespersonName: string;
  isUpdate?: boolean;
  client: {
    name?: string | null;
    phone?: string | null;
    preferredContact?: string | null;
    leadSource?: string | null;
  };
  needs?: {
    summary?: string | null;
    leadNotes?: string | null;
    callSummary?: string | null;
    preferredBrand?: string | null;
    budgetNote?: string | null;
    timingNote?: string | null;
    decisionMakerNote?: string | null;
  };
  site?: {
    address?: string | null;
    lat?: number | null;
    lng?: number | null;
    accessNote?: string | null;
    accessFlags?: string[] | null;
    complexOrLandlordNote?: string | null;
    unitPlacementNote?: string | null;
    photoUrls?: string[] | null;
  };
  history?: {
    pastJobs?: BriefPastJob[];
    pastQuotes?: BriefPastQuote[];
    equipment?: BriefEquipmentItem[];
  };
  rooms?: BriefRoomInput[];
  customerPrep?: CustomerPrepAnswers | null;
  installChecks?: string[];
  dbPriceOptions?: DbPriceOption[];
}

export interface BriefRoomRow {
  name: string;
  estAreaLabel: string;
  btu: 9000 | 12000 | 18000 | 24000 | null;
  btuLabel: string;
  referToDesign: boolean;
}

export interface BriefPriceTierLine {
  tier: "entry" | "best_seller" | "premium";
  tierLabel: "Entry" | "Best seller" | "Premium";
  brand: string;
  model: string;
  priceFormatted: string;
  priceNote: "check live price book";
}

export interface BriefPriceGroup {
  btu: 9000 | 12000 | 18000 | 24000;
  btuLabel: string;
  brand: string;
  supplierId: string;
  tiers: BriefPriceTierLine[];
}

export interface PreVisitBrief {
  jobId: string;
  jobLabel: string;
  companyName: "Massair CT (Pty) Ltd";
  marketingName: "0800-BE-COOL";
  isUpdate: boolean;
  visitWhenLabel: string;
  generatedLabel: string;
  salespersonName: string;
  client: {
    name: string;
    phone?: string;
    preferredContact?: string;
    leadSource?: string;
  };
  /** Omitted (null) if no needs/notes exist */
  needsSection: { lines: string[] } | null;
  /** Omitted (null) if no past jobs, quotes, or equipment exist */
  historySection: {
    pastJobs: BriefPastJob[];
    pastQuotes: BriefPastQuote[];
    equipment: BriefEquipmentItem[];
  } | null;
  /** Omitted (null) if no address/maps, access notes, or photos exist */
  siteSection: {
    address?: string;
    mapsUrl?: string;
    streetViewUrl?: string;
    accessNotes: string[];
    photoCount: number;
    photoUrls: string[];
  } | null;
  /** Omitted (null) if customer skipped or didn't submit prep answers */
  customerPrepSection: {
    roomCountLabel?: string;
    roomTypeLabels: string[];
    photoCount: number;
  } | null;
  /** Omitted (null) if no room info exists */
  roomsSection: {
    rows: BriefRoomRow[];
    hasDesignReferral: boolean;
  } | null;
  /** Omitted (null) if no sized rooms or no DB price options exist. Never hardcoded. */
  optionsSection: {
    groups: BriefPriceGroup[];
    disclaimer: "All prices: check live price book in Field Lynk before quoting.";
  } | null;
  /** Omitted (null) if no install checks are known */
  installChecksSection: { items: string[] } | null;
  /** Always starts with FIRST_ONSITE_QUESTION; grows with each unknown */
  findOutOnSite: string[];
  /** Always present, including "Aircons use too much power." */
  objections: BriefObjection[];
  surveyChecklist: string[];
  nextStep: string;
  markdown: string;
}

function cleanStr(v?: string | null): string | null {
  const s = String(v ?? "").trim();
  return s.length > 0 ? s : null;
}

export function formatZar(amount: number): string {
  const rounded = Math.round(amount);
  return `R${rounded.toLocaleString("en-ZA").replace(/\u00a0/g, ",")}`;
}

export function formatSastVisit(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = d.toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const time = d.toLocaleTimeString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${day} · ${time} SAST`;
}

function formatSastShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = d.toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "numeric",
    month: "short",
  });
  const time = d.toLocaleTimeString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${day}, ${time} SAST`;
}

function roomTypeLabel(t: PrepRoomType): string {
  const found = PREP_ROOM_TYPE_OPTIONS.find((o) => o.value === t);
  return found ? found.label : t;
}

const TIER_ORDER: readonly ("entry" | "best_seller" | "premium")[] = ["entry", "best_seller", "premium"];
const TIER_LABELS: Record<"entry" | "best_seller" | "premium", "Entry" | "Best seller" | "Premium"> = {
  entry: "Entry",
  best_seller: "Best seller",
  premium: "Premium",
};

/**
 * Selects Entry / Best seller / Premium from the SAME supplier and SAME BTU size
 * strictly from live DB supplier_products data.
 */
function buildPriceGroups(
  neededBtus: (9000 | 12000 | 18000 | 24000)[],
  dbOptions: DbPriceOption[],
  preferredBrand?: string | null,
): BriefPriceGroup[] {
  if (neededBtus.length === 0 || dbOptions.length === 0) return [];
  const pref = preferredBrand?.trim().toLowerCase() || null;
  const groups: BriefPriceGroup[] = [];

  for (const btu of neededBtus) {
    const forBtu = dbOptions.filter((o) => o.btu === btu && Number.isFinite(o.sellPriceInclVat) && o.sellPriceInclVat > 0);
    if (forBtu.length === 0) continue;

    // Group by supplierId + brand so all tiers for a BTU come from the same supplier
    const bySupplier = new Map<string, DbPriceOption[]>();
    for (const opt of forBtu) {
      const key = `${opt.supplierId}::${opt.brand.toLowerCase()}`;
      const arr = bySupplier.get(key) ?? [];
      arr.push(opt);
      bySupplier.set(key, arr);
    }

    // Prefer client's preferred brand if present, else the supplier group with the most tiers
    const ranked = [...bySupplier.values()].sort((a, b) => {
      const aPref = pref && a[0].brand.toLowerCase().includes(pref) ? 1 : 0;
      const bPref = pref && b[0].brand.toLowerCase().includes(pref) ? 1 : 0;
      if (aPref !== bPref) return bPref - aPref;
      const aTiers = new Set(a.map((x) => x.tier)).size;
      const bTiers = new Set(b.map((x) => x.tier)).size;
      return bTiers - aTiers;
    });

    const chosen = ranked[0];
    if (!chosen || chosen.length === 0) continue;

    const tiers: BriefPriceTierLine[] = [];
    for (const tier of TIER_ORDER) {
      const match = chosen.find((x) => x.tier === tier);
      if (match) {
        tiers.push({
          tier,
          tierLabel: TIER_LABELS[tier],
          brand: match.brand,
          model: match.model,
          priceFormatted: formatZar(match.sellPriceInclVat),
          priceNote: "check live price book",
        });
      }
    }

    if (tiers.length > 0) {
      groups.push({
        btu,
        btuLabel: `${btu.toLocaleString("en-ZA").replace(/\u00a0/g, ",")} BTU`,
        brand: chosen[0].brand,
        supplierId: chosen[0].supplierId,
        tiers,
      });
    }
  }

  return groups;
}

export function buildPreVisitBrief(input: PreVisitBriefInput): PreVisitBrief {
  const jobLabel = cleanStr(input.jobNumber) ?? input.jobId.slice(0, 8).toUpperCase();
  const visitWhenLabel = formatSastVisit(input.scheduledForIso);
  const generatedLabel = formatSastShort(input.generatedAtIso);

  const client = {
    name: cleanStr(input.client.name) ?? "Client",
    ...(cleanStr(input.client.phone) ? { phone: cleanStr(input.client.phone)! } : {}),
    ...(cleanStr(input.client.preferredContact) ? { preferredContact: cleanStr(input.client.preferredContact)! } : {}),
    ...(cleanStr(input.client.leadSource) ? { leadSource: cleanStr(input.client.leadSource)! } : {}),
  };

  // Needs section (omit if empty)
  const needsLines = [
    cleanStr(input.needs?.summary),
    cleanStr(input.needs?.leadNotes),
    cleanStr(input.needs?.callSummary),
  ].filter((v): v is string => !!v);
  const needsSection = needsLines.length > 0 ? { lines: needsLines } : null;

  // History section (omit if empty)
  const pastJobs = input.history?.pastJobs ?? [];
  const pastQuotes = input.history?.pastQuotes ?? [];
  const equipment = input.history?.equipment ?? [];
  const historySection =
    pastJobs.length > 0 || pastQuotes.length > 0 || equipment.length > 0
      ? { pastJobs, pastQuotes, equipment }
      : null;

  // Site section (omit if empty)
  const loc = resolveSiteLocation({
    address: input.site?.address,
    lat: input.site?.lat,
    lng: input.site?.lng,
  });
  const accessNotes = [
    cleanStr(input.site?.accessNote),
    ...(input.site?.accessFlags ?? []).map((f) => cleanStr(f)).filter((v): v is string => !!v),
  ].filter((v): v is string => !!v);

  const allPhotos = [
    ...(input.site?.photoUrls ?? []),
    ...(input.customerPrep?.photoUrls ?? []),
  ].filter((v) => !!cleanStr(v));

  const siteSection =
    loc || accessNotes.length > 0 || allPhotos.length > 0
      ? {
          ...(loc?.address ? { address: loc.address } : {}),
          ...(loc?.mapsUrl ? { mapsUrl: loc.mapsUrl } : {}),
          ...(loc?.streetViewUrl ? { streetViewUrl: loc.streetViewUrl } : {}),
          accessNotes,
          photoCount: allPhotos.length,
          photoUrls: allPhotos,
        }
      : null;

  // Customer optional 3-tap prep answers (omit if skipped or empty)
  const prep = input.customerPrep;
  const prepRoomCount = prep && !prep.skipped ? prep.roomCount ?? null : null;
  const prepRoomTypes = prep && !prep.skipped ? (prep.roomTypes ?? []) : [];
  const prepPhotos = prep && !prep.skipped ? (prep.photoUrls ?? []) : [];
  const customerPrepSection =
    prepRoomCount || prepRoomTypes.length > 0 || prepPhotos.length > 0
      ? {
          ...(prepRoomCount
            ? { roomCountLabel: prepRoomCount === "1" ? "1 room" : `${prepRoomCount} rooms` }
            : {}),
          roomTypeLabels: prepRoomTypes.map(roomTypeLabel),
          photoCount: prepPhotos.length,
        }
      : null;

  // Rooms section: only if room info exists from notes/survey OR customer prep
  const roomRows: BriefRoomRow[] = [];
  for (const r of input.rooms ?? []) {
    const name = cleanStr(r.name);
    if (!name) continue;
    const computedArea =
      typeof r.areaSqm === "number" && r.areaSqm > 0
        ? r.areaSqm
        : typeof r.lengthM === "number" && typeof r.widthM === "number" && r.lengthM > 0 && r.widthM > 0
          ? Math.round(r.lengthM * r.widthM * 10) / 10
          : null;
    if (computedArea !== null) {
      const band = btuBandForArea(computedArea);
      const dimSuffix =
        r.lengthM && r.widthM ? ` (${r.lengthM} × ${r.widthM} m)` : r.basis ? ` (${r.basis})` : "";
      roomRows.push({
        name,
        estAreaLabel: `${computedArea} m²${dimSuffix}`,
        btu: band.btu,
        btuLabel: band.label,
        referToDesign: band.referToDesign,
      });
    } else {
      roomRows.push({
        name,
        estAreaLabel: "Measure on site",
        btu: null,
        btuLabel: "Size on site",
        referToDesign: false,
      });
    }
  }

  // If no explicit rooms were on the job/survey, surface any customer-tapped room types
  if (roomRows.length === 0 && prepRoomTypes.length > 0) {
    for (const rt of prepRoomTypes) {
      roomRows.push({
        name: roomTypeLabel(rt),
        estAreaLabel: "Measure on site",
        btu: null,
        btuLabel: "Size on site",
        referToDesign: false,
      });
    }
  }

  const roomsSection =
    roomRows.length > 0
      ? {
          rows: roomRows,
          hasDesignReferral: roomRows.some((r) => r.referToDesign),
        }
      : null;

  // Options & Prices: ONLY if sized rooms with BTU bands exist AND live DB prices exist
  const uniqueBtus = Array.from(
    new Set(roomRows.map((r) => r.btu).filter((b): b is 9000 | 12000 | 18000 | 24000 => b !== null)),
  ).sort((a, b) => a - b);

  const priceGroups = buildPriceGroups(uniqueBtus, input.dbPriceOptions ?? [], input.needs?.preferredBrand);
  const optionsSection =
    priceGroups.length > 0
      ? {
          groups: priceGroups,
          disclaimer: "All prices: check live price book in Field Lynk before quoting." as const,
        }
      : null;

  // Install checks (omit if none)
  const installItems = (input.installChecks ?? []).map((s) => cleanStr(s)).filter((v): v is string => !!v);
  const installChecksSection = installItems.length > 0 ? { items: installItems } : null;

  // Find out on site: FIRST question is always winter heating; every unknown adds a question
  const findOutOnSite: string[] = [FIRST_ONSITE_QUESTION];

  if (!roomsSection && !prepRoomCount) {
    findOutOnSite.push("Which rooms need aircon, and roughly how big is each room?");
  } else if (uniqueBtus.length === 0) {
    findOutOnSite.push("Measure each room (length × width) and check ceiling height, afternoon sun and glass.");
  }

  if (!cleanStr(input.site?.unitPlacementNote)) {
    findOutOnSite.push("Where would you like the indoor and outdoor units? Any noise or appearance concerns?");
  }

  if (!cleanStr(input.site?.complexOrLandlordNote)) {
    findOutOnSite.push("Are there any complex, landlord or body corporate rules to keep in mind?");
  }

  if (!cleanStr(input.needs?.budgetNote) || !cleanStr(input.needs?.timingNote) || !cleanStr(input.needs?.decisionMakerNote)) {
    findOutOnSite.push("What budget range and timing are you aiming for, and who else helps decide?");
  }

  if (!loc?.address) {
    findOutOnSite.push("Confirm the exact street address, gate access and parking on arrival.");
  } else if (accessNotes.length === 0) {
    findOutOnSite.push("Check gate access, parking and any pets before bringing equipment in.");
  }

  const objections = [...STANDARD_OBJECTIONS];
  const surveyChecklist = [...SURVEY_CHECKLIST];

  const markdown = renderBriefMarkdown({
    jobLabel,
    isUpdate: !!input.isUpdate,
    visitWhenLabel,
    generatedLabel,
    salespersonName: input.salespersonName,
    client,
    needsSection,
    historySection,
    siteSection,
    customerPrepSection,
    roomsSection,
    optionsSection,
    installChecksSection,
    findOutOnSite,
    objections,
    surveyChecklist,
    nextStep: NEXT_STEP_LINE,
  });

  return {
    jobId: input.jobId,
    jobLabel,
    companyName: "Massair CT (Pty) Ltd",
    marketingName: "0800-BE-COOL",
    isUpdate: !!input.isUpdate,
    visitWhenLabel,
    generatedLabel,
    salespersonName: input.salespersonName,
    client,
    needsSection,
    historySection,
    siteSection,
    customerPrepSection,
    roomsSection,
    optionsSection,
    installChecksSection,
    findOutOnSite,
    objections,
    surveyChecklist,
    nextStep: NEXT_STEP_LINE,
    markdown,
  };
}

function renderBriefMarkdown(b: Omit<PreVisitBrief, "jobId" | "companyName" | "marketingName" | "markdown">): string {
  const lines: string[] = [];
  lines.push(`# ${b.isUpdate ? "Updated pre-visit sales brief" : "Pre-visit sales brief"} — ${b.jobLabel}`);
  lines.push(`**Massair CT (Pty) Ltd · 0800-BE-COOL · Internal**`);
  lines.push(`**${b.visitWhenLabel}** · Sales: **${b.salespersonName}** · Updated ${b.generatedLabel}`);
  lines.push("");

  const clientParts = [`**Client:** ${b.client.name}`];
  if (b.client.phone) clientParts.push(b.client.phone);
  if (b.client.preferredContact) clientParts.push(`Prefers ${b.client.preferredContact}`);
  if (b.client.leadSource) clientParts.push(`Source: ${b.client.leadSource}`);
  lines.push(clientParts.join(" · "));

  if (b.needsSection) {
    lines.push(`**Needs:** ${b.needsSection.lines.join(" ")}`);
  }

  if (b.historySection) {
    const hParts: string[] = [];
    for (const j of b.historySection.pastJobs) {
      hParts.push(`Past job: ${j.title || j.jobType || "Visit"}${j.dateLabel ? ` (${j.dateLabel})` : ""}`);
    }
    for (const q of b.historySection.pastQuotes) {
      hParts.push(
        `Past quote ${q.quoteNumber || ""}${q.status ? ` (${q.status})` : ""}${
          typeof q.totalInclVat === "number" ? ` — ${formatZar(q.totalInclVat)}` : ""
        }`.trim(),
      );
    }
    for (const eq of b.historySection.equipment) {
      hParts.push(`Existing unit: ${eq.label}${eq.location ? ` (${eq.location})` : ""}`);
    }
    lines.push(`**History:** ${hParts.join(" · ")}`);
  }

  if (b.siteSection) {
    const sParts: string[] = [];
    if (b.siteSection.address) sParts.push(b.siteSection.address);
    if (b.siteSection.mapsUrl) sParts.push(`[Google Maps](${b.siteSection.mapsUrl})`);
    if (b.siteSection.streetViewUrl) sParts.push(`[Street View](${b.siteSection.streetViewUrl})`);
    if (sParts.length > 0) lines.push("", `**Site:** ${sParts.join(" · ")}`);
    for (const note of b.siteSection.accessNotes) {
      lines.push(`- ${note}`);
    }
    if (b.siteSection.photoCount > 0) {
      lines.push(`- **Photos on file:** ${b.siteSection.photoCount}`);
    }
  }

  if (b.customerPrepSection) {
    const pParts: string[] = [];
    if (b.customerPrepSection.roomCountLabel) pParts.push(b.customerPrepSection.roomCountLabel);
    if (b.customerPrepSection.roomTypeLabels.length > 0) {
      pParts.push(b.customerPrepSection.roomTypeLabels.join(", "));
    }
    if (b.customerPrepSection.photoCount > 0) {
      pParts.push(`${b.customerPrepSection.photoCount} photo(s) uploaded`);
    }
    lines.push("", `**Client pre-visit notes:** ${pParts.join(" · ")}`);
  }

  if (b.roomsSection) {
    lines.push("", "**Rooms — estimates, measure on site**", "");
    lines.push("| Room | Est. m² | Start with |");
    lines.push("|---|---:|---:|");
    for (const row of b.roomsSection.rows) {
      lines.push(`| ${row.name} | ${row.estAreaLabel} | ${row.btuLabel} |`);
    }
    lines.push(
      "",
      "Up to 15 m²: 9,000 BTU · 16–24: 12,000 · 25–35: 18,000 · 36–48: 24,000. Above 48 m²: refer to HVAC Design.",
    );
  }

  if (b.optionsSection) {
    lines.push("", "**Options (from live Field Lynk price book):**");
    for (const g of b.optionsSection.groups) {
      lines.push(`- **${g.btuLabel} (${g.brand}):**`);
      for (const t of g.tiers) {
        lines.push(`  - **${t.tierLabel}:** ${t.model} — ${t.priceFormatted} (${t.priceNote})`);
      }
    }
    lines.push("", b.optionsSection.disclaimer);
  }

  if (b.installChecksSection) {
    lines.push("", `**Install checks:** ${b.installChecksSection.items.join(" · ")}`);
  }

  lines.push("", "**Find out on site:**");
  b.findOutOnSite.forEach((q, idx) => {
    lines.push(`${idx + 1}. ${q}`);
  });

  lines.push("", "**If the client says…**");
  for (const obj of b.objections) {
    lines.push(`- **"${obj.prompt}"** → ${obj.response}`);
  }

  lines.push("", `**Capture in the Field Lynk survey:** ${b.surveyChecklist.map((c) => `☐ ${c}`).join(" ")}`);
  lines.push("", `**Next step:** ${b.nextStep}`);

  return lines.join("\n");
}

/**
 * In-app notification payload. Never includes client name, phone, address or personal details.
 */
export function buildPrivacySafeBriefNotification(opts: { isUpdate: boolean }): {
  type: "pre_visit_brief";
  title: string;
  body: string;
} {
  return opts.isUpdate
    ? {
        type: "pre_visit_brief",
        title: "Updated pre-visit sales brief",
        body: "Your sales visit time changed. Tap to review the updated brief on the job.",
      }
    : {
        type: "pre_visit_brief",
        title: "Pre-visit sales brief ready",
        body: "Tap to review your one-page sales brief before the site visit.",
      };
}
