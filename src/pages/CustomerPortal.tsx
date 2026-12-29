import { formatRand } from "@/utils/formatRand";
import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Calendar, FileText, Star, Phone, Mail, Clock, CheckCircle, Wrench, Plus } from "lucide-react";
import { format } from "date-fns";
import CustomerFeedbackForm from "@/components/CustomerFeedbackForm";
import CustomerInvoiceView from "@/components/CustomerInvoiceView";
import { useToast } from "@/hooks/use-toast";
import logo from "@/assets/logo.png";
import logoOnLight from "@/assets/fieldlynk-logo-card.png";
import { AuthSamsungFooter as Footer } from "@/components/auth/FlAuthFrame";
import { COMPANY } from "@/lib/companyIdentity";

// Office landline, the same number used on invoices and statements.
const OFFICE_TEL = "tel:+27218022889";
const OFFICE_TEL_LABEL = COMPANY.tel;

interface Customer {
  id: string;
  name: string;
  email: string | null;
  phone: string;
  address: string | null;
}

interface Job {
  id: string;
  service_type: string;
  status: string;
  created_at: string;
  completed_at: string | null;
  customer_address: string;
  assigned_agent_id: string | null;
}

interface MaintenanceDue {
  id: string;
  due_date: string;
  status: string;
  contract_type: string;
  equipment_brand: string | null;
  equipment_model: string | null;
}

interface Invoice {
  id: string;
  invoice_number: string;
  lead_id: string | null;
  status: string;
  grand_total: number;
  amount_paid?: number;
  due_date?: string | null;
  quote_token?: string | null;
}

interface PortalQuote {
  id: string;
  quote_number: string;
  status: string;
  total: number;
  created_at: string;
  valid_until: string | null;
  public_token: string | null;
  reference_text: string | null;
}

interface PortalPayment {
  id: string;
  amount: number;
  payment_date: string;
  method: string | null;
  invoice_number: string | null;
}

const STATUS_CONFIG: Record<string, { color: string; dotColor: string; label: string }> = {
  completed: { color: "bg-green-500/10 text-green-600 dark:text-green-400", dotColor: "bg-green-500", label: "Completed" },
  resolved_before_visit: { color: "bg-green-500/10 text-green-600 dark:text-green-400", dotColor: "bg-green-500", label: "Closed" },
  converted: { color: "bg-green-500/10 text-green-600 dark:text-green-400", dotColor: "bg-green-500", label: "Closed" },
  cancelled: { color: "bg-muted text-muted-foreground", dotColor: "bg-muted-foreground", label: "Cancelled" },
  scheduled: { color: "bg-primary/10 text-primary", dotColor: "bg-primary", label: "Booked" },
  booked: { color: "bg-primary/10 text-primary", dotColor: "bg-primary", label: "Booked" },
  in_progress: { color: "bg-blue-500/10 text-blue-600 dark:text-blue-400", dotColor: "bg-blue-500", label: "In Progress" },
  on_site: { color: "bg-blue-500/10 text-blue-600 dark:text-blue-400", dotColor: "bg-blue-500", label: "On Site" },
  en_route: { color: "bg-amber-500/10 text-amber-600 dark:text-amber-400", dotColor: "bg-amber-500", label: "En Route" },
  accepted: { color: "bg-primary/10 text-primary", dotColor: "bg-primary", label: "Accepted" },
  pending: { color: "bg-muted text-muted-foreground", dotColor: "bg-muted-foreground", label: "Pending" },
};

const QUOTE_STATUS: Record<string, string> = {
  sent: "Awaiting your reply",
  viewed: "Awaiting your reply",
  accepted: "Accepted",
  declined: "Declined",
  option_not_chosen: "Not chosen",
  expired: "Expired",
};

const CustomerPortal = () => {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<PortalPayment[]>([]);
  const [quotes, setQuotes] = useState<PortalQuote[]>([]);
  const [agentNames, setAgentNames] = useState<Record<string, string>>({});
  const [upcomingMaintenance, setUpcomingMaintenance] = useState<MaintenanceDue[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingSubmitting, setBookingSubmitting] = useState(false);
  const [bookingForm, setBookingForm] = useState({
    service_type: "maintenance",
    preferred_date: "",
    notes: "",
  });

  useEffect(() => {
    if (token) {
      validateTokenAndFetchData();
    }
  }, [token]);

  const validateTokenAndFetchData = async () => {
    try {
      setLoading(true);

      // One token-checked call returns only this client's own records (anon has no table access).
      const { data: portal, error: portalError } = await supabase.rpc("get_customer_portal_data" as any, { p_token: token });
      const pd = portal as any;
      if (portalError || !pd?.customer) {
        setError("Invalid or expired link. Please contact us for a new link.");
        return;
      }
      const customerId = pd.customer.id as string;
      setCustomer(pd.customer);
      const jobsData = (pd.jobs || []) as Job[];
      setJobs(jobsData);
      setInvoices((pd.invoices || []).filter((i: any) => !["void", "cancelled", "canceled", "draft"].includes(String(i?.status || ""))));
      setPayments(pd.payments || []);
      setQuotes((pd.quotes || []) as PortalQuote[]);
      const names: Record<string, string> = {};
      (pd.jobs || []).forEach((j: any) => { if (j.assigned_agent_id && j.agent_name) names[j.assigned_agent_id] = j.agent_name; });
      setAgentNames(names);
      const maintenanceRes = await supabase
          .from("maintenance_schedules")
          .select(`
            id, due_date, status,
            service_agreements:agreement_id (contract_type),
            equipment:equipment_id (brand, model)
          `)
          .eq("customer_id", customerId)
          .in("status", ["upcoming", "scheduled"])
          .gte("due_date", new Date().toISOString().split("T")[0])
          .order("due_date", { ascending: true })
          .limit(5);

      setUpcomingMaintenance(
        (maintenanceRes.data || []).map((m: any) => ({
          id: m.id,
          due_date: m.due_date,
          status: m.status,
          contract_type: m.service_agreements?.contract_type || "Maintenance",
          equipment_brand: m.equipment?.brand || null,
          equipment_model: m.equipment?.model || null,
        }))
      );
    } catch (err) {
      console.error("Portal error:", err);
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleBookingSubmit = async () => {
    if (!customer) return;
    setBookingSubmitting(true);
    try {
      const { error: insertError } = await supabase.rpc("create_portal_booking", {
        p_token: token as string,
        p_service_type: bookingForm.service_type,
        p_notes: `[Customer Portal Booking] ${bookingForm.preferred_date ? `Preferred date: ${bookingForm.preferred_date}. ` : ""}${bookingForm.notes}`,
      });
      if (insertError) throw insertError;
      toast({ title: "✅ Booking Submitted", description: "We'll be in touch to confirm your appointment." });
      setBookingOpen(false);
      setBookingForm({ service_type: "maintenance", preferred_date: "", notes: "" });
      validateTokenAndFetchData();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setBookingSubmitting(false);
    }
  };

  const invoiceMap = new Map(invoices.map((inv) => [inv.lead_id, inv]));
  const invoiceBalance = (inv: Invoice) =>
    Math.max(0, Math.round(((Number(inv.grand_total) || 0) - (Number(inv.amount_paid) || 0)) * 100) / 100);
  const totalOutstanding = Math.round(invoices.reduce((sum, inv) => sum + invoiceBalance(inv), 0) * 100) / 100;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary mb-4" />
          <p className="text-muted-foreground">Loading your portal...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-md w-full">
          <CardHeader className="text-center">
            <img src={logoOnLight} alt="0800-BE-COOL" className="h-16 mx-auto mb-4" />
            <CardTitle className="text-destructive">Access Error</CardTitle>
            <CardDescription>{error}</CardDescription>
          </CardHeader>
          <CardContent className="text-center">
            <Button onClick={() => window.location.href = OFFICE_TEL}>
              <Phone className="h-4 w-4 mr-2" />
              Contact Us
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!customer) return null;

  return (
    <div className="min-h-screen bg-[#F3F6FA] pb-6 dark:bg-[#0a1628] animate-fade-in">
      {/* Header */}
      <header className="bg-primary text-primary-foreground p-4 shadow-md border-b-4 border-accent-yellow">
        <div className="max-w-2xl mx-auto flex items-center gap-4">
          <img src={logo} alt="0800-BE-COOL" className="h-12" />
          <div>
            <h1 className="font-bold text-lg">Customer Portal</h1>
            <p className="text-primary-foreground/70 text-sm">Welcome, {customer.name}</p>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto p-4 space-y-6">
        {/* Book Maintenance CTA */}
        <Button
          onClick={() => setBookingOpen(true)}
          className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold py-6 px-6 rounded-xl shadow-lg transition-all duration-300 transform hover:scale-[1.02] text-base"
        >
          <Plus className="h-5 w-5 mr-2" />
          Book Maintenance
        </Button>

        {/* Quick Actions */}
        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="outline"
            className="h-auto py-4 flex flex-col items-center gap-2"
            onClick={() => navigate(`/customer/${token}/feedback`)}
          >
            <Star className="h-6 w-6 text-yellow-500" />
            <span>Give Feedback</span>
          </Button>
          <Button
            variant="outline"
            className="h-auto py-4 flex flex-col items-center gap-2"
            onClick={() => navigate(`/customer/${token}/invoices`)}
          >
            <FileText className="h-6 w-6 text-primary" />
            <span>View Invoices</span>
          </Button>
        </div>

        {/* Contact Info */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Your Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-muted-foreground" />
              <span>{customer.phone}</span>
            </div>
            {customer.email && (
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <span>{customer.email}</span>
              </div>
            )}
            {customer.address && (
              <p className="text-muted-foreground">{customer.address}</p>
            )}
          </CardContent>
        </Card>

        {/* Account summary */}
        {(invoices.length > 0 || quotes.length > 0) && (
          <Card className="border-t-4 border-t-accent-yellow" data-testid="portal-summary">
            <CardContent className="py-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Outstanding balance</p>
                <p className="text-2xl font-extrabold tabular-nums text-foreground">{formatRand(totalOutstanding)}</p>
              </div>
              <p className="text-right text-xs text-muted-foreground">
                {invoices.length} invoice{invoices.length === 1 ? "" : "s"}<br />
                {quotes.length} quote{quotes.length === 1 ? "" : "s"}
              </p>
            </CardContent>
          </Card>
        )}

        {/* Quotes */}
        {quotes.length > 0 && (
          <Card data-testid="portal-quotes">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                Your quotes
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {quotes.map((qt) => (
                <a
                  key={qt.id}
                  href={qt.public_token ? `/quote/${qt.public_token}` : undefined}
                  className="rounded-lg border border-border p-3 flex items-center justify-between gap-3 hover:bg-muted/30"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground whitespace-nowrap">Quote {qt.quote_number}</p>
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(qt.created_at), "dd MMM yyyy")}
                      {qt.reference_text ? ` · ${qt.reference_text}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="text-sm font-semibold tabular-nums">{formatRand(Number(qt.total) || 0)}</span>
                    <Badge variant="secondary" className="text-xs">{QUOTE_STATUS[qt.status] || qt.status}</Badge>
                  </div>
                </a>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Service History Timeline */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Calendar className="h-4 w-4" />
              Service History
            </CardTitle>
            <CardDescription>Your service timeline</CardDescription>
          </CardHeader>
          <CardContent>
            {jobs.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-4">
                No service history yet
              </p>
            ) : (
              <div className="relative pl-8">
                {/* Vertical timeline line */}
                <div className="absolute left-[15px] top-2 bottom-2 w-0.5 bg-primary/30" />

                <div className="space-y-4">
                  {jobs.map((job, index) => {
                    const statusConf = STATUS_CONFIG[job.status] || STATUS_CONFIG.pending;
                    const inv = invoiceMap.get(job.id);
                    const techName = job.assigned_agent_id ? agentNames[job.assigned_agent_id] : null;

                    return (
                      <div key={job.id} className="relative">
                        {/* Timeline dot */}
                        <div className={`absolute -left-8 top-3 w-4 h-4 rounded-full border-2 border-background ${statusConf.dotColor} z-10`} />

                        {/* Timeline card */}
                        <div className="rounded-lg border border-border p-4 transition-colors hover:bg-muted/30 dark:bg-card/80 dark:border-primary/20 dark:hover:bg-primary/5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              <p className="font-medium text-sm">{job.service_type}</p>
                              <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
                                <Clock className="h-3 w-3 shrink-0" />
                                {format(new Date(job.created_at), "dd MMM yyyy")}
                                {job.completed_at && (
                                  <span className="flex items-center gap-1">
                                    <CheckCircle className="h-3 w-3 text-green-500" />
                                    {format(new Date(job.completed_at), "dd MMM")}
                                  </span>
                                )}
                              </div>
                              {techName && (
                                <p className="text-xs text-muted-foreground mt-1">
                                  Technician: {techName}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-col items-end gap-1.5 shrink-0">
                              <Badge variant="secondary" className={`text-xs ${statusConf.color}`}>
                                {statusConf.label}
                              </Badge>
                              {inv && (
                                <button
                                  onClick={() => navigate(`/customer/${token}/invoice/${inv.id}`)}
                                  className="flex items-center gap-1 text-xs text-primary hover:underline font-medium"
                                >
                                  <FileText className="h-3 w-3" />
                                  {inv.invoice_number}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Invoices & payments */}
        {invoices.length === 0 && payments.length === 0 && quotes.length === 0 && (
          <Card data-testid="portal-no-account">
            <CardContent className="py-5 text-center text-sm text-muted-foreground">
              No quotes, invoices or payments on your account yet.
            </CardContent>
          </Card>
        )}
        {(invoices.length > 0 || payments.length > 0) && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                Invoices & payments
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {invoices.map((inv) => {
                const paid = Number(inv.amount_paid) || 0;
                const balance = Math.max(0, Math.round(((Number(inv.grand_total) || 0) - paid) * 100) / 100);
                return (
                  <div key={inv.id} role="button" tabIndex={0} onClick={() => navigate(`/customer/${token}/invoice/${inv.id}`)} className="cursor-pointer rounded-lg border border-border p-3 flex items-center justify-between gap-3 hover:bg-muted/30">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">Invoice {inv.invoice_number}</p>
                      <p className="text-xs text-muted-foreground">
                        Total {formatRand(Number(inv.grand_total) || 0)} · Paid {formatRand(paid)}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge variant="secondary" className="text-xs">
                        {balance <= 0 ? "Paid" : paid > 0 ? `${formatRand(balance)} due` : `${formatRand(balance)} due`}
                      </Badge>
                      {balance > 0 && inv.quote_token && (
                        <button type="button" onClick={() => navigate(`/customer/${token}/invoice/${inv.id}`)} className="text-xs text-primary font-medium hover:underline">View & pay</button>
                      )}
                    </div>
                  </div>
                );
              })}
              {payments.length > 0 && (
                <div className="pt-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Payments received</p>
                  {payments.map((p) => (
                    <div key={p.id} className="flex justify-between text-sm py-1 border-b border-border/50 last:border-0">
                      <span className="text-muted-foreground">{p.payment_date ? format(new Date(p.payment_date + (p.payment_date.length === 10 ? "T00:00:00" : "")), "dd MMM yyyy") : ""} · {p.invoice_number}</span>
                      <span className="font-medium text-foreground">{formatRand(Number(p.amount) || 0)}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Upcoming Maintenance */}
        {upcomingMaintenance.length > 0 && (
          <Card className="border-primary/20">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Wrench className="h-4 w-4 text-primary" />
                Upcoming Maintenance
              </CardTitle>
              <CardDescription>Your scheduled preventive maintenance</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {upcomingMaintenance.map((m) => (
                  <div key={m.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                    <div>
                      <p className="font-medium text-sm">
                        {m.contract_type.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase())}
                      </p>
                      {(m.equipment_brand || m.equipment_model) && (
                        <p className="text-xs text-muted-foreground">{m.equipment_brand} {m.equipment_model}</p>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-medium">{format(new Date(m.due_date), "dd MMM yyyy")}</p>
                      <Badge variant="outline" className="text-xs mt-1">{m.status}</Badge>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Contact Footer */}
        <Card className="bg-primary/5 border-primary/20">
          <CardContent className="py-4">
            <p className="text-sm text-center text-muted-foreground mb-3">
              Need help? Contact us anytime
            </p>
            <div className="flex justify-center gap-3">
              <Button size="sm" variant="outline" asChild>
                <a href={OFFICE_TEL}>
                  <Phone className="h-4 w-4 mr-2" />
                  Call {OFFICE_TEL_LABEL}
                </a>
              </Button>
              <Button size="sm" variant="outline" asChild>
                <a href={`mailto:${COMPANY.email}`}>
                  <Mail className="h-4 w-4 mr-2" />
                  Email
                </a>
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>

      <Footer />

      {/* Book Maintenance Dialog */}
      <Dialog open={bookingOpen} onOpenChange={setBookingOpen}>
        <DialogContent className="bg-background/95 backdrop-blur-md dark:bg-[#070e1a]/95 dark:border-primary/20">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wrench className="h-5 w-5 text-primary" />
              Book Maintenance
            </DialogTitle>
            <DialogDescription>
              Request a service appointment. We'll contact you to confirm.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Pre-filled customer info */}
            <div className="rounded-lg bg-muted/50 p-3 text-sm space-y-1">
              <p className="font-medium">{customer.name}</p>
              <p className="text-muted-foreground">{customer.phone}</p>
              {customer.address && <p className="text-muted-foreground">{customer.address}</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="service_type">Service Type</Label>
              <Select
                value={bookingForm.service_type}
                onValueChange={(v) => setBookingForm((prev) => ({ ...prev, service_type: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="maintenance">General Maintenance</SelectItem>
                  <SelectItem value="repair">Repair</SelectItem>
                  <SelectItem value="installation">Installation</SelectItem>
                  <SelectItem value="inspection">Inspection</SelectItem>
                  <SelectItem value="filter_clean">Filter Clean</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="preferred_date">Preferred Date</Label>
              <Input
                id="preferred_date"
                type="date"
                value={bookingForm.preferred_date}
                onChange={(e) => setBookingForm((prev) => ({ ...prev, preferred_date: e.target.value }))}
                min={new Date().toISOString().split("T")[0]}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="notes">Additional Notes</Label>
              <Textarea
                id="notes"
                placeholder="Describe the issue or any special requirements..."
                value={bookingForm.notes}
                onChange={(e) => setBookingForm((prev) => ({ ...prev, notes: e.target.value }))}
                rows={3}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setBookingOpen(false)}>Cancel</Button>
            <Button onClick={handleBookingSubmit} disabled={bookingSubmitting}>
              {bookingSubmitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Submit Booking
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default CustomerPortal;
