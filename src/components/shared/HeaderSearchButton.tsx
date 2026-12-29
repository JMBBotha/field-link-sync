import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

/** Modifier shown in the header Search hint. ⌘ on Apple, Ctrl elsewhere. */
export function headerSearchShortcut(platform = typeof navigator === "undefined" ? "" : navigator.platform, userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent): string {
  const apple = /Mac|iPhone|iPad|iPod/.test(platform) || /Mac OS X/.test(userAgent);
  return apple ? "⌘K" : "Ctrl K";
}

/**
 * One rounded Search pill for the sky-blue V8 / Classic top bar.
 * Icon-only on phones (40px tap target). The shortcut hint sits inside
 * the pill and only shows on large, fine-pointer screens — never as its
 * own chip.
 */
export default function HeaderSearchButton({ onSearch, className }: { onSearch: () => void; className?: string }) {
  const shortcut = headerSearchShortcut();
  return (
    <button
      type="button"
      data-testid="header-search"
      onClick={onSearch}
      title={`Search (${shortcut})`}
      aria-label={`Search (${shortcut})`}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--brand-bar-pill)] text-white hover:bg-[var(--brand-bar-pill-hover)] hover:text-white",
        "min-h-[44px] min-w-[44px] sm:min-h-[44px] sm:w-auto sm:w-auto sm:gap-1.5 sm:px-3",
        className,
      )}
    >
      <Search className="h-4 w-4 shrink-0" />
      <span className="hidden text-xs font-medium sm:inline">Search</span>
      <kbd className="ml-1 hidden rounded bg-black/10 px-1.5 py-0.5 text-caption font-medium text-white [@media(min-width:1024px)_and_(pointer:fine)]:inline">
        {shortcut}
      </kbd>
    </button>
  );
}
