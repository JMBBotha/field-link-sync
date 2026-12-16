/**
 * Empty-state wording (design 06, 16 Dec 2026): say why the list is empty and offer the next action.
 * Pure so the copy is tested; components only render it.
 */
export type EmptyCopy<A extends string = string> = { title: string; why: string; action: A | null; actionLabel: string | null };

export type JobsEmptyAction = "add" | "show-all";
export function jobsEmptyCopy(filter: string, total: number): EmptyCopy<JobsEmptyAction> {
  if (total === 0) return { title: "Nothing booked", why: "No jobs are scheduled for this day yet. Book an accepted quote or add a job.", action: "add", actionLabel: "Add job" };
  const name: Record<string, string> = { on_site: "on site", booked: "booked and waiting", late: "running late", done: "done" };
  if (filter === "late") return { title: "Nothing running late", why: `All ${total} job${total === 1 ? " is" : "s are"} on time.`, action: "show-all", actionLabel: "Show all jobs" };
  return { title: `No jobs ${name[filter] || "here"}`, why: `None of the ${total} job${total === 1 ? "" : "s"} in this view ${total === 1 ? "is" : "are"} ${name[filter] || "in this filter"} right now.`, action: "show-all", actionLabel: "Show all jobs" };
}

export type QuotesEmptyAction = "create" | "clear-search" | "everyone" | "all";
const TAB_WHY: Record<string, string> = {
  draft: "Every quote has been sent. Start a new one when a lead is ready.",
  sent: "No quotes are waiting for the client to open them.",
  viewed: "No client has opened a quote without answering.",
  accepted: "No accepted quotes in this list yet.",
  expired: "No quotes have gone past their valid-until date.",
  lost: "No quotes were declined.",
};
export function quotesEmptyCopy(o: { search: string; archived: boolean; tab: string; mine: boolean; total: number }): EmptyCopy<QuotesEmptyAction> {
  if (o.search.trim()) return { title: `No quotes match "${o.search.trim()}"`, why: "Search looks at the client, reference, phone and address. Check the spelling or search for less.", action: "clear-search", actionLabel: "Clear search" };
  if (o.archived) return { title: "No archived quotes", why: "Archived quotes stay here until you unarchive them.", action: "all", actionLabel: "Show all quotes" };
  if (o.total === 0 && o.mine) return { title: "You have no quotes yet", why: "Only quotes where you are the sales person show here.", action: "everyone", actionLabel: "Show everyone's" };
  if (o.total === 0) return { title: "No quotes yet", why: "Quotes you create from a lead or a site visit show here.", action: "create", actionLabel: "Create a quote" };
  const label = o.tab.charAt(0).toUpperCase() + o.tab.slice(1);
  return { title: `Nothing in ${label}`, why: TAB_WHY[o.tab] || "Nothing matches this filter.", action: "all", actionLabel: "Show all quotes" };
}

const COL_WHY: Record<string, string> = {
  quote: "No quotes are sent and waiting. Drafts don't count until they're sent.",
  accepted: "No accepted quotes waiting to be booked.",
  booked: "No booked jobs from quotes right now.",
  invoiced: "No invoices waiting for payment.",
  paid: "No paid deals in this view yet.",
};
export function pipelineColEmpty(col: string): string {
  return COL_WHY[col] || "Nothing in this stage.";
}
