/**
 * Admin > Unit content tabs.
 * The badge and the list both go through matchesUnitContentFilter, so the count cannot drift from the rows.
 * A photo is ready to review only when image_url is stored. image_status alone is not a photo
 * (a needs_cutout draft with a null image_url has nothing to look at).
 */

export interface UnitContentReviewRow {
  status?: string | null;
  image_url?: string | null;
}

export const UNIT_CONTENT_FILTERS = ["todo", "needs_photo", "approved", "all"] as const;
export type UnitContentFilter = (typeof UNIT_CONTENT_FILTERS)[number];

/** Stored photo a reviewer can look at. Blank and missing URLs are not a photo. */
export function hasReviewPhoto(row: { image_url?: string | null } | null | undefined): boolean {
  return typeof row?.image_url === "string" && row.image_url.trim().length > 0;
}

/** Shared predicate for a Unit content tab badge and the rows that tab lists. */
export function matchesUnitContentFilter(row: UnitContentReviewRow, filter: UnitContentFilter): boolean {
  const unapproved = row.status !== "approved";
  const photo = hasReviewPhoto(row);
  if (filter === "todo") return unapproved && photo;
  if (filter === "needs_photo") return unapproved && !photo;
  if (filter === "approved") return row.status === "approved";
  return true;
}

export function filterUnitContent<T extends UnitContentReviewRow>(rows: readonly T[], filter: UnitContentFilter): T[] {
  return rows.filter((row) => matchesUnitContentFilter(row, filter));
}

/** Same predicate as filterUnitContent, once per tab. */
export function countUnitContent<T extends UnitContentReviewRow>(rows: readonly T[]): Record<UnitContentFilter, number> {
  return {
    todo: filterUnitContent(rows, "todo").length,
    needs_photo: filterUnitContent(rows, "needs_photo").length,
    approved: filterUnitContent(rows, "approved").length,
    all: filterUnitContent(rows, "all").length,
  };
}

export function unitContentEmptyMessage(filter: UnitContentFilter): string {
  switch (filter) {
    case "todo":
      return "Nothing to approve. Drafts without a photo are under Needs a photo.";
    case "needs_photo":
      return "No drafts are waiting for a photo.";
    case "approved":
      return "No unit cards have been approved yet.";
    case "all":
      return "No unit content yet.";
  }
}

/** Tab a deep link should open. Approved cards stay on All, as before. */
export function unitContentTabForRow(row: UnitContentReviewRow): UnitContentFilter {
  if (row.status === "approved") return "all";
  return hasReviewPhoto(row) ? "todo" : "needs_photo";
}
