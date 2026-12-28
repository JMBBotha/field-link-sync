/**
 * Signed-out phone fixture for the staff top bar.
 * /dev/mobile-header is treated as Home (no back arrow).
 * /dev/mobile-header/invoices is a sub-page (back arrow shows).
 * Add ?previewWho=admin so the Johan Admin pill paints without a live session.
 */
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import NewAdminHeader from "@/components/admin/NewAdminHeader";
import "@/components/v8/v8.css";

export default function MobileHeaderFixture() {
  const { pathname } = useLocation();
  const home = pathname === "/dev/mobile-header";
  useEffect(() => {
    document.documentElement.classList.add("v7-shell");
    return () => document.documentElement.classList.remove("v7-shell");
  }, []);
  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#1b2838]" data-testid={home ? "header-fixture-home" : "header-fixture-sub"}>
      <NewAdminHeader
        v7
        pageTitle={home ? "Home" : "Invoices"}
        onSearch={() => undefined}
        onCreateLead={() => undefined}
        resolvedTheme="dark"
        toggleTheme={() => undefined}
      />
      <p className="px-3 py-3 text-sm text-white/80">
        {home ? "Home fixture — back arrow stays hidden." : "Sub-page fixture — back arrow shows."}
      </p>
    </div>
  );
}
