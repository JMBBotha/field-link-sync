import type { MouseEvent, ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";

/** Staff Home: technicians land on Field Today, everyone else on Admin Home.
 *  The archived client workspace keeps its own dashboard as Home. */
export function staffHomePath(pathname: string): string {
  if (pathname.startsWith("/field")) return "/field";
  const client = /^\/client\/([^/]+)/.exec(pathname);
  if (client) return `/client/${client[1]}/dashboard`;
  return "/admin";
}

/** Company / 0800-BE-COOL mark. Tap always returns to Home and can close a drawer. */
export function HomeLogoLink({
  children,
  className,
  onNavigate,
  "data-testid": testId,
}: {
  children: ReactNode;
  className?: string;
  onNavigate?: () => void;
  "data-testid"?: string;
}) {
  const { pathname } = useLocation();
  const to = staffHomePath(pathname);
  return (
    <Link
      to={to}
      aria-label="Go to Home"
      title="Home"
      data-testid={testId}
      onClick={(_event: MouseEvent<HTMLAnchorElement>) => { onNavigate?.(); }}
      className={cn("inline-flex shrink-0 cursor-pointer items-center", className)}
    >
      {children}
    </Link>
  );
}
