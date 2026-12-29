/** Demo shots for the Super-Admin Console. Fixture people only — not live staff. */
import { useSearchParams } from "react-router-dom";
import AdminSuperConsolePage from "@/pages/admin/AdminSuperConsolePage";
import Footer from "@/components/Footer";
import { SUPER_ADMIN_FIXTURE } from "@/lib/superAdminFixture";
import type { SuperAdminTab } from "@/lib/superAdmin";

export default function SuperAdminHarness() {
  const [params] = useSearchParams();
  const shot = params.get("shot") || "users";
  const tab: SuperAdminTab =
    shot === "inspect" ? "companies"
      : shot === "ops" ? "features"
        : shot === "errors" ? "errors"
          : shot === "audit" ? "audit"
            : shot === "applications" ? "applications"
              : "users";
  return (
    <div className="min-h-screen bg-[#eef2f5] pb-16 text-[#0F2A44]" data-testid="super-admin-harness">
      <header className="flex items-center justify-between px-3 text-white" style={{ height: 48, background: "#136386" }}>
        <b>Field Lynk · Super-Admin</b>
        <small className="text-caption font-semibold text-[#F5C400]">Demo harness — not live data</small>
      </header>
      {shot === "ops" ? (
        <div className="space-y-6">
          <AdminSuperConsolePage fixture={SUPER_ADMIN_FIXTURE} initialTab="features" />
          <AdminSuperConsolePage fixture={SUPER_ADMIN_FIXTURE} initialTab="errors" />
          <AdminSuperConsolePage fixture={SUPER_ADMIN_FIXTURE} initialTab="audit" />
        </div>
      ) : (
        <AdminSuperConsolePage
          fixture={SUPER_ADMIN_FIXTURE}
          initialTab={tab}
          initialInspectCompanyId={shot === "inspect" ? "c-cape" : undefined}
        />
      )}
      <Footer />
    </div>
  );
}
