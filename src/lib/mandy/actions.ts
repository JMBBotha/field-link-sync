/**
 * Mandy action registry — the ONLY things the voice assistant can do.
 *
 * Schemas are sent to Grok (mandy-agent) as OpenAI-compatible tools. The
 * browser runs each action through handlers registered by the page that owns
 * the behaviour (same hooks/functions the buttons use), under the user's own
 * session. No handler here writes prices — pricing lives in src/lib/pricing.ts.
 */
import { WORK_ACTION_SCHEMAS } from "./workActions";
import { DAY_ACTION_SCHEMAS, DAY_WRITES } from "./dayVoice";
import type { MandyCard } from "./assistantUi";

export interface MandyChoice {
  label: string;
  action: string;
  args: Record<string, unknown>;
}

export interface MandyResult {
  ok: boolean;
  /** Short factual result — what actually happened. */
  message: string;
  data?: Record<string, unknown>;
  /** Low-confidence / multiple matches: user must tap one. Never a silent guess. */
  choices?: MandyChoice[];
  /** Destructive / outbound actions: run only after an on-screen tap. */
  confirm?: { summary: string; lines?: string[]; danger?: boolean; run: () => Promise<MandyResult> };
  /** false = the write/navigation ran but the refreshed screen didn't show it. */
  verified?: boolean;
  /** Rich quote/invoice cards dropped into Mandy's chat. */
  cards?: MandyCard[];
}

export type MandyHandler = (args: Record<string, any>) => Promise<MandyResult>;

/** Never executed on voice alone — always an on-screen Confirm card. */
export const CONFIRM_REQUIRED = new Set(["remove_item", "remove_note", "remove_labour", "clear_quote", "run_plan", "send_quote", "email_quote", "whatsapp_quote", "delete_quote", "accept_quote", "create_deposit_invoice", "record_payment", "whatsapp_invoice", "create_purchase_orders", "start_job", "request_payment_followup", "send_approved_followup", "update_invoice", "void_invoice", "set_quote_followup", "set_quote_summary", "attach_chat_file", "draft_expense", ...DAY_WRITES]);

const str = (description: string) => ({ type: "string", description });
const num = (description: string) => ({ type: "number", description });

export const MANDY_ACTION_SCHEMAS: Record<string, { description: string; parameters: Record<string, unknown> }> = {
  open_last_quote: {
    description: "Open the most recent quote in Mandy's chat as a card with PDF and share buttons. Use for 'the last quote', 'latest quote', 'most recent quote', 'latest estimate'. No client name or quote number needed. Stay in the chat.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  open_latest_quote: {
    description: "Open the most recent quote in Mandy's chat as a card, the same one that sits at the top of the Quotes list by default. No name or number needed.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  open_top_quote: {
    description: "On the Quotes list: open the top row in the list's current sort and filters ('open the top one').",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  set_qty: {
    description: "Change a line's quantity on the open quote ('make the Samsung 2'). Kits/pipe lines change length in metres; labour changes hours.",
    parameters: { type: "object", properties: { item: str("Line as spoken, e.g. the Samsung, the kit in bedroom 1"), qty: num("New quantity / metres / hours") }, required: ["item", "qty"], additionalProperties: false },
  },
  set_line_price: {
    description: "Override one line's sell price excl. VAT ('set the Samsung price to 8000'). Below standard is allowed; below list needs on-screen confirmation.",
    parameters: { type: "object", properties: { item: str("Line as spoken"), price: num("New unit sell price excl. VAT") }, required: ["item", "price"], additionalProperties: false },
  },
  move_item: {
    description: "Move a line to another area; a unit's kit moves with it.",
    parameters: { type: "object", properties: { item: str("Line as spoken"), area: str("Target area name") }, required: ["item", "area"], additionalProperties: false },
  },
  duplicate_area: {
    description: "Copy an area and all its lines (units, kits, labour; same stored prices) to a new area. Use for 'duplicate/copy X as Y'. Never use add_area for this.",
    parameters: { type: "object", properties: { area: str("Area to copy"), new_name: str("Name for the copy (optional)") }, required: ["area"], additionalProperties: false },
  },
  describe_area: {
    description: "Set a short description on an area. Use for 'describe X as …'. Never use rename_area for this.",
    parameters: { type: "object", properties: { area: str("Area name"), description: str("Description text") }, required: ["area", "description"], additionalProperties: false },
  },
  add_note: {
    description: "Add a note to the quote or to one line. Use for 'add a note …' / 'note: …'. Never use add_area for notes.",
    parameters: { type: "object", properties: { target: { type: "string", enum: ["quote", "item"], description: "quote or item" }, item: str("Line as spoken, when target is item"), text: str("Note text") }, required: ["target", "text"], additionalProperties: false },
  },
  edit_install: {
    description: "Edit the standard install of an AC unit by role: kit length ('make the piping 3 metres'), kit swap ('use the three eighths half kit' → op kit_swap, sizes ['3/8','1/2']), bracket ('use a 550 bracket', 'flatback bracket'), quantities ('2 end caps', '2 lengths of 100 by 40'), 'add a bend', or remove roles ('no drain', 'remove the small trunking', 'install without trunking' — Confirm card). Two units → the app shows chips. Trunking is quoted in METRES ('make the trunking 1.5 metres' → metres 1.5; '2 lengths of 100 by 40' → lengths 2 = 6 m). Drain is counted in supplier LENGTHS (1 × 4 m length).",
    parameters: { type: "object", properties: {
      op: { type: "string", enum: ["kit_length", "kit_swap", "bracket", "set_qty", "add_bend", "remove_roles"], description: "Edit type" },
      sizes: { type: "array", items: { type: "string" }, description: "Copper sizes for kit_swap, e.g. ['3/8','1/2']" },
      metres: { type: "number", description: "Metres: kit length (kit_length), or trunking metres for set_qty (drain metres are converted to lengths)" },
      lengths: { type: "number", description: "Supplier lengths the user said for set_qty ('two lengths' → 2); trunking becomes lengths × 3 m" },
      size: { type: "string", enum: ["450", "550", "650"], description: "Bracket size" },
      flatback: { type: "boolean", description: "Flatback bracket" },
      role: { type: "string", enum: ["trunking_main", "trunking_endcap", "trunking_small", "drain_pipe", "drain_bend"], description: "Role for set_qty" },
      qty: { type: "number", description: "Quantity: metres for trunking, lengths for drain, pieces for end caps/elbows" },
      roles: { type: "array", items: { type: "string" }, description: "Roles to remove (remove_roles)" },
      what: str("Spoken name of what is removed, e.g. drain"),
    }, required: ["op"], additionalProperties: false },
  },
  clear_quote: {
    description: "Empty the open quote: remove every line (units, kits, labour) in one go ('clear the quote', 'remove everything', 'start over'). Room names are kept unless include_areas=true ('…and the rooms too'). Always an on-screen Confirm card; undoable. Never loop remove_item for this.",
    parameters: { type: "object", properties: { include_areas: { type: "boolean", description: "Also remove the rooms/areas (keeps the default area)" } }, additionalProperties: false },
  },
  remove_area: {
    description: "Remove an area (room) from the open quote. If it has lines, the app shows them on a Confirm card.",
    parameters: { type: "object", properties: { area: str("Area name") }, required: ["area"], additionalProperties: false },
  },
  remove_note: {
    description: "Remove a quote note or an area note/description ('remove the note'). Never use remove_item for notes. Needs on-screen confirmation; several notes → the app shows chips.",
    parameters: { type: "object", properties: { target: { type: "string", enum: ["quote", "area"], description: "quote or area (optional)" }, match: str("Words from the note, or the area name (optional)") }, additionalProperties: false },
  },
  edit_note: {
    description: "Replace the text of a quote note or an area note ('change the note to …'). Several notes → chips.",
    parameters: { type: "object", properties: { target: { type: "string", enum: ["quote", "area"], description: "quote or area (optional)" }, match: str("Words from the old note, or the area name (optional)"), text: str("New note text") }, required: ["text"], additionalProperties: false },
  },
  undo_last_change: {
    description: "Undo Mandy's last change to this draft quote ('undo', 'undo that', 'take that back', 'revert the last change'). Refused if the quote was edited by hand since.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  run_plan: {
    description: "USE THIS for ANY sentence with 2 or more edits (e.g. area + unit + kit length + labour). Several quote edits from ONE request, in order, shown on ONE confirm card. Each step is {action, args} using the other quote actions (add_area, add_item_to_area, set_kit_length, set_labour_hours, set_qty, set_line_price, move_item, remove_item, duplicate_area, rename_area, describe_area, add_note).",
    parameters: {
      type: "object",
      properties: {
        steps: {
          type: "array",
          description: "Ordered steps",
          items: { type: "object", properties: { action: str("Action name"), args: { type: "object", description: "Arguments for that action" } }, required: ["action", "args"] },
        },
      },
      required: ["steps"],
      additionalProperties: false,
    },
  },
  open_quote: {
    description: "Open a quote by quote number, client, house, site, project, notes or line-item detail. You CAN search inside quote details. 'house number 18', 'house 18', 'H18' and 'unit 18' match House 18, including drafts. When the user refines a previous search, call this again with the new detail. Drops the quote card in chat so the user can view, PDF, WhatsApp or email it. Does not leave the chat.",
    parameters: { type: "object", properties: { ref: str("Quote number or detail as spoken"), client: str("Client name"), query: str("House, site, notes or other detail when refining a search") }, additionalProperties: false },
  },
  find_client: {
    description: "Look up a client by name, phone or email. Pass the name as heard. The app fuzzy-matches sounds-like names and shows the closest buttons in the chat panel.",
    parameters: { type: "object", properties: { query: str("Name, phone or email") }, required: ["query"], additionalProperties: false },
  },
  create_quote_for_client: {
    description: "Create a new draft quote for a client id returned by find_client, then open it.",
    parameters: { type: "object", properties: { client_id: str("Client id") }, required: ["client_id"], additionalProperties: false },
  },
  add_area: {
    description: "Add an empty area (room) to the open quote. Not for notes, descriptions or copies.",
    parameters: { type: "object", properties: { name: str("Area name, e.g. Main bedroom") }, required: ["name"], additionalProperties: false },
  },
  rename_area: {
    description: "Rename an area on the open quote. Not for descriptions.",
    parameters: { type: "object", properties: { area: str("Current area name (optional — the app resolves 'this area', 'General', the only area, or asks)"), new_name: str("New name") }, required: ["new_name"], additionalProperties: false },
  },
  add_item_to_area: {
    description: "Add a catalog product to an area of the open quote. AC units automatically get their piping kit. If the user named no area, omit area (the app asks); never guess General.",
    parameters: {
      type: "object",
      properties: { area: str("Area name"), query: str("Product words as spoken, e.g. Samsung 24000 inverter"), quantity: num("Quantity, default 1") },
      required: ["query"],
      additionalProperties: false,
    },
  },
  set_kit_length: {
    description: "Set the piping kit length in metres (in an area, or the only kit on the quote).",
    parameters: { type: "object", properties: { area: str("Area name"), item: str("Kit as spoken, e.g. the 12K kit (optional)"), metres: num("Metres") }, required: ["metres"], additionalProperties: false },
  },
  set_labour_hours: {
    description: "Add to (mode=add) or set (mode=set) hourly labour on an area of the open quote, e.g. 'add 3 hours labour to main bedroom'. Also changes the labour RATE: 'make the labour rate 750' → {rate:750} (hours optional when rate is given). Hours in 0.5 steps; rate optional (defaults to the saved/standard rate).",
    parameters: { type: "object", properties: { area: str("Area name (optional when the quote has one labour row)"), hours: num("Hours (optional when only the rate changes)"), rate: num("Rate per hour excl. VAT (optional)"), mode: { type: "string", enum: ["add", "set"], description: "'add N hours' → add (increment); 'set / make it N hours' → set" } }, required: [], additionalProperties: false },
  },
  remove_labour: {
    description: "Remove the labour row from an area ('remove the labour from bedroom 1'), or every labour row with all=true ('remove all the labour'). Always an on-screen Confirm card. Never use remove_item for labour.",
    parameters: { type: "object", properties: { area: str("Area name"), all: { type: "boolean", description: "Remove labour from every area" } }, additionalProperties: false },
  },
  read_install: {
    description: "Read out a unit's standard install (kit size + length, bracket, trunking, drain, elbows). Read-only. Use for checking questions: 'is the bracket 650?', 'what kit is on it?', 'is that one length?'. NEVER edit_install for a question.",
    parameters: { type: "object", properties: { item: str("Unit or area as spoken (optional)") }, additionalProperties: false },
  },
  read_labour: {
    description: "Read out the labour on the open quote (hours, rate and total per area). Read-only.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  remove_item: {
    description: "Remove a line from the open quote (needs on-screen confirmation). Removing a unit asks whether to remove its kit too.",
    parameters: { type: "object", properties: { item: str("Line as spoken, name or product code") }, required: ["item"], additionalProperties: false },
  },
  generate_quote_pdf: {
    description: "Generate / download the PDF of the open quote.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  open_last_invoice: {
    description: "Open the most recent invoice in Mandy's chat as a card with PDF and share buttons. Use for 'the last invoice we did', 'latest invoice', 'most recent invoice', 'the last invoice we sent'. No client name or invoice number needed. Stay in the chat.",
    parameters: { type: "object", properties: { sent: { type: "boolean", description: "True when they asked for the last invoice we sent" } }, additionalProperties: false },
  },
  open_latest_invoice: {
    description: "Open the most recent invoice in Mandy's chat as a card, the same one that sits at the top of the Invoices list by default. No name or number needed.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  open_invoice: {
    description: "Open an invoice in Mandy's chat as a card with PDF and share buttons. Stay in the chat. Search by invoice number, client, house, site, project, notes or line-item detail. You CAN search inside invoice details. 'house number 18', 'house 18', 'H18' and 'unit 18' match House 18, including drafts and older invoices. When the user refines a previous search, call this again with the new detail. For 'the last invoice' / 'latest invoice' call open_last_invoice instead. If they named no invoice and no client, omit ref and client — the app opens the latest invoice.",
    parameters: { type: "object", properties: { ref: str("Invoice number or detail as spoken, or omit for the latest invoice"), client: str("Client name"), query: str("House, site, notes or other detail when refining a search") }, additionalProperties: false },
  },
  open_last_job: {
    description: "Open the most recent job. Use for 'the last job', 'latest job', 'most recent job'. No client name needed.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  open_last_client: {
    description: "Open the most recently updated client. Use for 'the most recent client', 'latest client', 'last customer'. No name needed.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  update_invoice: {
    description: "Change an invoice note or due date. Always shows a Confirm card first. Nothing is written until the user taps Confirm.",
    parameters: { type: "object", properties: { invoice_id: str("Invoice uuid, or omit for the invoice open in chat"), notes: str("New invoice note"), due_date: str("Due date YYYY-MM-DD") }, additionalProperties: false },
  },
  void_invoice: {
    description: "Void a draft or sent invoice that has no payments. Admin only. Keeps the invoice number. Always shows a Confirm card first. If the invoice has payments, say to use a credit note instead. Never delete or renumber.",
    parameters: { type: "object", properties: { invoice_id: str("Invoice uuid, or omit for the invoice open in chat"), reason: str("Why the invoice is being voided") }, required: ["reason"], additionalProperties: false },
  },
  set_quote_followup: {
    description: "Set the quote follow-up date. Always shows a Confirm card first.",
    parameters: { type: "object", properties: { quote_id: str("Quote uuid, or omit for the quote open in chat"), date: str("Follow-up date YYYY-MM-DD") }, required: ["date"], additionalProperties: false },
  },
  set_quote_summary: {
    description: "Set the client-facing quote description. Always shows a Confirm card first.",
    parameters: { type: "object", properties: { quote_id: str("Quote uuid, or omit for the quote open in chat"), text: str("Client-facing description") }, required: ["text"], additionalProperties: false },
  },
  show_deposit_due: {
    description: "Read back the deposit due / paid state for the open quote, or a named quote. Read-only.",
    parameters: { type: "object", properties: { quote_ref: str("Quote number or client name; omit for the open quote") }, additionalProperties: false },
  },
  create_deposit_invoice: {
    description: "Create the deposit invoice for an accepted quote (always needs on-screen confirmation).",
    parameters: { type: "object", properties: { quote_ref: str("Quote number or client name; omit for the open quote") }, additionalProperties: false },
  },
  open_calendar_day: {
    description: "Open the schedule calendar on a day: today, tomorrow, a weekday, or a date like 3 October.",
    parameters: { type: "object", properties: { date: str("The day as spoken") }, required: ["date"], additionalProperties: false },
  },
  list_todays_jobs: {
    description: "List today's scheduled jobs.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  open_live_map: {
    description: "Open the live jobs map. If the user names a job status, pass it in status (or use filter_map_by_status).",
    parameters: { type: "object", properties: { status: str("Optional status as spoken, e.g. in progress") }, additionalProperties: false },
  },
  filter_map_by_status: {
    description: "Show only one job status on the live map (e.g. pending, claimed, in progress, completed).",
    parameters: { type: "object", properties: { status: str("Status as spoken") }, required: ["status"], additionalProperties: false },
  },
  read_quote_total: {
    description: "Read the open quote's totals. Never use this for a question about a photo, picture, image or brochure.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  navigate_to: {
    description: "Open a Field Lynk page or record from what the user said. Use for dashboard/home, leads, quotes, invoices, jobs, dispatch, calendar, clients, stock, reports, team, settings, yard, map, and 'open Hennie's quote' or 'show invoice INV-045'. Pass their words as utterance. The app picks a real route and refuses pages this login cannot open. Several matches come back as choices — do not guess. Never invent a URL.",
    parameters: {
      type: "object",
      properties: {
        utterance: str("The request in the user's words"),
        page: str("Page name when already clear, e.g. invoices"),
        entity: { type: "string", enum: ["quote", "invoice", "client", "job"], description: "Record type" },
        query: str("Quote number, invoice number, or name"),
        record_id: str("Id from a previous choice"),
        reference: str("Document number only, e.g. Q-2026-0063"),
      },
      additionalProperties: false,
    },
  },
  read_quote_line_images: {
    description: "Read-only. Why a product photo or brochure is or isn't showing on the open quote ('why isn't the AR40 photo showing', 'does the Samsung have a brochure'). Lists lines and whether each has a catalogue image, a ready card photo (product_media image_status ready), and an approved brochure (product_media status approved). Never use read_quote_total for this.",
    parameters: { type: "object", properties: { focus: str("Product or model the user named, e.g. AR40. Optional.") }, additionalProperties: false },
  },
  handoff_to_designer: {
    description: "Send a floor plan, sketch, PDF or room brief to the design desk. Use for plans, drawings, layouts and 'design this'. Mandy does not draw. Pass the brief in the user's words, plus client name if known. The desk works in the background.",
    parameters: { type: "object", properties: { brief: str("What to design, in the user's words"), client: str("Client name if known") }, required: ["brief"], additionalProperties: false },
  },
  revise_design: {
    description: "Send a change back to the design desk for the current drawing ('move the bedroom 2 unit to the window wall', 'make the lounge 18k'). Creates the next revision.",
    parameters: { type: "object", properties: { change: str("The change in the user's words") }, required: ["change"], additionalProperties: false },
  },
  attach_chat_file: {
    description: "Attach the latest chat photo or drawing to a job, quote or client record. Always a Confirm card. Nothing is saved until Confirm.",
    parameters: { type: "object", properties: { target: { type: "string", enum: ["job", "quote", "client"], description: "Where to attach" }, query: str("Job, quote or client as spoken") }, required: ["target"], additionalProperties: false },
  },
  draft_expense: {
    description: "Draft an expense from a receipt or supplier invoice. Always a Confirm card. Amounts must come from the receipt, never invented.",
    parameters: { type: "object", properties: { supplier: str("Supplier name"), date: str("YYYY-MM-DD"), amount_incl: num("Amount including VAT"), reference: str("Invoice or receipt number") }, required: ["amount_incl"], additionalProperties: false },
  },
};

export function toolsFor(names: string[]) {
  return names
    .filter((n) => MANDY_ACTION_SCHEMAS[n] || WORK_ACTION_SCHEMAS[n] || DAY_ACTION_SCHEMAS[n])
    .map((n) => ({ type: "function", function: { name: n, ...(MANDY_ACTION_SCHEMAS[n] || WORK_ACTION_SCHEMAS[n] || DAY_ACTION_SCHEMAS[n]) } }));
}

export const fmtRand = (n: number) =>
  `R${Number(n || 0).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/,/g, ".").replace(/\u00a0/g, " ")}`;
