import { focusFirstInvalidField } from "@/lib/formValidation";
import { useRef, useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getUserCompanyId } from "@/lib/tenantUtils";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Users, MapPin, Radio, CalendarIcon, UserCheck, Wrench, Snowflake } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import LocationPicker, { type LocationChangeSource } from "./LocationPicker";
import { geocodeAddress } from "@/lib/geocodeAddress";
import { useUnsavedFlag } from "@/lib/buildInfo";
import { hasValidCoords } from "@/lib/leadCoords";
import { useNearbyAgents } from "@/hooks/useNearbyAgents";
import { useBroadcastSettings } from "@/hooks/useBroadcastSettings";
import { getBroadcastRadiusForType, formatDistance } from "@/lib/geolocation";
import { type CustomerMatch } from "@/lib/customerMatch";
import { laneFromServiceType, leadLaneFields, type LeadLane } from "@/lib/leadLane";
import { useLaneStaff } from "@/hooks/useLaneStaff";
import { useUnifiedClients, type UnifiedClient } from "@/hooks/useUnifiedClients";
import ClientTypeahead from "./ClientTypeahead";
import { TimeInput24 } from "@/components/ui/time-input-24";
import SameClientDialog from "@/components/leads/SameClientDialog";
import { type ClientBooking } from "@/lib/sameClient";
import { JobTypeChoice } from "@/components/jobs/JobTypeChoice";
import { leadServiceTypeFor, bookingSms, CALL_OUT_NOTE, type JobKind } from "@/lib/jobTypeChoice";

interface CreateLeadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-fill from this customer when the dialog opens (same as picking them in the name search). */
  customerId?: string | null;
}

interface NearbyAgent {
  agent_id: string;
  full_name: string;
  distance_km: number;
  is_available: boolean;
}

const CreateLeadDialog = ({ open, onOpenChange, customerId: prefillCustomerId }: CreateLeadDialogProps) => {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [dupRows, setDupRows] = useState<ClientBooking[] | null>(null);
  const [formData, setFormData] = useState({
    customer_name: "",
    company_name: "",
    email: "",
    customer_phone: "",
    customer_address: "",
    service_type: "",
    notes: "",
    priority: "medium",
  });
  const [scheduledDate, setScheduledDate] = useState<Date | undefined>(undefined);
  const [scheduledTime, setScheduledTime] = useState<string>("");
  const [showManualCoords, setShowManualCoords] = useState(false);

  // Format phone for WhatsApp (SA format)
  const formatPhoneForWhatsApp = (phone: string) => {
    const digits = phone.replace(/\D/g, '');
    if (digits.startsWith('0')) {
      return '+27' + digits.slice(1);
    }
    if (digits.startsWith('27')) {
      return '+' + digits;
    }
    return '+27' + digits;
  };
  const [latitude, setLatitude] = useState<number | null>(null);
  const [geocoding, setGeocoding] = useState(false);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [customRadius, setCustomRadius] = useState<number | null>(null);
  const [nearbyAgents, setNearbyAgents] = useState<NearbyAgent[]>([]);
  const [customerMatch, setCustomerMatch] = useState<CustomerMatch | null>(null);
  const [linkedCustomerId, setLinkedCustomerId] = useState<string | null>(null);
  const [laneOverride, setLaneOverride] = useState<LeadLane | "unknown" | null>(null);
  const [salesOwnerId, setSalesOwnerId] = useState<string>("");
  const [nameFocused, setNameFocused] = useState(false);
  const { data: existingClients = [] } = useUnifiedClients();
  const { toast } = useToast();

  // ── Device-only draft (POPIA: never sent to the server, cleared on save/cancel,
  // expires after 24h). Protects typed input from an accidental close or an
  // iPhone reload while the map is open.
  const draftKey = user?.id ? `fl:create-lead-draft:${user.id}` : null;
  const draftRestoredRef = useRef(false);
  const clearDraft = () => {
    if (!draftKey) return;
    try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
  };
  useEffect(() => {
    if (!open) { draftRestoredRef.current = false; return; }
    if (!draftKey || draftRestoredRef.current) return;
    draftRestoredRef.current = true;
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (!d || Date.now() - (d.savedAt || 0) > 24 * 3600 * 1000) { localStorage.removeItem(draftKey); return; }
      if (prefillCustomerId && d.linkedCustomerId && d.linkedCustomerId !== prefillCustomerId) return;
      if (d.formData) setFormData((p) => ({ ...p, ...d.formData }));
      if (typeof d.latitude === "number") setLatitude(d.latitude);
      if (typeof d.longitude === "number") setLongitude(d.longitude);
      if (d.scheduledDate) setScheduledDate(new Date(d.scheduledDate));
      if (d.scheduledTime) setScheduledTime(d.scheduledTime);
      if (typeof d.customRadius === "number") setCustomRadius(d.customRadius);
      if (d.linkedCustomerId) setLinkedCustomerId(d.linkedCustomerId);
      if (d.customerMatch) setCustomerMatch(d.customerMatch);
      if (d.laneOverride) setLaneOverride(d.laneOverride);
      if (d.salesOwnerId) setSalesOwnerId(d.salesOwnerId);
      toast({ title: "Draft restored", description: "Your unfinished lead was kept on this device." });
    } catch { /* ignore corrupt draft */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draftKey]);
  useEffect(() => {
    if (!open || !draftKey || !draftRestoredRef.current) return;
    const hasInput =
      Object.entries(formData).some(([k, v]) => k !== "priority" && String(v ?? "").trim() !== "") ||
      latitude != null || !!scheduledDate || !!scheduledTime;
    const t = window.setTimeout(() => {
      try {
        if (!hasInput) { localStorage.removeItem(draftKey); return; }
        localStorage.setItem(draftKey, JSON.stringify({
          savedAt: Date.now(), formData, latitude, longitude,
          scheduledDate: scheduledDate ? scheduledDate.toISOString() : null,
          scheduledTime, customRadius, linkedCustomerId, customerMatch, laneOverride, salesOwnerId,
        }));
      } catch { /* storage full / private mode: ignore */ }
    }, 300);
    return () => window.clearTimeout(t);
  }, [open, draftKey, formData, latitude, longitude, scheduledDate, scheduledTime, customRadius, linkedCustomerId, customerMatch, laneOverride, salesOwnerId]);
  // A stale-build auto-reload must not wipe a half-filled lead.
  useUnsavedFlag(open && !!(formData.customer_name || formData.customer_phone || formData.customer_address || formData.notes));
  const handleDialogOpenChange = (o: boolean) => {
    if (!o) clearDraft();
    onOpenChange(o);
  };

  const persistCustomerCoords = async (customerId: string, lat: number, lng: number) => {
    try {
      await supabase.from("customers").update({ latitude: lat, longitude: lng }).eq("id", customerId);
      const { data: primary } = await supabase
        .from("customer_locations")
        .select("id")
        .eq("customer_id", customerId)
        .eq("is_primary", true)
        .maybeSingle();
      if (primary?.id) {
        await supabase
          .from("customer_locations")
          .update({ latitude: lat, longitude: lng })
          .eq("id", primary.id);
      }
    } catch {
      /* best effort */
    }
  };

  const handleSelectClient = async (client: UnifiedClient) => {
    const customerId = client.customer_id!;
    setLinkedCustomerId(customerId);
    setCustomerMatch({
      id: customerId,
      name: client.name,
      phone: client.phone,
      email: client.email,
      matchedOn: "phone",
    });

    // Fetch the FULL customer record (+ primary location) so the lead is complete
    const [{ data: cust }, { data: loc }] = await Promise.all([
      supabase.from("customers").select("*").eq("id", customerId).single(),
      supabase
        .from("customer_locations")
        .select("address, latitude, longitude, notes")
        .eq("customer_id", customerId)
        .eq("is_primary", true)
        .maybeSingle(),
    ]);
    if (!cust) return;

    // Build a complete address from structured fields, falling back to the combined field
    const addressParts = [
      cust.primary_address_line1,
      cust.primary_address_line2,
      cust.city,
      cust.postal_code,
      cust.area,
    ].filter((p): p is string => !!p && p.trim() !== "");
    const fullAddress =
      addressParts.length > 0
        ? addressParts.join(", ")
        : cust.address || loc?.address || "";

    const name =
      cust.name ||
      [cust.first_name, cust.last_name].filter(Boolean).join(" ") ||
      cust.company_name ||
      client.name;

    // Strip +27 prefix for the phone field
    const phone = cust.phone || client.phone || "";
    const digits = phone.replace(/\D/g, "");
    const localPhone = digits.startsWith("27") ? digits.slice(2) : digits.startsWith("0") ? digits.slice(1) : digits;

    setFormData((p) => ({
      ...p,
      customer_name: name,
      company_name: cust.company_name || "",
      email: cust.email || "",
      customer_phone: localPhone,
      customer_address: fullAddress || p.customer_address,
      notes: cust.notes || loc?.notes || p.notes,
    }));

    // Map pin from the customer or their primary location
    const lat = cust.latitude ?? loc?.latitude ?? null;
    const lng = cust.longitude ?? loc?.longitude ?? null;
    if (hasValidCoords(lat, lng)) {
      setLatitude(Number(lat));
      setLongitude(Number(lng));
    } else if (fullAddress.trim().length > 2) {
      // No stored coords — geocode the composed address (ZA bias) so a pin still drops.
      setLatitude(null);
      setLongitude(null);
      setGeocoding(true);
      const geo = await geocodeAddress(fullAddress);
      setGeocoding(false);
      // Only auto-pin a precise match. A vague area match (town centre, suburb)
      // is never pinned silently; the rep places the pin on the property.
      if (geo && geo.precise !== false && hasValidCoords(geo.latitude, geo.longitude)) {
        setLatitude(geo.latitude);
        setLongitude(geo.longitude);
        // Persist so the next lead for this client already has a pin (address text untouched)
        void persistCustomerCoords(customerId, geo.latitude, geo.longitude);
      }
    } else {
      setLatitude(null);
      setLongitude(null);
    }

    setCustomerMatch({
      id: customerId,
      name,
      phone: cust.phone || client.phone,
      email: cust.email,
      matchedOn: "phone",
    });
  };
  // Opened from a customer (row menu / detail page): run the same prefill as picking them.
  // Reads go through the user's own session, so RLS role/company scoping applies.
  const prefilledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!open) { prefilledFor.current = null; return; }
    if (!prefillCustomerId || prefilledFor.current === prefillCustomerId) return;
    prefilledFor.current = prefillCustomerId;
    void handleSelectClient({
      id: prefillCustomerId, customer_id: prefillCustomerId, name: "", phone: "", email: null,
      address: null, notes: null, created_at: "", source: "customer",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefillCustomerId]);
  const { findNearbyAgents, loading: loadingAgents } = useNearbyAgents();
  const { settings: broadcastSettings } = useBroadcastSettings();
  const { salesStaff, laneById } = useLaneStaff();
  const [saved, setSaved] = useState<{ kind: JobKind; day: string; time: string } | null>(null);

  // Lane: derived from the service type, dispatcher can override
  const derivedLane = laneFromServiceType(formData.service_type);
  const lane: LeadLane | null =
    laneOverride === null ? derivedLane : laneOverride === "unknown" ? null : laneOverride;

  // Only service leads get a geofenced first-accept broadcast
  const canBroadcast = lane === "service";

  // Calculate effective radius based on service type
  const effectiveRadius = customRadius ?? getBroadcastRadiusForType(formData.service_type, broadcastSettings);


  // Fetch nearby agents when location or radius changes
  useEffect(() => {
    const fetchAgents = async () => {
      if (canBroadcast && latitude && longitude && effectiveRadius) {
        const agents = await findNearbyAgents(latitude, longitude, effectiveRadius);
        // Service lane only: never offer a lead to someone who is not a technician
        setNearbyAgents(agents.filter(a => (laneById.get(a.agent_id) ?? "service") === "service"));
      } else {
        setNearbyAgents([]);
      }
    };
    fetchAgents();
  }, [latitude, longitude, effectiveRadius, findNearbyAgents, canBroadcast, laneById]);


  // Lead filtering (9 Oct): office/app entry needs an appointment date AND time (salespeople are only offered
  // leads whose slot fits their day). Mandy/website leads are not affected (no DB constraint).
  const hasAppointment = !!scheduledDate && /^\d{1,2}:\d{2}/.test(scheduledTime || "");
  const isFormValid =
    formData.customer_name.trim() !== "" &&
    formData.customer_phone.trim() !== "" &&
    formData.customer_address.trim() !== "" &&
    formData.service_type.trim() !== "" &&
    latitude !== null &&
    longitude !== null &&
    hasAppointment;

  const handleLocationChange = (
    lat: number,
    lng: number,
    address?: string,
    source?: LocationChangeSource,
  ) => {
    setLatitude(lat);
    setLongitude(lng);
    // Pin-first: a tap, drag, GPS or search pick fills the address (typing still overrides)
    if (address && source) {
      setFormData(prev => ({ ...prev, customer_address: address }));
    }
    // Keep the linked customer's pin corrected too (address text stays as-is)
    if (linkedCustomerId) {
      void persistCustomerCoords(linkedCustomerId, lat, lng);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.customer_name.trim()) {
      focusFirstInvalidField(["customer_name", "lead-customer-name"]);
      toast({ title: "Enter the client's name", description: "Add a client name before creating the lead.", variant: "destructive" });
      return;
    }
    if (!formData.customer_phone.trim()) {
      focusFirstInvalidField(["customer_phone", "lead-customer-phone"]);
      toast({ title: "Enter a phone number", description: "Add a contact number for this client.", variant: "destructive" });
      return;
    }
    if (!formData.customer_address.trim()) {
      focusFirstInvalidField(["customer_address", "lead-customer-address"]);
      toast({ title: "Add the site address", description: "Enter the address where the work is needed.", variant: "destructive" });
      return;
    }
    if (!formData.service_type.trim()) {
      focusFirstInvalidField(["service_type"]);
      toast({ title: "Choose a service type", description: "Select what kind of job this is.", variant: "destructive" });
      return;
    }
    if (!latitude || !longitude) {
      toast({ title: "Drop a pin on the map", description: "Pick an address or place the map pin before creating the lead.", variant: "destructive" });
      return;
    }
    if (!hasAppointment) {
      focusFirstInvalidField(["scheduled_date", "scheduled_time"]);
      toast({ title: "Add the appointment date and time", description: "A lead can't be saved without them.", variant: "destructive" });
      return;
    }
    // Same-client check (12 Oct): ask before creating a second booking for a client who already has one.
    setLoading(true);
    try {
      const { data: hits } = await (supabase as any).rpc("client_open_bookings", {
        p_phone: formatPhoneForWhatsApp(formData.customer_phone) || null,
        p_email: formData.email || null,
        p_customer_id: linkedCustomerId,
        p_address: formData.customer_address || null,
        p_name: formData.customer_name || null,
      });
      if (Array.isArray(hits) && hits.length > 0) { setDupRows(hits as ClientBooking[]); setLoading(false); return; }
    } catch { /* check is best-effort; the server guard still applies */ }
    await saveLead(null);
  };

  /** Replace: move the existing booking to the new date/time instead of creating a lead. */
  const replaceExisting = async (existing: ClientBooking) => {
    setLoading(true);
    try {
      const scheduledDateStr = scheduledDate ? format(scheduledDate, "yyyy-MM-dd") : null;
      const patch: Record<string, any> = { scheduled_date: scheduledDateStr, scheduled_time: scheduledTime || null };
      if (formData.notes?.trim()) {
        const { data: cur } = await supabase.from("leads").select("notes").eq("id", existing.lead_id).maybeSingle();
        patch.notes = [cur?.notes || "", `--- Rebooked from New Lead (${format(new Date(), "d MMM HH:mm")}) ---`, formData.notes.trim()].filter(Boolean).join("\n");
      }
      const { error } = await supabase.from("leads").update(patch).eq("id", existing.lead_id);
      if (error) throw error;
      toast({ title: "Existing booking moved", description: `${existing.customer_name || "Client"} is now booked for ${scheduledDateStr} ${scheduledTime}. No new lead was created.` });
      setDupRows(null);
      clearDraft();
      onOpenChange(false);
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const saveLead = async (secondVisitOf: string | null) => {
    setLoading(true);

    try {
      // Format phone number for WhatsApp
      const formattedPhone = formatPhoneForWhatsApp(formData.customer_phone);

      const company_id = await getUserCompanyId(user?.id);
      const assignedAgentId = lane === "sales" && salesOwnerId ? salesOwnerId : null;

      // Automatic, non-skippable customer resolution: reuse a strong match or create one
      let customerId: string | null = linkedCustomerId;
      if (!customerId) {
        const nameParts = formData.customer_name.trim().split(/\s+/);
        const { data: matches } = await supabase.rpc("check_customer_duplicates", {
          p_phone: formattedPhone,
          p_email: formData.email || null,
          p_first_name: nameParts[0] || null,
          p_last_name: nameParts.slice(1).join(" ") || null,
          p_address: formData.customer_address || null,
        });
        // Auto-link only when phone or email agrees (0.8 threshold);
        // name-only similarity stays a suggestion, never auto-linked.
        const strong = (matches || []).find(
          (m: any) =>
            (m.match_score ?? 0) >= 0.8 &&
            (m.match_type === "exact_phone" || m.match_type === "exact_email")
        );
        const suggestion = (matches || []).find(
          (m: any) => m.match_type === "name_suggestion"
        );
        if (suggestion) {
          toast({
            title: "Possible existing customer",
            description: `${suggestion.first_name ?? ""} ${suggestion.last_name ?? ""} looks similar — a new record was still created. Check Customers to merge if it's the same person.`,
          });
        }
        if (strong) {
          customerId = strong.id;
          // Backfill a missing email on the matched customer
          if (formData.email) {
            await supabase
              .from("customers")
              .update({ email: formData.email })
              .eq("id", customerId)
              .is("email", null);
          }
        } else {
          const { data: newCustomer, error: custError } = await supabase
            .from("customers")
            .insert({
              name: formData.customer_name.trim(),
              first_name: nameParts[0] || null,
              last_name: nameParts.slice(1).join(" ") || null,
              company_name: formData.company_name || null,
              phone: formattedPhone,
              email: formData.email || null,
              address: formData.customer_address || null,
              status: "lead",
              company_id,
            })
            .select("id")
            .single();
          if (custError) throw custError;
          customerId = newCustomer.id;
        }
      }
      const scheduledDateStr = scheduledDate ? format(scheduledDate, "yyyy-MM-dd") : null;
      const { data: insertedLead, error } = await supabase.from("leads").insert({
        customer_name: formData.customer_name,
        company_name: formData.company_name || null,
        email: formData.email || null,
        customer_phone: formattedPhone,
        customer_address: formData.customer_address,
        service_type: formData.service_type,
        notes: formData.notes,
        priority: formData.priority,
        latitude,
        longitude,
        broadcast_radius_km: canBroadcast ? customRadius : null,
        scheduled_date: scheduledDateStr,
        scheduled_time: scheduledTime || null,
        status: "pending",
        company_id,
        customer_id: customerId,
        assigned_agent_id: assignedAgentId,
        ...leadLaneFields(lane),
        ...(secondVisitOf ? { dup_ok: true, second_visit_of: secondVisitOf } : {}),
      } as any).select("id").single();

      if (error) throw error;

      // Assigned person + date/time => this is a calendar job. Mirror onto job_schedules.
      if (insertedLead?.id && assignedAgentId && scheduledDateStr && scheduledTime) {
        const [h, m] = scheduledTime.split(":").map(Number);
        const endHour = Math.min((h || 0) + 1, 23);
        await supabase.from("job_schedules").insert({
          lead_id: insertedLead.id,
          agent_id: assignedAgentId,
          scheduled_date: scheduledDateStr,
          start_time: scheduledTime,
          end_time: `${String(endHour).padStart(2, "0")}:${String(m || 0).padStart(2, "0")}`,
        });
      }


      toast({
        title: "Lead Created",
        description:
          lane === "sales"
            ? salesOwnerId
              ? `Sales lead assigned to ${salesStaff.find(s => s.id === salesOwnerId)?.full_name ?? "sales"}`
              : "Sales lead created — pick a salesperson in the dispatch inbox"
            : lane === "service"
              ? nearbyAgents.length > 0
                ? `Notifying ${nearbyAgents.length} technician${nearbyAgents.length > 1 ? "s" : ""} within ${effectiveRadius}km`
                : "Service lead created - no technicians in range"
              : "Lead created — needs a human to pick sales or service",
      });


      setFormData({
        customer_name: "",
        company_name: "",
        email: "",
        customer_phone: "",
        customer_address: "",
        service_type: "",
        notes: "",
        priority: "medium",
      });
      setLatitude(null);
      setLongitude(null);
      setCustomRadius(null);
      setScheduledDate(undefined);
      setScheduledTime("");
      setNearbyAgents([]);
      setCustomerMatch(null);
      setLinkedCustomerId(null);
      setLaneOverride(null);
      setSalesOwnerId("");
      setDupRows(null);
      clearDraft();
      setSaved({ kind: formData.service_type === "Technical/Repairs" ? "service" : "installation", day: scheduledDateStr ? format(scheduledDate!, "EEE d MMM") : "", time: scheduledTime || "" });

      onOpenChange(false);
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        className="max-w-md max-h-[90vh] overflow-y-auto"
        onInteractOutside={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onFocusOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Create New Lead</DialogTitle>
          <DialogDescription>
            Add a new customer lead for field agents
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="customer_name">
              Customer Name <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <Input
                id="customer_name"
                value={formData.customer_name}
                onChange={(e) =>
                  setFormData({ ...formData, customer_name: e.target.value })
                }
                onFocus={() => setNameFocused(true)}
                onBlur={() => setTimeout(() => setNameFocused(false), 150)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setNameFocused(false);
                }}
                required
                placeholder="Full name"
                autoComplete="off"
              />
              <ClientTypeahead
                query={formData.customer_name}
                open={nameFocused && !linkedCustomerId}
                clients={existingClients}
                onSelect={handleSelectClient}
              />
            </div>
            {formData.customer_name === "" && (
              <p className="text-xs text-muted-foreground">Required – enter the customer's full name</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="customer_phone">
              Phone Number (WhatsApp) <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">
                +27
              </span>
              <Input
                id="customer_phone"
                type="tel"
                className="pl-12"
                placeholder="82 123 4567"
                value={formData.customer_phone}
                onChange={(e) => {
                  // Strip +27 or leading 0 if user pastes full number
                  let value = e.target.value.replace(/^\+?27/, '').replace(/^0/, '');
                  setFormData({ ...formData, customer_phone: value });
                }}
                required
              />
            </div>
            {formData.customer_phone && (
              <p className="text-xs text-muted-foreground">
                WhatsApp: {formatPhoneForWhatsApp(formData.customer_phone)}
              </p>
            )}

            {/* Customer dedup prompt */}
            {linkedCustomerId && customerMatch ? (
              <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 p-2.5 text-xs">
                <UserCheck className="h-4 w-4 text-primary shrink-0" />
                <span className="flex-1">
                  Linked to <strong>{customerMatch.name || "existing customer"}</strong>
                </span>
                <button
                  type="button"
                  className="text-primary hover:underline font-medium"
                  onClick={() => {
                    setLinkedCustomerId(null);
                  }}
                >
                  Unlink
                </button>
              </div>
            ) : null}
          </div>


          <div className="space-y-2">
            <Label>
              Location & Address <span className="text-destructive">*</span>
            </Label>
            <LocationPicker
              latitude={latitude}
              longitude={longitude}
              addressHint={formData.customer_address}
              onLocationChange={handleLocationChange}
            />
            {geocoding ? (
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Loader2 className="h-3 w-3 animate-spin" /> Finding this client's address on the map…
              </p>
            ) : latitude === null || longitude === null ? (
              <p className="text-xs text-muted-foreground">
                No pin yet — search the map or tap it to drop a pin.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Pin looks wrong? Drag it, tap the map, or search.
              </p>
            )}
          </div>


          <div className="space-y-2">
            <Label htmlFor="customer_address">
              Address <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="customer_address"
              placeholder="Address will auto-fill when you search, or enter manually"
              value={formData.customer_address}
              onChange={(e) =>
                setFormData({ ...formData, customer_address: e.target.value })
              }
              required
            />
          </div>

          <JobTypeChoice
            value={formData.service_type === "Technical/Repairs" ? "service" : formData.service_type === "Sales/Consultation" ? "installation" : null}
            onChange={(k) => { setFormData({ ...formData, service_type: leadServiceTypeFor(k) }); setLaneOverride(null); }}
          />

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="priority">Priority</Label>
              <Select
                value={formData.priority}
                onValueChange={(value) =>
                  setFormData({ ...formData, priority: value })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="high">
                    <span className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-destructive" />
                      High
                    </span>
                  </SelectItem>
                  <SelectItem value="medium">
                    <span className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-orange-500" />
                      Medium
                    </span>
                  </SelectItem>
                  <SelectItem value="low">
                    <span className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-muted-foreground" />
                      Low
                    </span>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Sales owner picker */}
          {lane === "sales" && (
            <div className="space-y-2">
              <Label>Salesperson (optional)</Label>
              <Select value={salesOwnerId} onValueChange={setSalesOwnerId}>
                <SelectTrigger>
                  <SelectValue placeholder={salesStaff.length ? "Assign to…" : "No sales-lane people yet"} />
                </SelectTrigger>
                <SelectContent>
                  {salesStaff.map(s => (
                    <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Tag people as Sales on the Team page to grow this list.
              </p>
            </div>
          )}


          {/* Scheduled Date & Time */}
          <div className="space-y-2">
            <Label>Appointment date & time <span className="text-destructive">*</span></Label>
            <div className="flex gap-2">
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "flex-1 justify-start text-left font-normal",
                      !scheduledDate && "text-muted-foreground"
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {scheduledDate ? format(scheduledDate, "d MMM yyyy") : "Date"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={scheduledDate}
                    onSelect={setScheduledDate}
                    initialFocus
                    disabled={(date) => date < new Date(new Date().setHours(0, 0, 0, 0))}
                  />
                </PopoverContent>
              </Popover>
              <TimeInput24
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="w-28"
                placeholder="Time"
              />
            </div>
            {!hasAppointment && (
              <p className="text-xs text-muted-foreground" data-testid="lead-needs-appointment">
                Required: pick the date and time of the appointment.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="notes">Issue Description (Optional)</Label>
            <Textarea
              id="notes"
              placeholder="Describe the customer's issue or service request..."
              value={formData.notes}
              onChange={(e) =>
                setFormData({ ...formData, notes: e.target.value })
              }
              rows={3}
            />
          </div>

          {/* Manual Coordinates (collapsible) */}
          <div className="space-y-2">
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-primary underline"
              onClick={() => setShowManualCoords(!showManualCoords)}
            >
              {showManualCoords ? 'Hide' : 'Enter'} coordinates manually
            </button>
            {showManualCoords && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="latitude" className="text-xs">Latitude</Label>
                  <Input
                    id="latitude"
                    type="number"
                    step="any"
                    placeholder="-33.9249"
                    value={latitude ?? ''}
                    onChange={(e) => setLatitude(e.target.value ? parseFloat(e.target.value) : null)}
                  />
                </div>
                <div>
                  <Label htmlFor="longitude" className="text-xs">Longitude</Label>
                  <Input
                    id="longitude"
                    type="number"
                    step="any"
                    placeholder="18.4241"
                    value={longitude ?? ''}
                    onChange={(e) => setLongitude(e.target.value ? parseFloat(e.target.value) : null)}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Broadcast Radius Preview — service lane only */}
          {lane !== "service" && formData.service_type && (
            <div className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
              {lane === "sales"
                ? "No broadcast for sales leads — a named salesperson owns this one."
                : "No broadcast until a human picks sales or service."}
            </div>
          )}
          {canBroadcast && latitude && longitude && (

            <div className="border rounded-lg p-4 space-y-3 bg-muted/30">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Radio className="h-4 w-4 text-primary" />
                  <span className="text-sm font-medium">Broadcast Radius</span>
                </div>
                <Badge variant="outline" className="text-xs">
                  {effectiveRadius}km
                </Badge>
              </div>
              
              <div className="flex items-center gap-4">
                <Slider
                  value={[customRadius ?? effectiveRadius]}
                  onValueChange={([value]) => setCustomRadius(value)}
                  min={5}
                  max={100}
                  step={5}
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-xs"
                  onClick={() => setCustomRadius(null)}
                >
                  Reset
                </Button>
              </div>

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <div className="flex items-center gap-1">
                  <Users className="h-3 w-3" />
                  {loadingAgents ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <span>
                      {nearbyAgents.length} agent{nearbyAgents.length !== 1 ? 's' : ''} in range
                    </span>
                  )}
                </div>
                {nearbyAgents.length > 0 && (
                  <span className="text-primary">
                    Closest: {formatDistance(nearbyAgents[0].distance_km)}
                  </span>
                )}
              </div>

              {nearbyAgents.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {nearbyAgents.slice(0, 5).map((agent) => (
                    <Badge 
                      key={agent.agent_id} 
                      variant="secondary" 
                      className="text-xs"
                    >
                      <MapPin className="h-2.5 w-2.5 mr-1" />
                      {agent.full_name} ({formatDistance(agent.distance_km)})
                    </Badge>
                  ))}
                  {nearbyAgents.length > 5 && (
                    <Badge variant="outline" className="text-xs">
                      +{nearbyAgents.length - 5} more
                    </Badge>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex gap-2 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleDialogOpenChange(false)}
              className="flex-1"
            >
              Cancel
            </Button>
            <Button type="submit" disabled={loading} className="flex-1">
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {loading ? "Creating…" : "Create Lead"}
            </Button>
          </div>
        </form>
      </DialogContent>
      <SameClientDialog rows={dupRows} busy={loading}
        onReplace={replaceExisting}
        onSecondVisit={(b) => saveLead(b.lead_id)}
        onCancel={() => setDupRows(null)} />
      <Dialog open={!!saved} onOpenChange={(o) => { if (!o) setSaved(null); }}>
        <DialogContent className="max-w-md" data-testid="lead-saved">
          <DialogHeader><DialogTitle>Saved ✓</DialogTitle></DialogHeader>
          {saved?.kind === "service" ? (
            <div className="space-y-3 text-sm">
              <div className="font-semibold inline-flex items-center gap-1.5"><Wrench className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />Service call-out booked for scheduling</div>
              <div className="text-xs text-muted-foreground">Request type: Service</div>
              <div className="rounded-lg border border-orange-300 bg-orange-50 p-3 dark:border-orange-400/40 dark:bg-orange-500/15 dark:text-orange-100"><b>Tell the client now:</b> {CALL_OUT_NOTE}</div>
              <div className="text-xs text-muted-foreground">Booking SMS / email text (includes the call-out line):</div>
              <div className="rounded-lg border bg-muted/40 p-2 text-xs">{bookingSms({ kind: "service", day: saved.day || "the booked day", time: saved.time })}</div>
            </div>
          ) : (
            <div className="space-y-2 text-sm">
              <div className="font-semibold inline-flex items-center gap-1.5"><Snowflake className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />Installation lead created</div>
              <div className="text-xs text-muted-foreground">Request type: New sale · shows as Quote until the quote is accepted</div>
              <div className="rounded-lg border border-green-300 bg-green-50 p-3 dark:border-emerald-400/40 dark:bg-emerald-500/15 dark:text-emerald-100">Free sales site visit → rep offer (or the client's own rep) → quote → deposit</div>
            </div>
          )}
          <Button onClick={() => setSaved(null)}>Done</Button>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
};

export default CreateLeadDialog;