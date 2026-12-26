import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Shield, Eye, Ban, Unlock, Mail, Building2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  canBlockUser,
  filterCompanies,
  filterUsers,
  formatWhen,
  planLabel,
  REFUND_STUB_LABEL,
  REFUND_STUB_NOTE,
  summarizeJson,
  type SuperAdminAuditRow,
  type SuperAdminCompany,
  type SuperAdminErrorRow,
  type SuperAdminFixture,
  type SuperAdminFlag,
  type SuperAdminInspect,
  type SuperAdminTab,
  type SuperAdminUser,
} from "@/lib/superAdmin";
import ContractorApplicationsPanel from "@/components/admin/ContractorApplicationsPanel";
import type { ContractorApplicationRow } from "@/lib/contractorApplication";

/* eslint-disable @typescript-eslint/no-explicit-any */
const db = supabase as any;

async function rpcJson<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args ?? {});
  if (error) throw error;
  return (data ?? []) as T;
}

function RefundStub({ className }: { className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={className}>
          <Button size="sm" variant="outline" disabled data-testid="refund-stub" className={className}>
            {REFUND_STUB_LABEL}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{REFUND_STUB_NOTE}</TooltipContent>
    </Tooltip>
  );
}

function InspectPanel({
  snap,
  onClose,
}: {
  snap: SuperAdminInspect;
  onClose: () => void;
}) {
  const sections: { title: string; rows: string[] }[] = [
    { title: "Team", rows: snap.team.map((t) => `${t.name} · ${t.role}`) },
    { title: "Recent quotes", rows: snap.quotes.map((q) => `${q.quote_number || "Quote"} · ${q.customer_name || "—"} · ${q.status}`) },
    { title: "Recent invoices", rows: snap.invoices.map((i) => `${i.invoice_number} · ${i.customer_name} · ${i.status}`) },
    { title: "Recent jobs", rows: snap.jobs.map((j) => `${j.title} · ${j.status || "—"}`) },
    { title: "Recent leads", rows: snap.leads.map((l) => `${l.customer_name} · ${l.lead_status}`) },
    { title: "Customers", rows: snap.customers.map((c) => `${c.name}${c.email ? ` · ${c.email}` : ""}`) },
  ];
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" data-testid="view-as-drawer">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl dark:bg-[#0F2A44]">
        <div className="border-b bg-[#136386] px-4 py-3 text-white">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#F5C400]">Read-only</p>
          <h2 className="text-lg font-semibold" data-testid="view-as-banner">Read-only view of {snap.company.name}</h2>
          <p className="text-xs text-white/80">
            {snap.company.status} · {planLabel(snap.company.plan_code, snap.company.plan_status)}
            {snap.company.mandy_enabled ? " · Mandy on" : " · Mandy off"}
          </p>
        </div>
        <div className="space-y-4 overflow-y-auto p-4">
          <p className="rounded-md bg-[#F4F5F7] px-3 py-2 text-xs text-[#2B3138]">
            This inspection cannot change quotes, invoices, jobs, or team records.
          </p>
          {sections.map((s) => (
            <section key={s.title}>
              <h3 className="mb-1 text-sm font-semibold text-[#136386]">{s.title}</h3>
              {s.rows.length === 0 ? (
                <p className="text-xs text-muted-foreground">None yet.</p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {s.rows.map((row) => (
                    <li key={row} className="px-3 py-2 text-sm">{row}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
        <div className="border-t p-3">
          <Button variant="outline" className="w-full sm:w-auto" onClick={onClose}>Close read-only view</Button>
        </div>
      </div>
    </div>
  );
}

export default function AdminSuperConsolePage({
  fixture,
  initialTab = "users",
  initialQuery = "",
  initialInspectCompanyId,
}: {
  fixture?: SuperAdminFixture;
  initialTab?: SuperAdminTab;
  initialQuery?: string;
  initialInspectCompanyId?: string;
} = {}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<SuperAdminTab>(initialTab);
  const [query, setQuery] = useState(initialQuery);
  const [inspect, setInspect] = useState<SuperAdminInspect | null>(
    initialInspectCompanyId && fixture ? fixture.inspect[initialInspectCompanyId] ?? null : null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const live = !fixture;

  const usersQ = useQuery({
    queryKey: ["super-admin-users"],
    enabled: live,
    queryFn: () => rpcJson<SuperAdminUser[]>("super_admin_list_users"),
  });
  const companiesQ = useQuery({
    queryKey: ["super-admin-companies"],
    enabled: live,
    queryFn: () => rpcJson<SuperAdminCompany[]>("super_admin_list_companies"),
  });
  const flagsQ = useQuery({
    queryKey: ["super-admin-flags"],
    enabled: live,
    queryFn: () => rpcJson<SuperAdminFlag[]>("super_admin_list_feature_flags"),
  });
  const errorsQ = useQuery({
    queryKey: ["super-admin-errors", query],
    enabled: live && tab === "errors",
    queryFn: () => rpcJson<SuperAdminErrorRow[]>("super_admin_list_error_logs", { p_query: query, p_limit: 120 }),
  });
  const auditQ = useQuery({
    queryKey: ["super-admin-audit", query],
    enabled: live && tab === "audit",
    queryFn: () => rpcJson<SuperAdminAuditRow[]>("super_admin_list_audit_log", { p_query: query, p_limit: 120 }),
  });
  const applicationsQ = useQuery({
    queryKey: ["super-admin-contractor-applications"],
    enabled: live,
    queryFn: () => rpcJson<ContractorApplicationRow[]>("super_admin_list_contractor_applications"),
  });

  const users = fixture?.users ?? usersQ.data ?? [];
  const companies = fixture?.companies ?? companiesQ.data ?? [];
  const flags = fixture?.flags ?? flagsQ.data ?? [];
  const errors = fixture?.errors ?? errorsQ.data ?? [];
  const audit = fixture?.audit ?? auditQ.data ?? [];
  const applications = fixture?.applications ?? applicationsQ.data ?? [];

  const shownUsers = useMemo(() => filterUsers(users, query), [users, query]);
  const shownCompanies = useMemo(() => filterCompanies(companies, query), [companies, query]);
  const shownErrors = useMemo(
    () => errors.filter((e) => !query.trim() || [e.message, e.user_email, e.company_name, e.route, e.function_name].some((v) => (v || "").toLowerCase().includes(query.trim().toLowerCase()))),
    [errors, query],
  );
  const shownAudit = useMemo(
    () => audit.filter((a) => !query.trim() || [a.action, a.actor_email, a.target_label, a.target_id].some((v) => (v || "").toLowerCase().includes(query.trim().toLowerCase()))),
    [audit, query],
  );
  const shownApplications = useMemo(
    () => applications.filter((a) => !query.trim() || [
      a.company_name,
      a.full_name,
      a.email,
      a.mobile,
      a.service_areas,
      a.monthly_volume,
      a.bottleneck,
      a.status,
      a.team_count,
      a.owner_involvement,
      a.years_in_business,
      a.current_quoting_setup,
      a.saracca_status,
      a.website_or_facebook_url,
      ...(a.work_focus ?? []),
    ].some((v) => (v || "").toLowerCase().includes(query.trim().toLowerCase()))),
    [applications, query],
  );

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["super-admin-users"] });
    void qc.invalidateQueries({ queryKey: ["super-admin-companies"] });
    void qc.invalidateQueries({ queryKey: ["super-admin-flags"] });
    void qc.invalidateQueries({ queryKey: ["super-admin-errors"] });
    void qc.invalidateQueries({ queryKey: ["super-admin-audit"] });
    void qc.invalidateQueries({ queryKey: ["super-admin-contractor-applications"] });
  };

  const setApplicationStatus = async (row: ContractorApplicationRow, status: "reviewed" | "approved" | "declined" | "pending") => {
    if (fixture) {
      toast({ title: `${row.company_name} marked ${status}`, description: "Harness only — no company or login is created." });
      return;
    }
    setBusy(`app-${row.id}`);
    try {
      await rpcJson("super_admin_set_contractor_application_status", { p_id: row.id, p_status: status });
      toast({ title: `${row.company_name} is now ${status}`, description: "Review only. No company or login was created." });
      refresh();
    } catch (err) {
      toast({ title: "Application not updated", description: err instanceof Error ? err.message : "Failed", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const openInspect = async (companyId: string | null) => {
    if (!companyId) {
      toast({ title: "No company", description: "This user is not linked to a company yet." });
      return;
    }
    if (fixture) {
      setInspect(fixture.inspect[companyId] ?? null);
      return;
    }
    setBusy(`inspect-${companyId}`);
    try {
      const snap = await rpcJson<SuperAdminInspect>("super_admin_inspect_company", { p_company: companyId });
      setInspect(snap);
      refresh();
    } catch (err) {
      toast({ title: "Could not open view", description: err instanceof Error ? err.message : "Failed", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const sendReset = async (row: SuperAdminUser) => {
    if (!window.confirm(`Send a password reset email to ${row.email || row.name}?`)) return;
    if (fixture) {
      toast({ title: "Password reset queued", description: "Harness only — no email sent." });
      return;
    }
    setBusy(`reset-${row.user_id}`);
    try {
      const { data, error } = await supabase.functions.invoke("super-admin-actions", {
        body: { action: "password_reset", user_id: row.user_id },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast({ title: "Password reset email sent" });
      refresh();
    } catch (err) {
      toast({ title: "Reset failed", description: err instanceof Error ? err.message : "Failed", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const setBanned = async (row: SuperAdminUser, ban: boolean) => {
    if (!canBlockUser({ actorId: user?.id, targetId: row.user_id, targetEmail: row.email })) {
      toast({ title: "Not allowed", description: "You cannot block the platform owner or your own account.", variant: "destructive" });
      return;
    }
    if (!window.confirm(`${ban ? "Block" : "Unblock"} ${row.email || row.name}?`)) return;
    if (fixture) {
      toast({ title: ban ? "User blocked" : "User unblocked", description: "Harness only." });
      return;
    }
    setBusy(`ban-${row.user_id}`);
    try {
      const { data, error } = await supabase.functions.invoke("super-admin-actions", {
        body: { action: ban ? "ban_user" : "unban_user", user_id: row.user_id },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast({ title: ban ? "User blocked" : "User unblocked" });
      refresh();
    } catch (err) {
      toast({ title: "Could not update login", description: err instanceof Error ? err.message : "Failed", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const setCompanyStatus = async (row: SuperAdminCompany, status: "active" | "on_hold" | "archived") => {
    if (row.is_master && status !== "active") {
      toast({ title: "Master company stays active", variant: "destructive" });
      return;
    }
    if (!window.confirm(`Set ${row.name} to ${status.replace("_", " ")}?`)) return;
    if (fixture) {
      toast({ title: `${row.name} set to ${status}`, description: "Harness only." });
      return;
    }
    setBusy(`co-${row.company_id}`);
    try {
      await rpcJson("super_admin_set_company_status", { p_company: row.company_id, p_status: status });
      toast({ title: `${row.name} is now ${status.replace("_", " ")}` });
      refresh();
    } catch (err) {
      toast({ title: "Status not changed", description: err instanceof Error ? err.message : "Failed", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const setPlan = async (row: SuperAdminCompany, plan_status: string) => {
    if (fixture) {
      toast({ title: "Plan updated", description: "Harness only." });
      return;
    }
    setBusy(`plan-${row.company_id}`);
    try {
      await rpcJson("super_admin_set_company_plan", { p_company: row.company_id, p_plan_status: plan_status });
      toast({ title: `${row.name} plan is ${plan_status}` });
      refresh();
    } catch (err) {
      toast({ title: "Plan not changed", description: err instanceof Error ? err.message : "Failed", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const toggleFlag = async (flag: SuperAdminFlag, enabled: boolean) => {
    if (fixture) {
      toast({ title: `${flag.label} ${enabled ? "on" : "off"}`, description: "Harness only." });
      return;
    }
    setBusy(`flag-${flag.id}`);
    try {
      await rpcJson("super_admin_set_feature_flag", { p_key: flag.key, p_enabled: enabled, p_company: flag.company_id });
      refresh();
    } catch (err) {
      toast({ title: "Flag not changed", description: err instanceof Error ? err.message : "Failed", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const loading = live && (usersQ.isLoading || companiesQ.isLoading);

  return (
    <div className="mx-auto max-w-[90rem] space-y-4 p-3 pb-24 sm:p-4" data-testid="super-admin-console">
      <div className="rounded-2xl border border-[#136386]/20 bg-white p-4 shadow-sm dark:bg-[#0F2A44]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#136386]">Platform owner</p>
            <h1 className="flex items-center gap-2 text-xl font-semibold text-[#0F2A44] dark:text-white">
              <Shield className="h-5 w-5 text-[#F5C400]" /> Super-Admin Console
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Cross-company users, read-only inspection, kill-switches, and the append-only action log.
            </p>
          </div>
          <Badge className="bg-[#F5C400] text-[#2B3138] hover:bg-[#F5C400]">Johan only</Badge>
        </div>
        <label className="mt-4 flex items-center gap-2 rounded-xl border bg-[#F4F5F7] px-3 py-2 dark:bg-white/5">
          <Search className="h-4 w-4 text-[#136386]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search users and companies"
            className="border-0 bg-transparent shadow-none focus-visible:ring-0"
            data-testid="super-admin-search"
          />
        </label>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as SuperAdminTab)}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 bg-[#F4F5F7] p-1">
          <TabsTrigger value="users" data-testid="tab-users">Users</TabsTrigger>
          <TabsTrigger value="companies" data-testid="tab-companies">Companies</TabsTrigger>
          <TabsTrigger value="applications" data-testid="tab-applications">Applications</TabsTrigger>
          <TabsTrigger value="errors" data-testid="tab-errors">Error log</TabsTrigger>
          <TabsTrigger value="features" data-testid="tab-features">Kill-switches</TabsTrigger>
          <TabsTrigger value="audit" data-testid="tab-audit">Admin audit</TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-3">
          {loading ? <p className="text-sm text-muted-foreground">Loading users…</p> : null}
          <p className="text-xs text-muted-foreground">{shownUsers.length} user{shownUsers.length === 1 ? "" : "s"} across every company</p>
          <div className="hidden overflow-x-auto rounded-xl border bg-white md:block dark:bg-[#0F2A44]" data-testid="users-table">
            <table className="w-full min-w-[72rem] text-left text-sm">
              <thead className="bg-[#136386] text-xs uppercase text-white">
                <tr>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Email</th>
                  <th className="px-3 py-2">Role</th>
                  <th className="px-3 py-2">Company</th>
                  <th className="px-3 py-2">Signup</th>
                  <th className="px-3 py-2">Last login</th>
                  <th className="px-3 py-2">Plan</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="w-[17.5rem] min-w-[17.5rem] px-3 py-2 pr-4">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shownUsers.map((u) => (
                  <tr key={u.user_id} className="border-t align-top">
                    <td className="px-3 py-2 font-medium whitespace-nowrap">{u.name}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{u.email || "—"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{u.role}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{u.company_name || "No company"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatWhen(u.signup_at, "—")}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatWhen(u.last_sign_in_at)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{planLabel(u.plan_code, u.plan_status)}</td>
                    <td className="px-3 py-2">
                      <Badge variant={u.account_status === "Blocked" ? "destructive" : "secondary"}>{u.account_status}</Badge>
                    </td>
                    <td className="w-[17.5rem] min-w-[17.5rem] px-3 py-2 pr-4">
                      <div className="flex w-full min-w-[16.5rem] flex-col gap-1">
                        <Button size="sm" variant="outline" className="w-full justify-start" onClick={() => void openInspect(u.company_id)} disabled={busy !== null}>
                          <Eye className="mr-1 h-3.5 w-3.5" /> View as (read-only)
                        </Button>
                        <Button size="sm" variant="outline" className="w-full justify-start" onClick={() => void sendReset(u)} disabled={busy !== null}>
                          <Mail className="mr-1 h-3.5 w-3.5" /> Send password reset
                        </Button>
                        {u.account_status === "Blocked" ? (
                          <Button size="sm" variant="outline" className="w-full justify-start" onClick={() => void setBanned(u, false)} disabled={busy !== null || !canBlockUser({ actorId: user?.id ?? "harness", targetId: u.user_id, targetEmail: u.email })}>
                            <Unlock className="mr-1 h-3.5 w-3.5" /> Unblock
                          </Button>
                        ) : (
                          <Button size="sm" variant="outline" className="w-full justify-start" onClick={() => void setBanned(u, true)} disabled={busy !== null || !canBlockUser({ actorId: user?.id ?? "harness", targetId: u.user_id, targetEmail: u.email })}>
                            <Ban className="mr-1 h-3.5 w-3.5" /> Block
                          </Button>
                        )}
                        <RefundStub className="w-full justify-start" />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-2 md:hidden" data-testid="users-cards">
            {shownUsers.map((u) => (
              <article key={u.user_id} className="rounded-xl border bg-white p-3 shadow-sm dark:bg-[#0F2A44]">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{u.name}</p>
                    <p className="text-xs text-muted-foreground">{u.email}</p>
                  </div>
                  <Badge variant={u.account_status === "Blocked" ? "destructive" : "secondary"}>{u.account_status}</Badge>
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-1 text-xs">
                  <div><dt className="text-muted-foreground">Role</dt><dd>{u.role}</dd></div>
                  <div><dt className="text-muted-foreground">Company</dt><dd>{u.company_name || "No company"}</dd></div>
                  <div><dt className="text-muted-foreground">Signup</dt><dd>{formatWhen(u.signup_at, "—")}</dd></div>
                  <div><dt className="text-muted-foreground">Last login</dt><dd>{formatWhen(u.last_sign_in_at)}</dd></div>
                  <div className="col-span-2"><dt className="text-muted-foreground">Plan</dt><dd>{planLabel(u.plan_code, u.plan_status)}</dd></div>
                </dl>
                <div className="mt-3 flex flex-wrap gap-1">
                  <Button size="sm" variant="outline" onClick={() => void openInspect(u.company_id)}>View as (read-only)</Button>
                  <Button size="sm" variant="outline" onClick={() => void sendReset(u)}>Send password reset</Button>
                  {u.account_status === "Blocked" ? (
                    <Button size="sm" variant="outline" onClick={() => void setBanned(u, false)}>Unblock</Button>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => void setBanned(u, true)} disabled={!canBlockUser({ actorId: user?.id ?? "harness", targetId: u.user_id, targetEmail: u.email })}>Block</Button>
                  )}
                  <RefundStub className="max-w-full" />
                </div>
              </article>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="companies" className="space-y-3">
          {shownCompanies.map((c) => (
            <article key={c.company_id} className="rounded-xl border bg-white p-4 shadow-sm dark:bg-[#0F2A44]" data-testid="company-row">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="flex items-center gap-2 font-semibold"><Building2 className="h-4 w-4 text-[#136386]" /> {c.name}{c.is_master ? " (master)" : ""}</p>
                  <p className="text-xs text-muted-foreground">{c.user_count ?? 0} users · {planLabel(c.plan_code, c.plan_status)}</p>
                </div>
                <Badge variant={c.status === "active" ? "secondary" : "destructive"}>{c.status.replace("_", " ")}</Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-1">
                <Button size="sm" variant="outline" onClick={() => void openInspect(c.company_id)}>View as (read-only)</Button>
                <Button size="sm" variant="outline" disabled={c.status === "on_hold" || c.is_master} onClick={() => void setCompanyStatus(c, "on_hold")}>Suspend</Button>
                <Button size="sm" variant="outline" disabled={c.status === "active"} onClick={() => void setCompanyStatus(c, "active")}>Unsuspend</Button>
                <Button size="sm" variant="outline" disabled={c.status === "archived" || c.is_master} onClick={() => void setCompanyStatus(c, "archived")}>Archive</Button>
                <Button size="sm" variant="outline" onClick={() => void setPlan(c, c.plan_status === "active" ? "suspended" : "active")}>
                  {c.plan_status === "active" ? "Pause plan" : "Activate plan"}
                </Button>
                <RefundStub />
              </div>
            </article>
          ))}
        </TabsContent>

        <TabsContent value="applications" className="space-y-3">
          {live && applicationsQ.isError ? (
            <p className="text-sm text-muted-foreground">
              Contractor applications load after the contractor_applications migration is applied.
            </p>
          ) : (
            <ContractorApplicationsPanel rows={shownApplications} busy={busy} onStatus={(row, status) => void setApplicationStatus(row, status)} />
          )}
        </TabsContent>

        <TabsContent value="errors" className="space-y-2" data-testid="error-log">
          {shownErrors.map((e) => (
            <article key={e.id} className="rounded-xl border bg-white p-3 text-sm dark:bg-[#0F2A44]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="outline">{e.source}</Badge>
                <span className="text-xs text-muted-foreground">{formatWhen(e.created_at, "—")}</span>
              </div>
              <p className="mt-1 font-medium">{e.message}</p>
              <p className="text-xs text-muted-foreground">
                {e.user_email || "No user"} · {e.company_name || "No company"} · {e.route || e.function_name || "—"}
              </p>
            </article>
          ))}
        </TabsContent>

        <TabsContent value="features" className="space-y-2" data-testid="feature-flags">
          {flags.map((f) => (
            <article key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-3 dark:bg-[#0F2A44]">
              <div>
                <p className="font-medium">{f.label}</p>
                <p className="text-xs text-muted-foreground">
                  {f.key}{f.company_name ? ` · ${f.company_name}` : " · Global"}
                  {f.key === "mandy_voice_assistant" && f.company_id ? ` · companies.mandy_enabled ${f.mandy_enabled ? "on" : "off"}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">{f.description}</p>
              </div>
              <Switch checked={f.enabled} onCheckedChange={(v) => void toggleFlag(f, v)} />
            </article>
          ))}
        </TabsContent>

        <TabsContent value="audit" className="space-y-2" data-testid="admin-audit-log">
          <p className="rounded-md bg-[#F4F5F7] px-3 py-2 text-xs text-[#2B3138]">
            Append-only. Rows cannot be edited or deleted.
          </p>
          {shownAudit.map((a) => (
            <article key={a.id} className="rounded-xl border bg-white p-3 text-sm dark:bg-[#0F2A44]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge className="bg-[#136386] text-white hover:bg-[#136386]">{a.action}</Badge>
                <span className="text-xs text-muted-foreground">{formatWhen(a.created_at, "—")}</span>
              </div>
              <p className="mt-1">{a.actor_email} → {a.target_label || a.target_id || a.target_type}</p>
              <p className="text-xs text-muted-foreground">Before {summarizeJson(a.before_json)} · After {summarizeJson(a.after_json)}</p>
            </article>
          ))}
        </TabsContent>
      </Tabs>

      {inspect ? <InspectPanel snap={inspect} onClose={() => setInspect(null)} /> : null}
    </div>
  );
}
