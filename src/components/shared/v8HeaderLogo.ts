/**
 * Company mark in the V8 top bar (admin, sales, and tech).
 *
 * PR #207 (0c3d1b2c) lifted this bar to full width and hid the sidebar
 * logo images inside .v8-richer-halo, but the header mark stayed
 * `lg:hidden`. Desktop then had no company logo. The mark is shown at
 * every width, object-contain, and as tall as the 4.5rem bar allows.
 *
 * Sidebar layout preview: from lg up the bar is 64px (the same height as the
 * sidebar's logo band, so the two read as one L-shape) and the logo is shown here
 * only while the sidebar is collapsed to the 88px rail (NewAdminHeader).
 *
 * Phones: the mark stays readable and vertically centred, but is sized so the
 * bell, user pill, and More control stay fully on a 375–390px bar.
 */
export const V8_HEADER_ROW_CLASS =
  "flex h-[4.5rem] min-w-0 items-center gap-2 px-3 max-md:gap-1.5 sm:px-4 lg:h-16";

export const V8_HEADER_LOGO_CLASS =
  "h-16 w-auto max-w-[10rem] min-w-0 shrink object-contain object-left max-md:h-11 max-md:max-h-11 max-md:min-w-[7rem] max-md:max-w-[9.5rem] sm:max-w-[16rem] lg:h-12 lg:max-w-[20rem] lg:shrink-0";
