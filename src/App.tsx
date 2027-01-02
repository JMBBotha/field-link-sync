import { Suspense } from "react";
import { lazyRetry } from "@/lib/chunkReload";
import { Toaster } from "@/components/ui/toaster";
import { RoutePageSkeleton } from "@/components/ui/skeletons";
import LiquidGlassFilters from "@/components/shared/LiquidGlassFilters";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryDefaults } from "@/lib/queryDefaults";
import { EntityRealtimeSync } from "@/hooks/useEntityRealtimeSync";
import ZoomableViewport from "@/components/shared/ZoomableViewport";
import ScrollManager from "@/components/ScrollManager";
import StatusBarChrome from "@/components/shared/StatusBarChrome";
import RubberBandManager from "@/components/RubberBandManager";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { OfflineProvider } from "@/contexts/OfflineContext";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { MandyActionsProvider } from "@/lib/mandy/registry";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import ErrorBoundary from "@/components/ErrorBoundary";
import RequireRole from "@/components/RequireRole";
import SalesRepFieldRedirect from "@/components/SalesRepFieldRedirect";
import RequireOwner from "@/components/RequireOwner";
import RequirePlatformOwner from "@/components/RequirePlatformOwner";
import { OfflineBanner } from "@/components/OfflineBanner";
import VersionBanner from "@/components/VersionBanner";
import IdleLogoutGate from "@/components/IdleLogoutGate";

// Lazy-loaded chrome overlays (non-blocking on initial paint)
const MandyDock = lazyRetry(() => import("@/components/mandy/MandyDock"));
const LocationShareRuntime = lazyRetry(() => import("@/components/availability/LocationShareRuntime"));
const LocationShareCard = lazyRetry(() => import("@/components/availability/LocationShareCard").then((m) => ({ default: m.LocationShareCard })));

// Lazy-loaded core & dev harness pages
const Index = lazyRetry(() => import("./pages/Index"));
const Auth = lazyRetry(() => import("./pages/Auth"));
const FieldAgent = lazyRetry(() => import("./pages/FieldAgent"));
const NotFound = lazyRetry(() => import("./pages/NotFound"));
const RoleHomeHarness = lazyRetry(() => import("./pages/RoleHomeHarness"));
const SidebarFitHarness = lazyRetry(() => import("./pages/SidebarFitHarness"));
const ClientDetailsHarness = lazyRetry(() => import("./pages/ClientDetailsHarness"));
const AdminHomePreviewFixture = lazyRetry(() => import("./pages/AdminHomePreviewFixture"));
const MobileHeaderFixture = lazyRetry(() => import("./pages/MobileHeaderFixture"));
const CashHealthPreviewFixture = lazyRetry(() => import("./pages/CashHealthPreviewFixture"));
const BookJobHarness = lazyRetry(() => import("./pages/BookJobHarness"));
const BookingDetailHarness = lazyRetry(() => import("./pages/BookingDetailHarness"));
const TeamNoLoginHarness = lazyRetry(() => import("./pages/TeamNoLoginHarness"));
const SalesTechHarness = lazyRetry(() => import("./pages/SalesTechHarness"));
const PriceListSheetHarness = lazyRetry(() => import("./pages/PriceListSheetHarness"));
const SignupNoticeHarness = lazyRetry(() => import("./pages/SignupNoticeHarness"));
const MandyDockHarness = lazyRetry(() => import("./pages/MandyDockHarness"));
const MandyNavHarness = lazyRetry(() => import("./pages/MandyNavHarness"));
const ArchiveGapsHarness = lazyRetry(() => import("./pages/ArchiveGapsHarness"));
const HangupFollowupHarness = lazyRetry(() => import("./pages/HangupFollowupHarness"));
const AssignRepHarness = lazyRetry(() => import("./pages/AssignRepHarness"));
const PoOrderHarness = lazyRetry(() => import("./pages/PoOrderHarness"));
const NewLeadsHarness = lazyRetry(() => import("./pages/NewLeadsHarness"));
const DocumentChoiceHarness = lazyRetry(() => import("./pages/DocumentChoiceHarness"));
const SuperAdminHarness = lazyRetry(() => import("./pages/SuperAdminHarness"));
const PublicVisitPrepPage = lazyRetry(() => import("./pages/PublicVisitPrepPage"));
const PreVisitBriefPreviewHarness = lazyRetry(() => import("./pages/PreVisitBriefPreviewHarness"));

// Lazy-loaded admin pages
const AdminHomePage = lazyRetry(() => import("./pages/admin/AdminHomePage"));
const AdminYardPage = lazyRetry(() => import("./pages/admin/AdminYardPage"));
const AdminMapPage = lazyRetry(() => import("./pages/admin/AdminMapPage"));
const AdminQuotesPage = lazyRetry(() => import("./pages/admin/AdminQuotesPage"));
const AdminEstimateDetailPage = lazyRetry(() => import("./pages/admin/AdminEstimateDetailPage"));
const AdminProposalsPage = lazyRetry(() => import("./pages/admin/AdminProposalsPage"));
const AdminInvoicesPage = lazyRetry(() => import("./pages/admin/AdminInvoicesPage"));
const AdminImportPage = lazyRetry(() => import("./pages/admin/AdminImportPage"));
const AdminHelpPage = lazyRetry(() => import("./pages/admin/AdminHelpPage"));
const AdminJobsHubPage = lazyRetry(() => import("./pages/admin/AdminJobsHubPage"));
const JobsDispatchRedirect = lazyRetry(() => import("./pages/admin/AdminJobsHubPage").then((m) => ({ default: m.JobsDispatchRedirect })));
const DispatchCalendarRedirect = lazyRetry(() => import("./pages/admin/AdminJobsHubPage").then((m) => ({ default: m.DispatchCalendarRedirect })));
const AdminVisitsPage = lazyRetry(() => import("./pages/admin/AdminVisitsPage").then((m) => ({ default: m.AdminVisitsPage })));
const AdminVisitDetailPage = lazyRetry(() => import("./pages/admin/AdminVisitsPage").then((m) => ({ default: m.AdminVisitDetailPage })));

// FreshBooks multi-tenant & section tabs
const CompanyProvider = lazyRetry(() => import("./providers/CompanyProvider").then((m) => ({ default: m.CompanyProvider })));
const V8SectionTabs = lazyRetry(() => import("./components/v8/V8SectionTabs"));
const CustomerPortal = lazyRetry(() => import("./pages/CustomerPortal"));
const SiteSurveyPage = lazyRetry(() => import("./pages/admin/SiteSurveyPage"));
const FieldHome = lazyRetry(() => import("./pages/FieldHome"));
const SiteSurveyReportPage = lazyRetry(() => import("./pages/SiteSurveyReportPage"));
const AdminMoneyPage = lazyRetry(() => import("./pages/admin/AdminMoneyPage"));
const AdminMyCommissionPage = lazyRetry(() => import("./pages/admin/AdminMyCommissionPage"));
const AdminRepSchedulePage = lazyRetry(() => import("./pages/admin/AdminRepSchedulePage"));
const AdminCommissionsPage = lazyRetry(() => import("./pages/admin/AdminCommissionsPage"));
const MySignaturePage = lazyRetry(() => import("./pages/admin/MySignaturePage"));
const FieldEarningsPage = lazyRetry(() => import("./pages/FieldEarningsPage"));
const CustomerFeedbackForm = lazyRetry(() => import("./components/CustomerFeedbackForm"));
const CustomerInvoiceView = lazyRetry(() => import("./components/CustomerInvoiceView"));
const UnifiedOnboarding = lazyRetry(() => import("./pages/UnifiedOnboarding"));
const IndependentSignup = lazyRetry(() => import("./pages/IndependentSignup"));
const SetPassword = lazyRetry(() => import("./pages/SetPassword"));
const PendingApproval = lazyRetry(() => import("./pages/PendingApproval"));
const ClientProposalView = lazyRetry(() => import("./components/client/ClientProposalView"));
const QuotePreviewRedirect = lazyRetry(() => import("./pages/admin/QuotePreviewRedirect"));
const ClientQuoteBundleView = lazyRetry(() => import("./components/client/ClientQuoteBundleView"));
const UnitBrochurePage = lazyRetry(() => import("./pages/public/UnitBrochurePage"));
const ContractorApplyPage = lazyRetry(() => import("./pages/public/ContractorApplyPage"));
const PublicStatement = lazyRetry(() => import("./pages/PublicStatement"));
const AdminExpensesPage = lazyRetry(() => import("./pages/admin/AdminExpensesPage"));
const AdminBankPage = lazyRetry(() => import("./pages/admin/AdminBankPage"));
const AdminSupplierBillsPage = lazyRetry(() => import("./pages/admin/AdminSupplierBillsPage"));
const AdminPaymentFollowupsPage = lazyRetry(() => import("./pages/admin/AdminPaymentFollowupsPage"));
const AdminCompanyPlansPage = lazyRetry(() => import("./pages/admin/AdminCompanyPlansPage"));
const AdminSuperConsolePage = lazyRetry(() => import("./pages/admin/AdminSuperConsolePage"));
const AdminProjectsPage = lazyRetry(() => import("./pages/admin/AdminProjectsPage"));
const AdminCashflowPage = lazyRetry(() => import("./pages/admin/AdminCashflowPage"));
const AdminCashHealthPage = lazyRetry(() => import("./pages/admin/AdminCashHealthPage"));
const V8FieldShell = lazyRetry(() => import("./components/v8/V8FieldShell"));
const AdminLayout = lazyRetry(() => import("./components/admin/AdminLayout"));
const MyBasePage = lazyRetry(() => import("./pages/MyBasePage"));
const AdminQuoteBuilderPageUnified = lazyRetry(() => import("./pages/admin/AdminQuoteBuilderPageUnified"));
import LegacyBuilderRedirect from "./components/routing/LegacyBuilderRedirect";
const AdminCatalogPage = lazyRetry(() => import("./pages/admin/AdminCatalogPage"));
const AdminUnassignedQueuePage = lazyRetry(() => import("./pages/admin/AdminUnassignedQueuePage"));
const AdminRequestsPage = lazyRetry(() => import("./pages/admin/AdminRequestsPage"));
const AdminJobsMapPage = lazyRetry(() => import("./pages/admin/AdminJobsMapPage"));
const AdminMaintenancePage = lazyRetry(() => import("./pages/admin/AdminMaintenancePage"));
const AdminCustomersPage = lazyRetry(() => import("./pages/admin/AdminCustomersPage"));
const AdminCustomerDetailPage = lazyRetry(() => import("./pages/admin/AdminCustomerDetailPage"));
const AdminJobDetailPage = lazyRetry(() => import("./pages/admin/AdminJobDetailPage"));
const AdminBookingDetailPage = lazyRetry(() => import("./pages/admin/AdminBookingDetailPage"));
const AdminMyJobsPage = lazyRetry(() => import("./pages/admin/AdminMyJobsPage"));
const AdminMyAppointmentsPage = lazyRetry(() => import("./pages/admin/AdminMyAppointmentsPage"));
const AdminPriceListsPage = lazyRetry(() => import("./pages/admin/AdminPriceListsPage"));
const AdminOssExtrasPage = lazyRetry(() => import("./pages/admin/AdminOssExtrasPage"));
const FieldSchedulePage = lazyRetry(() => import("./pages/FieldSchedulePage"));
const FieldJobSheetPage = lazyRetry(() => import("./pages/FieldJobSheetPage"));
const FieldHousesPage = lazyRetry(() => import("./pages/FieldHousesPage"));
const FieldHousePage = lazyRetry(() => import("./pages/FieldHousePage"));
const ReportBuilder = lazyRetry(() => import("./components/reports/ReportBuilder"));
const AnalyticsDashboard = lazyRetry(() => import("./components/analytics/AnalyticsDashboard"));
const AdminNotificationSettings = lazyRetry(() => import("./components/AdminNotificationSettings"));
const AdminChangeRequestsPage = lazyRetry(() => import("./pages/admin/AdminChangeRequestsPage"));
const AdminNotificationsPage = lazyRetry(() => import("./pages/NotificationsPage").then((m) => ({ default: m.AdminNotificationsPage })));
const FieldNotificationsPage = lazyRetry(() => import("./pages/NotificationsPage").then((m) => ({ default: m.FieldNotificationsPage })));
const AuditLogViewer = lazyRetry(() => import("./components/audit/AuditLogViewer"));
const AdminSettingsPage = lazyRetry(() => import("./components/AdminSettingsPage"));
const ServiceAgreements = lazyRetry(() => import("./components/ServiceAgreements"));
const AdminAdvancedReportsPage = lazyRetry(() => import("./pages/admin/AdminAdvancedReportsPage"));
const AccountsAgingReportPage = lazyRetry(() => import("./pages/admin/reports/AccountsAgingReportPage"));
const SalesByClientReportPage = lazyRetry(() => import("./pages/admin/reports/SalesByClientReportPage"));
const SalesByProductReportPage = lazyRetry(() => import("./pages/admin/reports/SalesByProductReportPage"));
const VatSummaryReportPage = lazyRetry(() => import("./pages/admin/reports/VatSummaryReportPage"));
const AdminTeamPage = lazyRetry(() => import("./pages/admin/AdminTeamPage"));
const AdminAreasPage = lazyRetry(() => import("./pages/admin/AdminAreasPage"));
const AdminSuppliersPage = lazyRetry(() => import("./pages/admin/AdminSuppliersPage"));
const AdminSupplierDocsPage = lazyRetry(() => import("./pages/admin/AdminSupplierDocsPage"));
const AdminHousekeepingPage = lazyRetry(() => import("./pages/admin/AdminHousekeepingPage"));
const AdminStockCountPage = lazyRetry(() => import("./pages/admin/AdminStockCountPage"));
const AdminVanStockPage = lazyRetry(() => import("./pages/admin/AdminVanStockPage"));
const AdminCompanyToolsPage = lazyRetry(() => import("./pages/admin/AdminCompanyToolsPage"));
const MyToolsPage = lazyRetry(() => import("./pages/field/MyToolsPage"));
const AdminWaldaProposalsPage = lazyRetry(() => import("./pages/admin/AdminWaldaProposalsPage"));
const AdminSpecialsPage = lazyRetry(() => import("./pages/admin/AdminSpecialsPage"));
const AdminConsumablesPage = lazyRetry(() => import("./pages/admin/AdminConsumablesPage"));
const AdminCallsPage = lazyRetry(() => import("./pages/admin/AdminCallsPage"));
const AdminPDFDocumentsPage = lazyRetry(() => import("./pages/admin/AdminPDFDocumentsPage"));
const AdminBrochuresPage = lazyRetry(() => import("./pages/admin/AdminBrochuresPage"));
const AdminUnitContentPage = lazyRetry(() => import("./pages/admin/AdminUnitContentPage"));
const FBLayout = lazyRetry(() => import("./components/freshbooks/FBLayout"));
const FBDashboard = lazyRetry(() => import("./components/freshbooks/FBDashboard"));
const FBInvoiceList = lazyRetry(() => import("./components/freshbooks/FBInvoiceList"));
const FBEstimatesList = lazyRetry(() => import("./components/freshbooks/FBEstimatesList"));
const FBExpensesList = lazyRetry(() => import("./components/freshbooks/FBExpensesList"));
const FBTimeTracking = lazyRetry(() => import("./components/freshbooks/FBTimeTracking"));
const FBContactsList = lazyRetry(() => import("./components/freshbooks/FBContactsList"));
const FBReports = lazyRetry(() => import("./components/freshbooks/FBReports"));
const FBPaymentsList = lazyRetry(() => import("./components/freshbooks/FBPaymentsList"));
const FBClientPortal = lazyRetry(() => import("./components/freshbooks/FBClientPortal"));
const FBProjectsList = lazyRetry(() => import("./components/freshbooks/FBProjectsList"));
const CompanyManagement = lazyRetry(() => import("./components/freshbooks/CompanyManagement"));
const FBCreateInvoicePage = lazyRetry(() => import("./pages/FBCreateInvoicePage"));
const ClientShellAudit = lazyRetry(() => import("./components/company/ClientShellAudit"));

const queryClient = new QueryClient({ defaultOptions: queryDefaults });
// A payment was recorded anywhere (Johan 3 Nov 07:10): refresh every money view at once — home tiles,
// client strip, Balance block, invoice lists, pipeline/job cards, stamps.
if (typeof window !== "undefined") window.addEventListener("fl:payment-changed", () => { void queryClient.invalidateQueries(); });


// Only load Mandy voice dock & background location runtime once signed in so
// login, landing, and public customer quote/portal pages skip ~130 lazy chunks.
function AuthenticatedChrome() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <Suspense fallback={null}>
      <MandyDock />
      <LocationShareRuntime />
    </Suspense>
  );
}

const App = () => (
  <AuthProvider>
    <LiquidGlassFilters />
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <OfflineProvider>
          <ErrorBoundary>
            <EntityRealtimeSync />
            <OfflineBanner />
            <VersionBanner />
            <Toaster />
            <Sonner />
            <BrowserRouter>
              <StatusBarChrome />
              <ScrollManager />
              <RubberBandManager />
              <MandyActionsProvider>
              <AuthenticatedChrome />
              <ZoomableViewport />
              <IdleLogoutGate />
              <Suspense fallback={<RoutePageSkeleton />}>
              <Routes>
                {/* Public routes */}
                <Route path="/" element={<Index />} />
                <Route path="/login" element={<Auth />} />
                <Route path="/auth" element={<Navigate to="/login" replace />} />
                <Route path="/apply" element={<ContractorApplyPage />} />
                
                <Route path="/onboarding" element={<UnifiedOnboarding />} />
                <Route path="/signup/independent" element={<IndependentSignup />} />
                <Route path="/set-password" element={<SetPassword />} />
                <Route path="/pending-approval" element={<PendingApproval />} />
                {import.meta.env.DEV && (
                  <Route path="/dev/location-share" element={<div className="mx-auto max-w-lg p-4"><LocationShareCard preview /></div>} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/role-homes" element={<RoleHomeHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/sidebar-fit" element={<SidebarFitHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/client-details" element={<ClientDetailsHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/admin-home" element={<AdminHomePreviewFixture />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/mobile-header" element={<MobileHeaderFixture />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/mobile-header/invoices" element={<MobileHeaderFixture />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/cash-health" element={<CashHealthPreviewFixture />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/book-a-job" element={<BookJobHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/booking-detail" element={<BookingDetailHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/team-no-login" element={<TeamNoLoginHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/sales-techs" element={<SalesTechHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/price-list-sheet" element={<PriceListSheetHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/signup-notice" element={<SignupNoticeHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/mandy-dock" element={<MandyDockHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/mandy-nav" element={<MandyNavHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/archive-gaps" element={<ArchiveGapsHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/hangup-followup" element={<HangupFollowupHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/assign-rep" element={<AssignRepHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/po-order" element={<PoOrderHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/new-leads" element={<NewLeadsHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/document-choice" element={<DocumentChoiceHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/super-admin" element={<SuperAdminHarness />} />
                )}
                {import.meta.env.DEV && (
                  <Route path="/dev/presales-brief-preview" element={<PreVisitBriefPreviewHarness />} />
                )}

                {/* Customer Portal Routes */}
                <Route path="/customer/:token" element={<CustomerPortal />} />
                <Route path="/customer/:token/feedback" element={<CustomerFeedbackForm />} />
                <Route path="/customer/:token/feedback/:leadId" element={<CustomerFeedbackForm />} />
                <Route path="/customer/:token/invoices" element={<CustomerInvoiceView />} />
                <Route path="/customer/:token/invoice/:invoiceId" element={<CustomerInvoiceView />} />
                <Route path="/quote/all/:token" element={<ClientQuoteBundleView />} />
                <Route path="/quote/:token" element={<ClientProposalView />} />
                <Route path="/visit-prep/:token" element={<PublicVisitPrepPage />} />
                <Route path="/u/:modelKey" element={<UnitBrochurePage />} />
                <Route path="/statement/:token" element={<PublicStatement />} />

                {/* Archived FreshBooks copy (accounting step 0): admins only; the live accounting is /admin/invoices. */}
                <Route path="/client/:companyId" element={<RequireRole allowedRoles={["admin"]} denySalesRep><RequirePlatformOwner><CompanyProvider><FBLayout /></CompanyProvider></RequirePlatformOwner></RequireRole>}>
                  <Route path="dashboard" element={<FBDashboard />} />
                  <Route path="invoices" element={<FBInvoiceList />} />
                  <Route path="estimates" element={<FBEstimatesList />} />
                  <Route path="expenses" element={<FBExpensesList />} />
                  <Route path="time-tracking" element={<FBTimeTracking />} />
                  <Route path="clients" element={<FBContactsList />} />
                  <Route path="reports" element={<FBReports />} />
                  <Route path="payments" element={<FBPaymentsList />} />
                  <Route path="projects" element={<FBProjectsList />} />
                  <Route path="invoices/new" element={<FBCreateInvoicePage />} />
                  <Route path="estimates/new" element={<LegacyBuilderRedirect />} />
                  <Route path="portal" element={<FBClientPortal />} />
                  <Route path="audit" element={<ClientShellAudit />} />
                </Route>

                {/* Full-page Quote Builder for client portal (outside FBLayout for full-bleed) */}
                {/* Legacy client-portal builder archived (src/pages/FBQuoteBuilderPage.tsx kept): every role uses the one current builder. */}
                <Route path="/client/:companyId/quote-builder" element={<Navigate to="/admin/quote-builder" replace />} />

                {/* Protected routes */}
                <Route element={<ProtectedRoute />}>
                  {/* Admin layout with nested routes */}
                  <Route path="/admin" element={<AdminLayout />}>
                    <Route index element={<AdminHomePage />} />
                    <Route path="yard" element={<RequireRole allowedRoles={["admin"]} denySalesRep><AdminYardPage /></RequireRole>} />
                    <Route path="map" element={<RequireRole allowedRoles={["admin","dispatcher","viewer","field_agent"]} denySalesRep><AdminMapPage /></RequireRole>} />
                    <Route path="jobs-map" element={<RequireRole allowedRoles={["admin","dispatcher","viewer","field_agent"]} denySalesRep><AdminJobsMapPage /></RequireRole>} />
                    {/* Dispatch calendar + old Schedule now live in Jobs → Dispatch · Calendar (hub role check applies); params kept. */}
                    <Route path="dispatch" element={<DispatchCalendarRedirect />} />
                    <Route path="requests" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminRequestsPage /></RequireRole>} />
                    <Route path="unassigned-queue" element={<RequireRole allowedRoles={["admin", "dispatcher"]} denySalesRep><AdminUnassignedQueuePage /></RequireRole>} />

                    <Route path="jobs" element={<RequireRole allowedRoles={["admin", "dispatcher", "viewer"]} redirectTo="/admin/my-jobs" redirectOnDeny><AdminJobsHubPage /></RequireRole>} />
                    <Route path="jobs/dispatch" element={<JobsDispatchRedirect />} />
                    <Route path="jobs/:id" element={<AdminJobDetailPage />} />
                    <Route path="bookings/:leadId" element={<RequireRole allowedRoles={["admin", "dispatcher", "viewer", "field_agent"]}><AdminBookingDetailPage /></RequireRole>} />
                    <Route path="my-jobs" element={<AdminMyJobsPage />} />
                    <Route path="my-base" element={<MyBasePage />} />
                    <Route path="my-appointments" element={<AdminMyAppointmentsPage />} />
                    <Route path="visits" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminVisitsPage /></RequireRole>} />
                    <Route path="visits/:leadId" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminVisitDetailPage /></RequireRole>} />
                    <Route path="visits/:leadId/survey" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><SiteSurveyPage /></RequireRole>} />
                    <Route path="visits/:leadId/survey/report" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><SiteSurveyReportPage /></RequireRole>} />
                    <Route path="schedule" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminRepSchedulePage /></RequireRole>} />
                    <Route path="commissions" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminCommissionsPage /></RequireRole>} />
                    <Route path="quotes" element={<AdminQuotesPage />} />
                    <Route path="estimates/:id" element={<AdminEstimateDetailPage />} />

                    <Route path="templates" element={<AdminProposalsPage />} />
                    <Route path="invoices" element={<AdminInvoicesPage />} />
                    <Route path="invoices/:id" element={<AdminInvoicesPage />} />
                    <Route path="expenses" element={<RequireRole allowedRoles={["admin", "dispatcher"]} denySalesRep><AdminExpensesPage /></RequireRole>} />
                    <Route path="bank" element={<RequireRole allowedRoles={["admin", "dispatcher"]} denySalesRep><AdminBankPage /></RequireRole>} />
                    <Route path="payment-followups" element={<RequireRole allowedRoles={["admin", "dispatcher"]} denySalesRep><AdminPaymentFollowupsPage /></RequireRole>} />
                    <Route path="company-plans" element={<RequireRole allowedRoles={["admin"]} denySalesRep><AdminCompanyPlansPage /></RequireRole>} />
                    <Route path="supplier-bills" element={<RequireRole allowedRoles={["admin"]} denySalesRep><AdminSupplierBillsPage /></RequireRole>} />
                    <Route element={<V8SectionTabs section="money" />}><Route path="cashflow" element={<RequireRole allowedRoles={["admin"]} denySalesRep><AdminCashflowPage /></RequireRole>} /></Route>
                    <Route element={<V8SectionTabs section="money" />}><Route path="cash-health" element={<RequireRole allowedRoles={["admin"]} denySalesRep><AdminCashHealthPage /></RequireRole>} /></Route>
                    <Route path="money" element={<RequireRole allowedRoles={["admin"]}><RequireOwner><AdminMoneyPage /></RequireOwner></RequireRole>} />
                    <Route path="my-commission" element={<AdminMyCommissionPage />} />
                    <Route path="my-signature" element={<MySignaturePage />} />
                    <Route path="help" element={<AdminHelpPage />} />

                    
                    <Route path="agreements" element={<ServiceAgreements />} />
                    <Route element={<V8SectionTabs section="catalogue" />}><Route path="catalog" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminCatalogPage /></RequireRole>} /></Route>
                    <Route element={<V8SectionTabs section="catalogue" />}><Route path="price-lists" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminPriceListsPage /></RequireRole>} /></Route>
                    <Route element={<V8SectionTabs section="extras" />}><Route path="oss-extras" element={<RequireRole allowedRoles={["admin"]}><AdminOssExtrasPage /></RequireRole>} /></Route>
                    <Route path="maintenance" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminMaintenancePage /></RequireRole>} />
                    <Route path="customers" element={<AdminCustomersPage />} />
                    <Route path="customers/:id" element={<AdminCustomerDetailPage />} />
                    <Route path="projects" element={<RequireRole allowedRoles={["admin"]} denySalesRep><AdminProjectsPage /></RequireRole>} />
                    <Route path="projects/:projectId" element={<RequireRole allowedRoles={["admin"]} denySalesRep><AdminProjectsPage /></RequireRole>} />
                    <Route path="inventory" element={<Navigate to="/admin/cash-health?tab=stock" replace />} />
                    <Route element={<V8SectionTabs section="reports" />}><Route path="reports" element={<RequireRole allowedRoles={["admin", "dispatcher", "viewer"]} denySalesRep><ReportBuilder /></RequireRole>} /></Route>
                    <Route path="reports/advanced" element={<RequireRole allowedRoles={["admin"]} denySalesRep><RequirePlatformOwner><AdminAdvancedReportsPage /></RequirePlatformOwner></RequireRole>} />
                    <Route element={<V8SectionTabs section="reports" />}><Route path="reports/aging" element={<RequireRole allowedRoles={["admin", "dispatcher", "viewer"]} denySalesRep><AccountsAgingReportPage /></RequireRole>} /></Route>
                    <Route element={<V8SectionTabs section="reports" />}><Route path="reports/sales-by-client" element={<RequireRole allowedRoles={["admin", "dispatcher", "viewer"]} denySalesRep><SalesByClientReportPage /></RequireRole>} /></Route>
                    <Route element={<V8SectionTabs section="reports" />}><Route path="reports/sales-by-product" element={<RequireRole allowedRoles={["admin", "dispatcher", "viewer"]} denySalesRep><SalesByProductReportPage /></RequireRole>} /></Route>
                    <Route element={<V8SectionTabs section="reports" />}><Route path="reports/vat" element={<RequireRole allowedRoles={["admin", "dispatcher", "viewer"]} denySalesRep><VatSummaryReportPage /></RequireRole>} /></Route>
                    <Route element={<V8SectionTabs section="reports" />}><Route path="analytics" element={<RequireRole allowedRoles={["admin", "dispatcher", "viewer"]} denySalesRep><AnalyticsDashboard /></RequireRole>} /></Route>
                    <Route path="notifications" element={<RequireRole allowedRoles={["admin"]}><AdminNotificationSettings /></RequireRole>} />
                    <Route path="change-requests" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminChangeRequestsPage /></RequireRole>} />
                    <Route path="notifications-list" element={<AdminNotificationsPage />} />

                    <Route path="audit" element={<RequireRole allowedRoles={["admin"]}><RequirePlatformOwner><AuditLogViewer /></RequirePlatformOwner></RequireRole>} />
                    <Route path="import" element={<RequireRole allowedRoles={["admin"]}><RequirePlatformOwner><AdminImportPage /></RequirePlatformOwner></RequireRole>} />
                    <Route path="settings" element={<RequireRole allowedRoles={["admin"]}><AdminSettingsPage /></RequireRole>} />
                    <Route path="team" element={<RequireRole allowedRoles={["admin"]}><AdminTeamPage /></RequireRole>} />
                    <Route path="areas" element={<RequireRole allowedRoles={["admin"]} denySalesRep><AdminAreasPage /></RequireRole>} />
                    <Route path="billing" element={<Navigate to="/admin/invoices" replace />} />
                    <Route path="specials" element={<RequireRole allowedRoles={["admin", "dispatcher"]} denySalesRep><AdminSpecialsPage /></RequireRole>} />
                    <Route path="suppliers" element={<RequireRole allowedRoles={["admin", "dispatcher"]} denySalesRep><AdminSuppliersPage /></RequireRole>} />
                    <Route path="supplier-docs" element={<RequireRole allowedRoles={["admin", "dispatcher"]} denySalesRep><AdminSupplierDocsPage /></RequireRole>} />
                    <Route path="housekeeping" element={<RequireRole allowedRoles={["admin", "dispatcher"]} denySalesRep><AdminHousekeepingPage /></RequireRole>} />
                    <Route path="stock-count" element={<RequireRole allowedRoles={["admin"]} denySalesRep><AdminStockCountPage /></RequireRole>} />
                    <Route path="van-stock" element={<RequireRole allowedRoles={["admin", "dispatcher"]} denySalesRep><AdminVanStockPage /></RequireRole>} />
                    <Route path="walda-approvals" element={<RequireRole allowedRoles={["admin"]} denySalesRep><AdminWaldaProposalsPage /></RequireRole>} />
                    <Route element={<V8SectionTabs section="extras" />}><Route path="tools" element={<RequireRole allowedRoles={["admin"]} denySalesRep><AdminCompanyToolsPage /></RequireRole>} /></Route>
                    <Route element={<V8SectionTabs section="extras" />}><Route path="consumables" element={<RequireRole allowedRoles={["admin", "dispatcher"]} denySalesRep><AdminConsumablesPage /></RequireRole>} /></Route>
                    {/* WhatsApp quote bot retired — page hidden (the backend function is a no-op behind WHATSAPP_QUOTE_BOT_ENABLED). */}
                    <Route path="whatsapp" element={<Navigate to="/admin" replace />} />
                    {/* Dead sidebar links removed 19 Oct 2026; old addresses land somewhere useful. */}
                    <Route path="payments" element={<Navigate to="/admin/invoices" replace />} />
                    <Route path="portal" element={<Navigate to="/admin" replace />} />
                    <Route path="calls" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminCallsPage /></RequireRole>} />
                    <Route element={<V8SectionTabs section="documents" />}><Route path="pdf-documents" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminPDFDocumentsPage /></RequireRole>} /></Route>
                    <Route element={<V8SectionTabs section="documents" />}><Route path="brochures" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminBrochuresPage /></RequireRole>} /></Route>
                    <Route element={<V8SectionTabs section="documents" />}><Route path="unit-content" element={<RequireRole allowedRoles={["admin"]} denySalesRep><RequirePlatformOwner><AdminUnitContentPage /></RequirePlatformOwner></RequireRole>} /></Route>
                    <Route path="companies" element={<RequireRole allowedRoles={["admin"]}><RequirePlatformOwner><CompanyManagement /></RequirePlatformOwner></RequireRole>} />
                    <Route path="super" element={<RequireRole allowedRoles={["admin"]}><RequirePlatformOwner><AdminSuperConsolePage /></RequirePlatformOwner></RequireRole>} />
                    <Route path="network-agents" element={<Navigate to="/admin/team?tab=applications" replace />} />
                  </Route>


                  {/* Unified Quote Builder — single source of truth (quote_items + quote_areas). */}
                  <Route path="/admin/quote-preview/:id" element={<QuotePreviewRedirect />} />
                  <Route path="/admin/proposal-builder" element={<LegacyBuilderRedirect />} />
                  <Route path="/admin/quote-builder" element={<RequireRole allowedRoles={["admin", "dispatcher"]}><AdminQuoteBuilderPageUnified mode="admin" /></RequireRole>} />

                  {/* Agent Quote Builder — same component, agent mode */}
                  <Route path="/field/quote-builder" element={<SalesRepFieldRedirect><RequireRole allowedRoles={["admin", "dispatcher"]} redirectTo="/field" redirectOnDeny><AdminQuoteBuilderPageUnified mode="agent" /></RequireRole></SalesRepFieldRedirect>} />


                  {/* Field agent My Jobs — accessible without AdminLayout */}
                  <Route path="/field/my-jobs" element={<SalesRepFieldRedirect><V8FieldShell><RequireRole allowedRoles={["field_agent", "admin", "dispatcher"]}><AdminMyJobsPage /></RequireRole></V8FieldShell></SalesRepFieldRedirect>} />
                  <Route path="/field/houses" element={<SalesRepFieldRedirect><V8FieldShell><RequireRole allowedRoles={["field_agent", "admin", "dispatcher"]}><FieldHousesPage /></RequireRole></V8FieldShell></SalesRepFieldRedirect>} />
                  <Route path="/field/house/:houseId" element={<SalesRepFieldRedirect><V8FieldShell><RequireRole allowedRoles={["field_agent", "admin", "dispatcher"]}><FieldHousePage /></RequireRole></V8FieldShell></SalesRepFieldRedirect>} />

                  {/* Field agent Schedule (agenda view) */}
                  <Route path="/field/my-tools" element={<SalesRepFieldRedirect><V8FieldShell><RequireRole allowedRoles={["field_agent", "admin", "dispatcher"]}><MyToolsPage /></RequireRole></V8FieldShell></SalesRepFieldRedirect>} />
                  <Route path="/field/my-base" element={<SalesRepFieldRedirect><V8FieldShell><RequireRole allowedRoles={["field_agent", "admin", "dispatcher"]}><MyBasePage field /></RequireRole></V8FieldShell></SalesRepFieldRedirect>} />
                  <Route path="/field/schedule" element={<SalesRepFieldRedirect><V8FieldShell><RequireRole allowedRoles={["field_agent", "admin", "dispatcher"]}><FieldSchedulePage /></RequireRole></V8FieldShell></SalesRepFieldRedirect>} />

                  {/* Tech job sheet: no money, packing list from get_job_packing_list */}
                  <Route path="/field/jobs/:id" element={<V8FieldShell><RequireRole allowedRoles={["field_agent", "admin", "dispatcher"]}><FieldJobSheetPage /></RequireRole></V8FieldShell>} />

                  {/* Site survey report for the tech (read-only, no money; RLS: own lead only) */}
                  <Route path="/field/survey/:leadId" element={<V8FieldShell><RequireRole allowedRoles={["field_agent", "admin", "dispatcher"]}><SiteSurveyReportPage field /></RequireRole></V8FieldShell>} />

                  {/* Tech "My earnings" (Job 6) */}
                  <Route path="/field/earnings" element={<V8FieldShell><RequireRole allowedRoles={["field_agent", "admin"]}><FieldEarningsPage /></RequireRole></V8FieldShell>} />

                  {/* Field Agent — technicians (and admins/office). Sales reps go to My visits (SalesRepFieldRedirect). */}
                  <Route path="/field" element={<SalesRepFieldRedirect><V8FieldShell><FieldHome /></V8FieldShell></SalesRepFieldRedirect>} />
                  <Route path="/field/notifications" element={<SalesRepFieldRedirect><V8FieldShell><FieldNotificationsPage /></V8FieldShell></SalesRepFieldRedirect>} />
                  {/* Old field home, one tap from More (techs get Today at /field). */}
                  <Route path="/field/all" element={<SalesRepFieldRedirect><V8FieldShell><FieldAgent /></V8FieldShell></SalesRepFieldRedirect>} />

                  {/* Redirects from old standalone routes */}
                  <Route path="/invoices" element={<Navigate to="/admin/invoices" replace />} />
                  <Route path="/invoices/:id" element={<Navigate to="/admin/invoices" replace />} />
                  <Route path="/quotes" element={<Navigate to="/admin/quotes" replace />} />
                  <Route path="/quotes/:id" element={<Navigate to="/admin/quotes" replace />} />
                  <Route path="/proposals" element={<Navigate to="/admin/templates" replace />} />
                  <Route path="/proposals/:id" element={<Navigate to="/admin/templates" replace />} />
                  <Route path="/admin/proposals" element={<Navigate to="/admin/templates" replace />} />
                  <Route path="/map" element={<Navigate to="/admin/map" replace />} />
                  <Route path="/schedule" element={<Navigate to="/admin/schedule" replace />} />
                  <Route path="/inventory" element={<Navigate to="/admin/inventory" replace />} />
                  <Route path="/agreements" element={<Navigate to="/admin/agreements" replace />} />
                  <Route path="/reports" element={<Navigate to="/admin/reports" replace />} />
                </Route>

                {/* Catch-all */}
                <Route path="*" element={<NotFound />} />
              </Routes>
              </Suspense>
              </MandyActionsProvider>
            </BrowserRouter>
          </ErrorBoundary>
        </OfflineProvider>
      </TooltipProvider>
    </QueryClientProvider>
  </AuthProvider>
);

export default App;
