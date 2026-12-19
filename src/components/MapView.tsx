import { useEffect, useState, useRef, useImperativeHandle, forwardRef, useCallback } from "react";
import { callSummaryHtml } from "@/lib/callSummary";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import mapboxgl from 'mapbox-gl';
import { SOUTH_AFRICA_MAP_LIMITS, clampCenterToSouthAfrica } from '@/lib/southAfricaMapBounds';
import 'mapbox-gl/dist/mapbox-gl.css';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MapPin, Key, Loader2, AlertCircle, Layers, Navigation, LocateFixed, Maximize2, Minimize2, ExternalLink } from "lucide-react";
import { createTeardropMarkerElement } from "@/utils/MarkerUtils";
import StatusFilterButtons, { LeadStatusFilter } from "@/components/StatusFilterButtons";
import { leadStatusCategory } from "@/lib/leadStatusCategory";
import { Switch } from "@/components/ui/switch";
import { getMapboxToken, getMapboxTokenSync } from "@/lib/mapboxToken";
import { mapAvailabilityOf, mapFailureAction, mapFailureMessage, mapFillStyle, type MapAvailability } from "@/lib/phoneMapFrame";
import { hasValidCoords, resolveLeadCoords } from "@/lib/leadCoords";
import { attachPaymentTotals, DepositInvoiceRow } from "@/lib/depositInvoice";
import { getDepositChipState, depositChipLabel } from "@/components/shared/DepositPaymentChip";
import { formatRand } from "@/utils/formatRand";
import { fetchLeadBookings, bookingFromLead, formatBookingWhen, type BookingInfo } from "@/lib/leadBooking";

interface AgentLocation {
  agent_id: string;
  latitude: number;
  longitude: number;
  is_available: boolean;
  last_updated: string | null;
  profiles?: { full_name: string };
}

interface Lead {
  id: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  service_type: string;
  notes: string | null;
  latitude: number;
  longitude: number;
  status: string;
  created_at: string;
  assigned_agent_id?: string | null;
}

export interface MapViewHandle {
  panToLocation: (lat: number, lng: number) => void;
  panToLocationAndOpenPopup: (lat: number, lng: number, leadId: string) => void;
  showSearchResult: (lat: number, lng: number, name: string, address?: string) => void;
  getMapboxToken: () => string | null;
  setTrafficEnabled: (enabled: boolean) => void;
  getTrafficEnabled: () => boolean;
  toggleStatusFilter: (status: LeadStatusFilter) => void;
  /** Show exactly these statuses (same state the filter chips drive). */
  setStatusFilters: (statuses: LeadStatusFilter[]) => void;
  /** Underlying Mapbox map (null until loaded) — used by overlay layers such as job pins. */
  getMap: () => mapboxgl.Map | null;
  /** Rebuild the map after a visible failure. The canvas stays mounted so this can run. */
  retry: () => void;
}

export interface MapStatusState {
  filters: Set<LeadStatusFilter>;
  counts: Record<LeadStatusFilter, number>;
}

interface MapViewProps {
  onStatusFiltersChange?: (filters: Set<LeadStatusFilter>) => void;
  onLeadClick?: (lead: Lead) => void;
  /** Kept so existing callers compile. The map never shows another company's staff. */
  showAllAgents?: boolean;
  hideChromeControls?: boolean;
  /** Hide the floating in-canvas status filter bar (when rendered in the page header instead). */
  hideStatusFilters?: boolean;
  /** Emits current filter selection + per-status counts so a parent can render the pills. */
  onStatusStateChange?: (state: MapStatusState) => void;
  /** Home/job wash: streets only. No client panels, staff pins, or other markers. */
  geographyOnly?: boolean;
  /** Home renders this outside the map so a failure is not trapped under a wash. */
  onAvailabilityChange?: (state: MapAvailability) => void;
}


const formatTimeAgo = (createdAt: string): string => {
  const now = new Date();
  const created = new Date(createdAt);
  const diffMs = now.getTime() - created.getTime();
  const diffMins = Math.floor(diffMs / 60000);

  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
};

const escapeHtml = (text: string | null | undefined): string => {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
};

const MapView = forwardRef<MapViewHandle, MapViewProps>(({ onStatusFiltersChange, onLeadClick, hideChromeControls = false, hideStatusFilters = true, onStatusStateChange, onAvailabilityChange, geographyOnly = false }, ref) => {
  const MAP_CHROME_BOTTOM_OFFSET_PX = 64;
  const { user } = useAuth();
  const [agents, setAgents] = useState<AgentLocation[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [center, setCenter] = useState({ lat: -34.0522, lng: 22.2922 });
  const [mapLoaded, setMapLoaded] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [showTokenInput, setShowTokenInput] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [tokenError, setTokenError] = useState("");
  const [loadingStatus, setLoadingStatus] = useState("Initializing...");
  const [loadingTimeout, setLoadingTimeout] = useState(false);
  const [trafficEnabled, setTrafficEnabled] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [statusFilters, setStatusFilters] = useState<Set<LeadStatusFilter>>(
    new Set(["pending", "accepted", "in_progress"])
  );
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<mapboxgl.Map | null>(null);
  const styleLoadedRef = useRef(false);
  const retryRef = useRef<() => void>(() => {});
  const agentMarkersRef = useRef<Map<string, mapboxgl.Marker>>(new Map());
  const leadMarkersRef = useRef<Map<string, mapboxgl.Marker>>(new Map());
  const customerLocationMarkersRef = useRef<Map<string, mapboxgl.Marker>>(new Map());
  const geographyOnlyRef = useRef(geographyOnly);
  geographyOnlyRef.current = geographyOnly;
  const [customerLocations, setCustomerLocations] = useState<any[]>([]);
  // Deposit truth per lead (lead_id -> deposit invoice with settled allocation totals)
  const [depositByLead, setDepositByLead] = useState<Map<string, DepositInvoiceRow>>(new Map());
  // Live "Booked" info (linked open job's tech + schedule) per lead, for the info popup.
  const [bookingByLead, setBookingByLead] = useState<Map<string, BookingInfo>>(new Map());
  const bookingLeadKey = leads.map((l) => `${l.id}:${l.status}`).join(",");
  useEffect(() => {
    let cancelled = false;
    const ids = leads.filter((l) => l.status !== "completed" && l.status !== "cancelled").map((l) => l.id);
    fetchLeadBookings(ids).then((m) => { if (!cancelled) setBookingByLead(m); }).catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingLeadKey]);
  const searchMarkerRef = useRef<mapboxgl.Marker | null>(null);
  const userLocationMarkerRef = useRef<mapboxgl.Marker | null>(null);
  const userWatchIdRef = useRef<number | null>(null);
  const loadingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const leadsRef = useRef<Lead[]>([]);
  const statusFiltersRef = useRef<Set<LeadStatusFilter>>(new Set(["pending", "accepted", "in_progress"]));
  useEffect(() => { leadsRef.current = leads; }, [leads]);
  useEffect(() => { statusFiltersRef.current = statusFilters; }, [statusFilters]);

  // Publish filter selection + counts so a parent (page header) can render the pills.
  useEffect(() => {
    onStatusStateChange?.({
      filters: new Set(statusFilters),
      counts: {
        pending: leads.filter((l) => leadStatusCategory(l.status) === "pending").length,
        accepted: leads.filter((l) => leadStatusCategory(l.status) === "accepted").length,
        in_progress: leads.filter((l) => leadStatusCategory(l.status) === "in_progress").length,
        completed: leads.filter((l) => leadStatusCategory(l.status) === "completed").length,
        cancelled: leads.filter((l) => leadStatusCategory(l.status) === "cancelled").length,
      },
    });
  }, [statusFilters, leads, onStatusStateChange]);
  const initialBoundsFitRef = useRef(false);
  const missingAgentCountsRef = useRef<Map<string, number>>(new Map());
  const missingLeadCountsRef = useRef<Map<string, number>>(new Map());

  // Inject CSS for the pulsing live-location dot (once)
  useEffect(() => {
    const id = "mapview-user-location-style";
    if (document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    style.innerHTML = `
      .mv-user-location { position: relative; width: 20px; height: 20px; }
      .mv-user-location .mv-dot {
        position: absolute; inset: 4px; border-radius: 9999px;
        background: #1d4ed8; border: 2px solid #ffffff;
        box-shadow: 0 0 0 1px rgba(0,0,0,0.25), 0 2px 6px rgba(0,0,0,0.35);
      }
      .mv-user-location .mv-pulse {
        position: absolute; inset: 0; border-radius: 9999px;
        background: rgba(29, 78, 216, 0.35);
        animation: mv-pulse 1.8s ease-out infinite;
      }
      @keyframes mv-pulse {
        0% { transform: scale(0.6); opacity: 0.9; }
        100% { transform: scale(2.6); opacity: 0; }
      }
    `;
    document.head.appendChild(style);
  }, []);

  const upsertUserLocationMarker = useCallback((lat: number, lng: number) => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (userLocationMarkerRef.current) {
      userLocationMarkerRef.current.setLngLat([lng, lat]);
      return;
    }
    const el = document.createElement("div");
    el.className = "mv-user-location";
    el.innerHTML = '<div class="mv-pulse"></div><div class="mv-dot"></div>';
    const popup = new mapboxgl.Popup({ offset: 14, closeButton: false }).setHTML(
      '<div style="font-size:12px;font-weight:600;color:#1d4ed8;">You are here</div>'
    );
    userLocationMarkerRef.current = new mapboxgl.Marker({ element: el, anchor: "center" })
      .setLngLat([lng, lat])
      .setPopup(popup)
      .addTo(map);
  }, []);

  const applyMapChromeBottomOffset = useCallback(() => {
    const root = mapRef.current;
    if (!root) return;

    const bottomLeft = root.querySelector('.mapboxgl-ctrl-bottom-left') as HTMLElement | null;
    if (bottomLeft) bottomLeft.style.bottom = `${MAP_CHROME_BOTTOM_OFFSET_PX}px`;

    const bottomRight = root.querySelector('.mapboxgl-ctrl-bottom-right') as HTMLElement | null;
    if (bottomRight) bottomRight.style.bottom = `${MAP_CHROME_BOTTOM_OFFSET_PX}px`;
  }, []);

  // Apply control offsets reliably (HMR / style reloads can prevent the map "load" handler from re-running)
  useEffect(() => {
    if (showTokenInput) return;
    const timers = [0, 50, 250, 800].map((ms) =>
      window.setTimeout(() => applyMapChromeBottomOffset(), ms)
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [mapLoaded, showTokenInput, applyMapChromeBottomOffset]);

  // ResizeObserver to trigger map.resize() when container dimensions change (tab switches, panel toggles).
  // iOS Safari also changes the visual viewport when the URL bar or keyboard moves.
  useEffect(() => {
    const container = mapRef.current;
    if (!container || !mapInstanceRef.current) return;
    const resize = () => mapInstanceRef.current?.resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    window.addEventListener("resize", resize);
    window.visualViewport?.addEventListener("resize", resize);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", resize);
      window.visualViewport?.removeEventListener("resize", resize);
    };
  }, [mapLoaded]);

  // Expose panToLocation and panToLocationAndOpenPopup methods via ref
  useImperativeHandle(ref, () => ({
    panToLocation: (lat: number, lng: number) => {
      if (!hasValidCoords(lat, lng)) {
        console.warn('[MapView] panToLocation: invalid coordinates ignored', { lat, lng });
        return;
      }
      console.log('[MapView] panToLocation called:', { lat, lng, mapLoaded, hasMap: !!mapInstanceRef.current });
      
      if (!mapInstanceRef.current) {
        console.warn('[MapView] panToLocation: Map instance not available');
        return;
      }
      
      if (!mapLoaded) {
        console.warn('[MapView] panToLocation: Map not yet loaded');
        return;
      }
      
      try {
        mapInstanceRef.current.flyTo({
          center: [lng, lat],
          zoom: 15,
          duration: 1000,
          essential: true,
        });
        console.log('[MapView] panToLocation: flyTo initiated successfully');
      } catch (error) {
        console.error('[MapView] panToLocation: flyTo failed', error);
      }
    },
    panToLocationAndOpenPopup: (lat: number, lng: number, leadId: string) => {
      if (!hasValidCoords(lat, lng)) {
        console.warn('[MapView] panToLocationAndOpenPopup: location not confirmed for lead', leadId);
        return;
      }
      console.log('[MapView] panToLocationAndOpenPopup called:', { lat, lng, leadId, mapLoaded, hasMap: !!mapInstanceRef.current });
      
      if (!mapInstanceRef.current) {
        console.warn('[MapView] panToLocationAndOpenPopup: Map instance not available');
        return;
      }
      
      if (!mapLoaded) {
        console.warn('[MapView] panToLocationAndOpenPopup: Map not yet loaded');
        return;
      }
      
      try {
        mapInstanceRef.current.flyTo({
          center: [lng, lat],
          zoom: 15,
          duration: 1000,
          essential: true,
        });
        console.log('[MapView] panToLocationAndOpenPopup: flyTo initiated');

        // Open popup after fly animation completes. If the marker is filtered
        // out of the current view, enable that lead's status filter first so
        // its pin is rendered, then retry.
        const openPopupFor = (retries = 6) => {
          const marker = leadMarkersRef.current.get(leadId);
          console.log('[MapView] Looking for marker:', leadId, 'Found:', !!marker, 'retriesLeft:', retries);

          if (!marker) {
            // Try to unhide by enabling the lead's status filter.
            const lead = leadsRef.current.find((l) => l.id === leadId);
            const status = lead?.status as LeadStatusFilter | undefined;
            if (status && !statusFiltersRef.current.has(status)) {
              console.log('[MapView] Enabling status filter to reveal lead:', status);
              setStatusFilters((prev) => {
                const next = new Set(prev);
                next.add(status);
                return next;
              });
            }
            if (retries > 0) {
              setTimeout(() => openPopupFor(retries - 1), 250);
            } else if (lead) {
              // Final fallback: drop a temporary highlight pin so the user
              // still sees a marker at the lead's location.
              if (searchMarkerRef.current) {
                searchMarkerRef.current.remove();
                searchMarkerRef.current = null;
              }
              const popup = new mapboxgl.Popup({ offset: 28, closeButton: true }).setHTML(
                `<div style="font-family:inherit;min-width:180px"><div style="font-weight:600;font-size:13px;margin-bottom:2px">${escapeHtml(lead.customer_name)}</div>${lead.customer_address ? `<div style="font-size:12px;color:#555">${escapeHtml(lead.customer_address)}</div>` : ''}</div>`
              );
              searchMarkerRef.current = new mapboxgl.Marker({ color: '#157098' })
                .setLngLat([lng, lat])
                .setPopup(popup)
                .addTo(mapInstanceRef.current!);
              searchMarkerRef.current.togglePopup();
            }
            return;
          }

          // Close all other popups first
          leadMarkersRef.current.forEach((m, id) => {
            if (id !== leadId) m.getPopup()?.remove();
          });
          agentMarkersRef.current.forEach((m) => m.getPopup()?.remove());

          // Open this popup
          marker.togglePopup();

          // Add pulse animation to marker
          const el = marker.getElement();
          if (el) {
            el.style.animation = "pulse 0.6s ease-out 3";
            setTimeout(() => {
              el.style.animation = "";
            }, 1800);
          }
        };

        setTimeout(() => openPopupFor(), 1100);
      } catch (error) {
        console.error('[MapView] panToLocationAndOpenPopup: flyTo failed', error);
      }
    },
    showSearchResult: (lat: number, lng: number, name: string, address?: string) => {
      const map = mapInstanceRef.current;
      if (!map || !mapLoaded) return;
      try {
        map.flyTo({ center: [lng, lat], zoom: 16, duration: 1000, essential: true });
        if (searchMarkerRef.current) {
          searchMarkerRef.current.remove();
          searchMarkerRef.current = null;
        }
        const popup = new mapboxgl.Popup({ offset: 28, closeButton: true }).setHTML(
          `<div style="font-family:inherit;min-width:180px"><div style="font-weight:600;font-size:13px;margin-bottom:2px">${name.replace(/</g, '&lt;')}</div>${address ? `<div style="font-size:12px;color:#555">${address.replace(/</g, '&lt;')}</div>` : ''}</div>`
        );
        searchMarkerRef.current = new mapboxgl.Marker({ color: '#157098' })
          .setLngLat([lng, lat])
          .setPopup(popup)
          .addTo(map);
        searchMarkerRef.current.togglePopup();
      } catch (e) {
        console.error('[MapView] showSearchResult failed', e);
      }
    },
    getMapboxToken: () => {
      return mapboxgl.accessToken || getMapboxTokenSync();
    },
    setTrafficEnabled: (enabled: boolean) => setTrafficEnabled(enabled),
    getTrafficEnabled: () => trafficEnabled,
    getMap: () => (mapLoaded ? mapInstanceRef.current : null),
    retry: () => retryRef.current(),
    toggleStatusFilter: (status: LeadStatusFilter) => {
      setStatusFilters((prev) => {
        const next = new Set(prev);
        if (next.has(status)) next.delete(status);
        else next.add(status);
        onStatusFiltersChange?.(next);
        return next;
      });
    },
    setStatusFilters: (statuses: LeadStatusFilter[]) => {
      const next = new Set(statuses);
      setStatusFilters(next);
      onStatusFiltersChange?.(next);
    },
  }), [mapLoaded, trafficEnabled, onStatusFiltersChange]);


  useEffect(() => {
    if (!geographyOnlyRef.current) fetchData();
    const cleanupSubscription = geographyOnlyRef.current ? () => {} : subscribeToUpdates();

    // Load Mapbox public token from shared source (env / edge function / cache)
    (async () => {
      const stored = getMapboxTokenSync();
      if (stored && stored.startsWith("pk.")) {
        initializeMap(stored);
        return;
      }
      const fetched = await getMapboxToken();
      if (fetched && fetched.startsWith("pk.")) {
        initializeMap(fetched);
      } else {
        setMapFailed(true);
        setLoadingStatus("Map token unavailable");
      }
    })();

    // Refresh markers every minute to update time badges (safe-guarded by updateMarkers)
    const intervalId = setInterval(() => {
      updateMarkers();
    }, 60000);

    return () => {
      clearInterval(intervalId);
      if (loadingTimeoutRef.current) {
        clearTimeout(loadingTimeoutRef.current);
      }

      // Cleanup realtime subscriptions
      cleanupSubscription?.();

      // Stop watching live location
      if (userWatchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(userWatchIdRef.current);
        userWatchIdRef.current = null;
      }
      if (userLocationMarkerRef.current) {
        userLocationMarkerRef.current.remove();
        userLocationMarkerRef.current = null;
      }

      // Remove markers first (prevents dangling DOM nodes)
      clearAllMarkers();

      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.remove();
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, []);

  const clearAllMarkers = () => {
    agentMarkersRef.current.forEach((marker) => {
      try {
        marker.remove();
      } catch {
        // ignore
      }
    });
    leadMarkersRef.current.forEach((marker) => {
      try {
        marker.remove();
      } catch {
        // ignore
      }
    });
    agentMarkersRef.current.clear();
    leadMarkersRef.current.clear();
    missingAgentCountsRef.current.clear();
    missingLeadCountsRef.current.clear();
  };

  const fetchData = async () => {
    if (geographyOnlyRef.current) {
      setAgents([]);
      setLeads([]);
      setCustomerLocations([]);
      return;
    }
    // Get current user's company to scope data
    const currentUserId = user?.id;
    let companyId: string | null = null;

    if (currentUserId) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("company_id")
        .eq("id", currentUserId)
        .maybeSingle();
      companyId = profile?.company_id ?? null;
    }

    // Fetch agent locations - only for agents in the same company
    const { data: agentData } = await supabase
      .from("agent_locations")
      .select("*")
      .order("last_updated", { ascending: false });

    // Fetch leads scoped to company
    let leadQuery = supabase.from("leads").select("*");
    if (companyId) {
      leadQuery = leadQuery.eq("company_id", companyId);
    }
    const { data: leadData } = await leadQuery;

    if (agentData) {
      // Fetch profiles with company_id to filter by company
      const agentsWithProfiles = await Promise.all(
        agentData.map(async (agent) => {
          const { data: profile } = await supabase
            .from("profiles")
            .select("full_name, company_id")
            .eq("id", agent.agent_id)
            .maybeSingle();
          return { ...agent, profiles: profile, profileCompanyId: profile?.company_id };
        })
      );

      // Live Map is this company's staff. RLS enforces the same limit.
      const companyAgents = companyId
        ? agentsWithProfiles.filter((a) => a.profileCompanyId === companyId)
        : [];

      // Drop stale locations (older than 15 minutes or missing timestamp)
      const FRESHNESS_MS = 15 * 60 * 1000;
      const now = Date.now();
      const freshAgents = companyAgents.filter((a) => {
        if (!a.last_updated) return false;
        const ts = new Date(a.last_updated).getTime();
        return Number.isFinite(ts) && now - ts <= FRESHNESS_MS;
      });

      setAgents(freshAgents as any);
    }
    if (leadData) {
      // Prefer linked customer primary location coords; geocode + persist otherwise.
      const withCoords = await resolveLeadCoords(leadData as any[]);
      setLeads(withCoords as any);

      // Deposit truth per lead: quote -> deposit invoice -> settled payment allocation.
      // Same source of truth as DepositPaymentChip (attachPaymentTotals).
      try {
        const leadIds = (withCoords as any[]).map((l) => l.id).filter(Boolean);
        const nextDepositByLead = new Map<string, DepositInvoiceRow>();
        if (leadIds.length > 0) {
          const { data: quoteRows } = await supabase
            .from("quotes")
            .select("id, lead_id")
            .in("lead_id", leadIds);
          const quoteIds = (quoteRows || []).map((q: any) => q.id).filter(Boolean);
          if (quoteIds.length > 0) {
            const { data: invRows } = await supabase
              .from("invoices")
              .select("id, invoice_number, status, grand_total, paid_date, notes, quote_id")
              .in("quote_id", quoteIds);
            const invoices = await attachPaymentTotals((invRows || []) as any[]);
            const invByQuote = new Map<string, any>();
            for (const inv of invoices as any[]) {
              if (inv.quote_id && !invByQuote.has(inv.quote_id)) invByQuote.set(inv.quote_id, inv);
            }
            for (const q of (quoteRows || []) as any[]) {
              const inv = invByQuote.get(q.id);
              if (inv && q.lead_id && !nextDepositByLead.has(q.lead_id)) {
                nextDepositByLead.set(q.lead_id, inv as DepositInvoiceRow);
              }
            }
          }
        }
        setDepositByLead(nextDepositByLead);
      } catch (e) {
        console.warn("[MapView] deposit allocation lookup failed", e);
      }
    }

    // Fetch customer locations for company (multi-site pins)
    if (companyId) {
      const { data: locData } = await (supabase as any)
        .from("customer_locations")
        .select("id, label, address, latitude, longitude, customer_id, customers(name)")
        .eq("company_id", companyId);
      if (locData) {
        setCustomerLocations(
          locData.filter((l: any) =>
            l.latitude != null && l.longitude != null &&
            Number(l.latitude) !== 0 && Number(l.longitude) !== 0
          )
        );
      }
    }
  };

  const subscribeToUpdates = () => {
    const agentChannel = supabase
      .channel("agent-locations")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "agent_locations",
        },
        () => fetchData()
      )
      .subscribe();

    const leadChannel = supabase
      .channel("leads-updates")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "leads",
        },
        () => fetchData()
      )
      .subscribe();

    const locChannel = supabase
      .channel("customer-locations-updates")
      .on("postgres_changes", { event: "*", schema: "public", table: "customer_locations" }, () => fetchData())
      .subscribe();

    return () => {
      supabase.removeChannel(agentChannel);
      supabase.removeChannel(leadChannel);
      supabase.removeChannel(locChannel);
    };
  };

  const handleRetryMap = async () => {
    clearAllMarkers();
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }
    initialBoundsFitRef.current = false;
    setMapLoaded(false);
    setMapFailed(false);
    const t = getMapboxTokenSync() || (await getMapboxToken());
    if (t) initializeMap(t);
    else {
      setMapFailed(true);
      setLoadingStatus("Map token unavailable");
    }
  };
  retryRef.current = handleRetryMap;

  const initializeMap = (rawToken: string) => {
    if (!mapRef.current) return;

    const token = rawToken.trim();

    // Clear any existing timeout
    if (loadingTimeoutRef.current) {
      clearTimeout(loadingTimeoutRef.current);
    }

    setLoadingStatus("Connecting to Mapbox...");
    setLoadingTimeout(false);
    styleLoadedRef.current = false;

    if (typeof mapboxgl.supported === "function" && !mapboxgl.supported()) {
      setMapFailed(true);
      setLoadingStatus("This browser can't draw the map.");
      return;
    }

    try {
      // Always set the token before creating the map
      mapboxgl.accessToken = token;

      // Re-init cleanly if needed
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
      clearAllMarkers();
      initialBoundsFitRef.current = false;
      setMapLoaded(false);

      setLoadingStatus("Loading map tiles...");

      mapInstanceRef.current = new mapboxgl.Map({
        container: mapRef.current,
        style: "mapbox://styles/mapbox/streets-v12",
        center: clampCenterToSouthAfrica([center.lng, center.lat], [22.2922, -34.0522]),
        zoom: 12,
        ...SOUTH_AFRICA_MAP_LIMITS,
        // Hide the Mapbox attribution / info control (bottom-right ⓘ)
        attributionControl: false,
      });

      mapInstanceRef.current.addControl(new mapboxgl.NavigationControl(), "bottom-left");

      // Apply offsets immediately (controls are typically mounted right after addControl)
      applyMapChromeBottomOffset();

      // Set a timeout for loading
      loadingTimeoutRef.current = setTimeout(() => {
        if (!mapLoaded) {
          setLoadingTimeout(true);
          setLoadingStatus("Map is taking longer than expected...");
        }
      }, 10000);
      
      // Offset the navigation control above the footer after map loads
      mapInstanceRef.current.on("load", () => {
        styleLoadedRef.current = true;
        applyMapChromeBottomOffset();
        // Trigger resize so Mapbox recalculates container dimensions
        mapInstanceRef.current?.resize();
        if (loadingTimeoutRef.current) {
          clearTimeout(loadingTimeoutRef.current);
        }

        // Decorative homes: no "you are here" pin and no live watch. A one-shot jump still shows local streets.
        if (geographyOnlyRef.current && navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              try {
                mapInstanceRef.current?.jumpTo({ center: [pos.coords.longitude, pos.coords.latitude], zoom: 12 });
              } catch (e) {
                console.warn("[MapView] geography jump failed", e);
              }
            },
            () => {},
            { maximumAge: 600_000, timeout: 4000 },
          );
        } else if (navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const { latitude, longitude } = pos.coords;
              setCenter({ lat: latitude, lng: longitude });
              upsertUserLocationMarker(latitude, longitude);
              try {
                mapInstanceRef.current?.flyTo({
                  center: [longitude, latitude],
                  zoom: 14,
                  duration: 1200,
                  essential: true,
                });
                initialBoundsFitRef.current = true;
              } catch (e) {
                console.warn('[MapView] auto-center flyTo failed', e);
              }
            },
            (err) => {
              console.warn('[MapView] auto-center geolocation denied/failed', err);
            },
            { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
          );

          // Continuous live-location tracking — updates the pulsing dot
          if (userWatchIdRef.current === null) {
            userWatchIdRef.current = navigator.geolocation.watchPosition(
              (pos) => upsertUserLocationMarker(pos.coords.latitude, pos.coords.longitude),
              (err) => console.warn('[MapView] watchPosition error', err),
              { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
            );
          }
        }


        // Add clustering source for leads
        const map = mapInstanceRef.current!;
        if (!map.getSource("leads-cluster")) {
          map.addSource("leads-cluster", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
            cluster: true,
            clusterMaxZoom: 14,
            clusterRadius: 50,
          });

          map.addLayer({
            id: "clusters",
            type: "circle",
            source: "leads-cluster",
            filter: ["has", "point_count"],
            paint: {
              "circle-color": [
                "step", ["get", "point_count"],
                "#29A9E1", 10,
                "#f59e0b", 30,
                "#ef4444",
              ],
              "circle-radius": ["step", ["get", "point_count"], 20, 10, 30, 30, 40],
              "circle-stroke-width": 2,
              "circle-stroke-color": "rgba(255,255,255,0.5)",
            },
          });

          map.addLayer({
            id: "cluster-count",
            type: "symbol",
            source: "leads-cluster",
            filter: ["has", "point_count"],
            layout: {
              "text-field": "{point_count_abbreviated}",
              "text-font": ["DIN Offc Pro Medium", "Arial Unicode MS Bold"],
              "text-size": 12,
            },
            paint: { "text-color": "#ffffff" },
          });

          // Zoom into cluster on click
          map.on("click", "clusters", (e) => {
            const features = map.queryRenderedFeatures(e.point, { layers: ["clusters"] });
            if (!features.length) return;
            const clusterId = features[0].properties?.cluster_id;
            const source = map.getSource("leads-cluster") as mapboxgl.GeoJSONSource;
            source.getClusterExpansionZoom(clusterId, (err, zoom) => {
              if (err) return;
              map.easeTo({
                center: (features[0].geometry as any).coordinates,
                zoom: zoom!,
              });
            });
          });

          map.on("mouseenter", "clusters", () => { map.getCanvas().style.cursor = "pointer"; });
          map.on("mouseleave", "clusters", () => { map.getCanvas().style.cursor = ""; });
        }

        setLoadingStatus("Map loaded!");
        setLoadingTimeout(false);
        setMapFailed(false);
        setMapLoaded(true);
      });

      mapInstanceRef.current.on("error", (e) => {
        const raw = (e as { error?: { status?: number; message?: string; url?: string } })?.error;
        console.error("[Mapbox] error event:", raw ?? e);
        if (mapFailureAction(raw, styleLoadedRef.current) === "ignore") return;
        if (loadingTimeoutRef.current) {
          clearTimeout(loadingTimeoutRef.current);
        }
        setMapFailed(true);
        setLoadingTimeout(true);
        setLoadingStatus(mapFailureMessage(raw));
      });
    } catch (error) {
      console.error("[Mapbox] initializeMap threw:", error);
      if (loadingTimeoutRef.current) {
        clearTimeout(loadingTimeoutRef.current);
      }
      setMapFailed(true);
    }
  };

  // Toggle traffic layer
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapLoaded) return;

    if (trafficEnabled) {
      if (!map.getSource("mapbox-traffic")) {
        map.addSource("mapbox-traffic", {
          type: "vector",
          url: "mapbox://mapbox.mapbox-traffic-v1",
        });
        map.addLayer({
          id: "traffic-layer",
          type: "line",
          source: "mapbox-traffic",
          "source-layer": "traffic",
          paint: {
            "line-color": [
              "match", ["get", "congestion"],
              "low", "#22c55e",
              "moderate", "#f59e0b",
              "heavy", "#ef4444",
              "severe", "#7f1d1d",
              "#6b7280",
            ],
            "line-width": 2,
            "line-opacity": 0.7,
          },
        }, "clusters"); // Insert below clusters
      }
    } else {
      if (map.getLayer("traffic-layer")) map.removeLayer("traffic-layer");
      if (map.getSource("mapbox-traffic")) map.removeSource("mapbox-traffic");
    }
  }, [trafficEnabled, mapLoaded]);

  // Draw route polyline for selected agent's job sequence
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapLoaded) return;

    // Clean up existing route
    if (map.getLayer("agent-route")) map.removeLayer("agent-route");
    if (map.getSource("agent-route")) map.removeSource("agent-route");

    if (!selectedAgentId) return;

    const agentLeads = leads
      .filter((l) => l.status !== "completed" && l.status !== "cancelled" && l.status !== "resolved_before_visit")
      .filter((l) => {
        // In a full implementation you'd check assigned_agent_id
        // For now show all active leads as a potential route
        return true;
      });

    const agent = agents.find((a) => a.agent_id === selectedAgentId);
    if (!agent || agentLeads.length === 0) return;

    // Build coordinates: agent location -> each lead location
    const coords: [number, number][] = [
      [agent.longitude, agent.latitude],
      ...agentLeads.map((l) => [l.longitude, l.latitude] as [number, number]),
    ];

    const lineGeoJSON: GeoJSON.Feature = {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: coords,
      },
      properties: {},
    };

    map.addSource("agent-route", {
      type: "geojson",
      data: lineGeoJSON,
    });

    map.addLayer({
      id: "agent-route",
      type: "line",
      source: "agent-route",
      paint: {
        "line-color": "#157098",
        "line-width": 3,
        "line-dasharray": [2, 2],
        "line-opacity": 0.8,
      },
    });
  }, [selectedAgentId, leads, agents, mapLoaded]);

  // Update cluster source data when leads change
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapLoaded) return;

    const source = map.getSource("leads-cluster") as mapboxgl.GeoJSONSource | undefined;
    if (!source) return;

    // Only cluster completed leads (active ones use individual markers)
    const completedFeatures = leads
      .filter((l) => leadStatusCategory(l.status) === "completed" && statusFilters.has("completed"))
      .map((l) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [l.longitude, l.latitude] },
        properties: { id: l.id, status: l.status },
      }));

    source.setData({ type: "FeatureCollection", features: completedFeatures });
  }, [leads, statusFilters, mapLoaded]);

  // Customer-location pins (multi-site). Rendered as small blue pins separate from leads.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapLoaded) return;

    const seen = new Set<string>();
    customerLocations.forEach((loc: any) => {
      seen.add(loc.id);
      const lat = Number(loc.latitude);
      const lng = Number(loc.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const custName = loc.customers?.name || "Customer";
      const popupHTML =
        `<div style="font-family:system-ui;font-size:12px;min-width:180px">
           <div style="font-weight:600;color:#157098">📍 ${escapeHtml(loc.label || "Location")}</div>
           <div style="color:#111;margin-top:2px">${escapeHtml(custName)}</div>
           <div style="color:#666;margin-top:2px">${escapeHtml(loc.address || "")}</div>
         </div>`;

      let marker = customerLocationMarkersRef.current.get(loc.id);
      if (!marker) {
        const el = document.createElement("div");
        el.style.width = "18px";
        el.style.height = "18px";
        el.style.borderRadius = "50%";
        el.style.background = "#157098";
        el.style.border = "2px solid white";
        el.style.boxShadow = "0 1px 3px rgba(0,0,0,0.4)";
        el.style.cursor = "pointer";
        el.title = `${loc.label || "Location"} — ${custName}`;

        const popup = new mapboxgl.Popup({ offset: 12, closeOnClick: false, maxWidth: "260px" }).setHTML(popupHTML);
        marker = new mapboxgl.Marker({ element: el, anchor: "center" })
          .setLngLat([lng, lat])
          .setPopup(popup)
          .addTo(map);
        el.addEventListener("mouseenter", () => { if (!popup.isOpen()) marker!.togglePopup(); });
        el.addEventListener("mouseleave", () => {
          setTimeout(() => {
            const pel = popup.getElement();
            if (pel && pel.matches(":hover")) return;
            if (popup.isOpen()) marker!.togglePopup();
          }, 200);
        });
        customerLocationMarkersRef.current.set(loc.id, marker);
      } else {
        marker.setLngLat([lng, lat]);
        marker.getPopup()?.setHTML(popupHTML);
      }
    });

    // Remove pins for locations no longer present
    customerLocationMarkersRef.current.forEach((m, id) => {
      if (!seen.has(id)) {
        try { m.remove(); } catch { /* noop */ }
        customerLocationMarkersRef.current.delete(id);
      }
    });
  }, [customerLocations, mapLoaded]);


  useEffect(() => {
    if (mapLoaded && mapInstanceRef.current && (agents.length > 0 || leads.length > 0)) {
      updateMarkers();
    }
  }, [agents, leads, mapLoaded, statusFilters, onLeadClick, depositByLead, bookingByLead]);

  const updateMarkers = () => {
    const map = mapInstanceRef.current;
    // Geography homes never draw staff or client pins.
    if (geographyOnlyRef.current) return;
    // Guard against calling while map is being re-initialized.
    if (!map) return;
    if (typeof (map as any).getCanvasContainer === "function" && !(map as any).getCanvasContainer()) return;



    const getLeadColor = (status: string) => {
      switch (status) {
        case "pending":
          return "#ef4444"; // Red
        case "accepted":
        case "claimed":
          return "#eab308"; // Yellow
        case "in_progress":
          return "#22c55e"; // Green
        case "completed":
          return "#000000"; // Black
        default:
          return "#6b7280";
      }
    };

    const statusColors: Record<string, string> = {
      pending: "#f59e0b",
      accepted: "#3b82f6",
      in_progress: "#f97316",
      completed: "#22c55e",
      cancelled: "#ef4444",
    };

    const buildLeadPopupHTML = (lead: Lead) => {
      const statusColor = statusColors[lead.status] || "#6b7280";
      const rawLabel = (lead.status || "").replace("_", " ");
      const ownTech = lead.assigned_agent_id ? (agents.find((a) => a.agent_id === lead.assigned_agent_id)?.profiles?.full_name || null) : null;
      const booking = bookingByLead.get(lead.id) ?? bookingFromLead(lead as any, ownTech);
      const bookingWhen = booking ? formatBookingWhen(booking.when) : null;
      const statusLabel = booking ? "Booked" : (lead.status === "accepted" || lead.status === "claimed") ? "Claimed" : rawLabel;
      const statusColorFinal = booking ? "#157098" : statusColor;
      const bookingHtml = booking ? `
            <div data-booked-info style="display: flex; flex-direction: column; gap: 1px; margin-top: 6px; padding: 6px 8px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 6px;">
              <span style="font-size: 10px; color: #1e40af; text-transform: uppercase; letter-spacing: 0.03em; font-weight: 600;">Booked</span>
              <span style="font-size: 12px; color: #1e3a8a; font-weight: 600;">${escapeHtml(booking.techName || "Tech assigned")}</span>
              ${bookingWhen ? `<span style="font-size: 11px; color: #1e40af;">${escapeHtml(bookingWhen)}</span>` : ""}
            </div>` : "";
      const safeName = escapeHtml(lead.customer_name);
      const safeService = escapeHtml(lead.service_type);
      const safeAddress = escapeHtml(lead.customer_address);
      const safePhone = escapeHtml(lead.customer_phone);
      const encodedAddress = encodeURIComponent(lead.customer_address);
      const navigationUrl = `https://www.google.com/maps/search/?api=1&query=${encodedAddress}`;
      const isClaimed = lead.status === "accepted" || lead.status === "claimed";
      const assignedAgentName = lead.assigned_agent_id
        ? (agents.find((a) => a.agent_id === lead.assigned_agent_id)?.profiles?.full_name || "Assigned agent")
        : null;
      const safeAgent = escapeHtml(assignedAgentName);

      // Deposit chip (same wording/colours as DepositPaymentChip; allocation-only truth)
      const depInvoice = depositByLead.get(lead.id);
      const depState = getDepositChipState(depInvoice, { accepted: false });
      let depositChipHtml = "";
      if (depInvoice && depState) {
        const isPaid = depState === "paid";
        const chipText = depositChipLabel(depInvoice) ?? "";
        const chipBg = isPaid ? "#d1fae5" : "#fef3c7";
        const chipBorder = isPaid ? "#6ee7b7" : "#fde68a";
        const chipColor = isPaid ? "#047857" : "#b45309";
        depositChipHtml = `
            <div style="display: flex; align-items: center; gap: 6px; margin-top: 6px;">
              <span style="background: ${chipBg}; border: 1px solid ${chipBorder}; color: ${chipColor}; font-size: 10px; font-weight: 600; padding: 2px 8px; border-radius: 9999px;">${chipText}</span>
            </div>`;
      }

      return `
        <div style="min-width: 240px; font-family: system-ui, -apple-system, sans-serif;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
            <div>
              <div style="font-weight: 600; font-size: 14px; color: #1f2937;">${safeName}</div>
              <div style="font-size: 11px; color: #6b7280;">${safeService}</div>
            </div>
            <span style="background: ${statusColorFinal}; color: white; font-size: 10px; font-weight: 500; padding: 2px 8px; border-radius: 9999px; text-transform: capitalize;">${statusLabel}</span>
          </div>

          <div style="display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: #374151;">
            <a href="${navigationUrl}" target="_blank" rel="noopener noreferrer" style="display: flex; align-items: flex-start; gap: 6px; text-decoration: none; color: inherit; padding: 4px; margin: -4px; border-radius: 4px; transition: background 0.15s;" onmouseover="this.style.background='#f3f4f6'" onmouseout="this.style.background='transparent'">
              <svg style="width: 14px; height: 14px; color: #157098; flex-shrink: 0; margin-top: 1px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
              <span style="font-size: 11px; color: #157098; text-decoration: underline;">${safeAddress}</span>
              <svg style="width: 12px; height: 12px; color: #157098; flex-shrink: 0; margin-left: auto;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path></svg>
            </a>

            <div style="display: flex; align-items: center; gap: 6px;">
              <svg style="width: 14px; height: 14px; color: #9ca3af; flex-shrink: 0;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"></path></svg>
              <a href="tel:${safePhone}" style="color: #157098; text-decoration: none; font-size: 11px;">${safePhone}</a>
            </div>

            ${lead.notes ? `
            <div style="display: flex; align-items: flex-start; gap: 6px; margin-top: 4px; padding-top: 6px; border-top: 1px solid #e5e7eb;">
              <svg style="width: 14px; height: 14px; color: #9ca3af; flex-shrink: 0; margin-top: 1px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
              <span style="font-size: 11px; color: #6b7280; min-width: 0;">${callSummaryHtml(lead as any)}</span>
            </div>
            ` : ""}

            ${bookingHtml}

            ${isClaimed && !booking ? `
            <div style="display: flex; align-items: center; gap: 6px; margin-top: 6px; padding: 6px 8px; background: #fef3c7; border: 1px solid #fde68a; border-radius: 6px;">
              <svg style="width: 14px; height: 14px; color: #b45309; flex-shrink: 0;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"></path></svg>
              <div style="display: flex; flex-direction: column; gap: 1px; min-width: 0;">
                <span style="font-size: 10px; color: #92400e; text-transform: uppercase; letter-spacing: 0.03em; font-weight: 600;">Claimed by</span>
                <span style="font-size: 12px; color: #78350f; font-weight: 600;">${safeAgent || "Unassigned"}</span>
              </div>
            </div>
            ` : ""}

            ${depositChipHtml}

            <div style="display: flex; align-items: center; gap: 4px; margin-top: 4px; font-size: 10px; color: #9ca3af;">
              <svg style="width: 12px; height: 12px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
              ${lead.created_at ? formatTimeAgo(lead.created_at) : ""}
            </div>

            <div style="display: flex; align-items: center; justify-content: center; margin-top: 8px; padding-top: 8px; border-top: 1px solid #e5e7eb;">
              <span style="font-size: 11px; color: #157098; font-weight: 500;">Click pin for more info</span>
            </div>
          </div>
        </div>
      `;
    };

    // Remove stale agent markers (be resilient to transient empty fetches)
    const STALE_REMOVE_THRESHOLD = 1;
    const nextAgentIds = new Set(agents.map((a) => a.agent_id));

    // Reset missing counters for agents that are present
    nextAgentIds.forEach((id) => missingAgentCountsRef.current.delete(id));

    agentMarkersRef.current.forEach((marker, agentId) => {
      if (!nextAgentIds.has(agentId)) {
        const nextMisses = (missingAgentCountsRef.current.get(agentId) ?? 0) + 1;
        missingAgentCountsRef.current.set(agentId, nextMisses);

        // Only remove after N consecutive misses to prevent "vanish" behavior
        if (nextMisses >= STALE_REMOVE_THRESHOLD) {
          try {
            marker.remove();
          } catch {
            // ignore
          }
          agentMarkersRef.current.delete(agentId);
          missingAgentCountsRef.current.delete(agentId);
        }
      }
    });

    // Upsert agent markers - use brand blue for field agents
    const AGENT_MARKER_COLOR = "#157098"; // Brand blue matching header
    
    agents.forEach((agent) => {
      const statusColor = agent.is_available ? "#10b981" : "#6b7280";
      const statusLabel = agent.is_available ? "Available" : "Busy";
      const lastUpdated = agent.last_updated ? formatTimeAgo(agent.last_updated) : "Unknown";

      const popupHTML = `
        <div style="min-width: 200px; font-family: system-ui, -apple-system, sans-serif;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
            <div style="font-weight: 600; font-size: 14px; color: #1f2937;">${escapeHtml(agent.profiles?.full_name) || "Agent"}</div>
            <span style="background: ${statusColor}; color: white; font-size: 10px; font-weight: 500; padding: 2px 8px; border-radius: 9999px;">${statusLabel}</span>
          </div>
          <div style="display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: #374151;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <svg style="width: 14px; height: 14px; color: #9ca3af; flex-shrink: 0;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
              <span style="font-size: 11px;">${agent.latitude.toFixed(5)}, ${agent.longitude.toFixed(5)}</span>
            </div>
            <div style="display: flex; align-items: center; gap: 4px; font-size: 10px; color: #9ca3af;">
              <svg style="width: 12px; height: 12px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
              Last updated: ${lastUpdated}
            </div>
          </div>
        </div>
      `;

      let marker = agentMarkersRef.current.get(agent.agent_id);
      if (!marker) {
        // Create agent marker with brand blue and wrench icon
        const el = createTeardropMarkerElement(AGENT_MARKER_COLOR, undefined, 40, 50, 'wrench');

        marker = new mapboxgl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([agent.longitude, agent.latitude])
          .setPopup(new mapboxgl.Popup({
            offset: [0, -25],
            closeOnClick: false,
            maxWidth: "min(90vw, 280px)",
            anchor: "bottom"
          }).setHTML(popupHTML))
          .addTo(map);

        agentMarkersRef.current.set(agent.agent_id, marker);
      } else {
        marker.setLngLat([agent.longitude, agent.latitude]);
        // Update element with brand blue and wrench icon
        const el = marker.getElement();
        const newEl = createTeardropMarkerElement(AGENT_MARKER_COLOR, undefined, 40, 50, 'wrench');
        el.innerHTML = newEl.innerHTML;
        marker.getPopup()?.setHTML(popupHTML);
      }
    });

    // Filter leads based on active status filters
    const shouldShowLead = (lead: Lead): boolean => {
      return statusFilters.has(leadStatusCategory(lead.status));
    };

    // Remove stale lead markers (be resilient to transient empty fetches)
    const nextLeadIds = new Set(leads.map((l) => l.id));

    // Reset missing counters for leads that are present
    nextLeadIds.forEach((id) => missingLeadCountsRef.current.delete(id));

    leadMarkersRef.current.forEach((marker, leadId) => {
      if (!nextLeadIds.has(leadId)) {
        const nextMisses = (missingLeadCountsRef.current.get(leadId) ?? 0) + 1;
        missingLeadCountsRef.current.set(leadId, nextMisses);

        // Only remove after N consecutive misses to prevent "vanish" behavior
        if (nextMisses >= 3) {
          try {
            marker.remove();
          } catch {
            // ignore
          }
          leadMarkersRef.current.delete(leadId);
          missingLeadCountsRef.current.delete(leadId);
        }
      }
    });

    // Upsert lead markers (show/hide based on filter)
    leads.forEach((lead) => {
      // Never plot a marker without real coordinates (avoids 0,0 "ocean" pins).
      if (!hasValidCoords(lead.latitude, lead.longitude)) {
        const stale = leadMarkersRef.current.get(lead.id);
        if (stale) {
          try { stale.remove(); } catch { /* ignore */ }
          leadMarkersRef.current.delete(lead.id);
        }
        return;
      }
      const isVisible = shouldShowLead(lead);
      const popupHTML = buildLeadPopupHTML(lead);

      let marker = leadMarkersRef.current.get(lead.id);
      const leadColor = getLeadColor(lead.status);
      const content = lead.status === "completed" ? "$" : undefined;

      // If status changed on an existing marker, rebuild it to guarantee correct visuals
      if (marker && marker.getElement().dataset.status !== lead.status) {
        try { marker.remove(); } catch { /* ignore */ }
        leadMarkersRef.current.delete(lead.id);
        marker = undefined;
      }

      if (!marker) {
        const el = createTeardropMarkerElement(leadColor, content);
        el.dataset.status = lead.status;

        // Add time badge if needed (custom addition to the wrapper)
        const timeBadge = document.createElement("div");
        timeBadge.dataset.role = "time-badge";
        timeBadge.style.backgroundColor = "#1f2937";
        timeBadge.style.color = "white";
        timeBadge.style.fontSize = "9px";
        timeBadge.style.fontWeight = "600";
        timeBadge.style.padding = "1px 4px";
        timeBadge.style.borderRadius = "4px";
        timeBadge.style.whiteSpace = "nowrap";
        timeBadge.style.position = "absolute";
        timeBadge.style.top = "-20px"; // Position above marker
        timeBadge.style.left = "50%";
        timeBadge.style.transform = "translateX(-50%)";
        timeBadge.style.zIndex = "2";
        el.appendChild(timeBadge);

        // Add name badge (below marker) for claimed/accepted leads
        const nameBadge = document.createElement("div");
        nameBadge.dataset.role = "name-badge";
        nameBadge.style.backgroundColor = "#eab308";
        nameBadge.style.color = "#111827";
        nameBadge.style.fontSize = "10px";
        nameBadge.style.fontWeight = "700";
        nameBadge.style.padding = "2px 6px";
        nameBadge.style.borderRadius = "6px";
        nameBadge.style.whiteSpace = "nowrap";
        nameBadge.style.position = "absolute";
        nameBadge.style.top = "52px"; // Below marker (marker height ~50)
        nameBadge.style.left = "50%";
        nameBadge.style.transform = "translateX(-50%)";
        nameBadge.style.zIndex = "2";
        nameBadge.style.boxShadow = "0 1px 3px rgba(0,0,0,0.25)";
        nameBadge.style.display = "none";
        el.appendChild(nameBadge);


        // Add click handler for onLeadClick callback
        if (onLeadClick) {
          el.style.cursor = "pointer";
          el.addEventListener("click", (e) => {
            e.stopPropagation();
            onLeadClick(lead);
          });
        }

        const popup = new mapboxgl.Popup({
          offset: [0, -25],
          closeOnClick: false,
          maxWidth: "min(90vw, 340px)",
          anchor: "bottom"
        }).setHTML(popupHTML);

        marker = new mapboxgl.Marker({ element: el, anchor: "bottom" })
          .setLngLat([lead.longitude, lead.latitude])
          .setPopup(popup)
          .addTo(map);

        // Show popup on hover, hide on mouse leave (unless pinned by click)
        el.addEventListener("mouseenter", () => {
          if (!popup.isOpen()) {
            marker!.togglePopup();
          }
        });
        el.addEventListener("mouseleave", () => {
          // Small delay to allow moving mouse to the popup itself
          setTimeout(() => {
            const popupEl = popup.getElement();
            if (popupEl && popupEl.matches(":hover")) return;
            if (popup.isOpen()) {
              marker!.togglePopup();
            }
          }, 200);
        });

        leadMarkersRef.current.set(lead.id, marker);
      } else {
        marker.setLngLat([lead.longitude, lead.latitude]);
        marker.getPopup()?.setHTML(popupHTML);

        // Update visuals
        const el = marker.getElement();
        // Update SVG color
        const svgPath = el.querySelector('path');
        if (svgPath) svgPath.setAttribute('fill', leadColor);

        // Update content ($ sign)
        // If status changed to/from completed, we might need to recreate inner structure or toggle visibility,
        // but for simplicity, regenerating the innerHTML of just the SVG is easier, 
        // however we have the Badge appended. 
        // Let's just update the path fill which handles 90% of cases.
        // For the '$', we effectively need to manage that child div.
        let contentEl = el.lastElementChild as HTMLElement; // Assuming last child might be text or badge
        // Detailed check involves looking for z-index 1 div we created in helper
        // Ideally we'd rebuild the element content completely if status changes type drastically

        if (lead.status === "completed" && !el.innerText.includes("$")) {
          // Add $ if missing
          const c = document.createElement('div');
          c.style.position = 'absolute';
          c.style.top = '8px';
          c.style.color = 'white';
          c.style.fontWeight = 'bold';
          c.style.fontSize = '14px';
          c.style.zIndex = '1';
          c.innerHTML = "$";
          el.appendChild(c);
        } else if (lead.status !== "completed") {
          // Remove $ if present
          // This is a bit hacky, cleaner refactor would be to simple recreate the marker element entirely 
          // but that flashes on the map.
          // For now, let's trust the color update.
        }
      }

      // Update badge and visibility
      const el = marker.getElement() as HTMLDivElement;
      
      // Set visibility based on filter
      el.style.display = isVisible ? "block" : "none";
      
      const timeBadge = el.querySelector('[data-role="time-badge"]') as HTMLDivElement | null;
      if (timeBadge) {
        if (lead.created_at && lead.status !== "completed" && isVisible) {
          timeBadge.style.display = "block";
          timeBadge.textContent = formatTimeAgo(lead.created_at);
        } else {
          timeBadge.style.display = "none";
          timeBadge.textContent = "";
        }
      }

      const nameBadge = el.querySelector('[data-role="name-badge"]') as HTMLDivElement | null;
      if (nameBadge) {
        const isClaimed = lead.status === "accepted" || lead.status === "claimed";
        if (isClaimed && isVisible) {
          const assignedName = lead.assigned_agent_id
            ? agents.find((a) => a.agent_id === lead.assigned_agent_id)?.profiles?.full_name
            : null;
          nameBadge.textContent = assignedName || lead.customer_name || "Unassigned";
          nameBadge.style.display = "block";
        } else {
          nameBadge.style.display = "none";
          nameBadge.textContent = "";
        }
      }

      // Deposit dot accent — green = paid, amber = due/partial (allocation-only truth)
      let depDot = el.querySelector('[data-role="deposit-dot"]') as HTMLDivElement | null;
      if (!depDot) {
        depDot = document.createElement("div");
        depDot.dataset.role = "deposit-dot";
        depDot.style.position = "absolute";
        depDot.style.top = "-2px";
        depDot.style.right = "-6px";
        depDot.style.width = "12px";
        depDot.style.height = "12px";
        depDot.style.borderRadius = "9999px";
        depDot.style.border = "2px solid #ffffff";
        depDot.style.boxShadow = "0 1px 3px rgba(0,0,0,0.35)";
        depDot.style.zIndex = "3";
        depDot.style.display = "none";
        el.appendChild(depDot);
      }
      const depInvoice = depositByLead.get(lead.id);
      const depState = getDepositChipState(depInvoice, { accepted: false });
      if (depInvoice && depState && isVisible) {
        depDot.style.display = "block";
        depDot.style.backgroundColor = depState === "paid" ? "#10b981" : "#f59e0b";
        depDot.title = depositChipLabel(depInvoice) ?? "";
      } else {
        depDot.style.display = "none";
      }
    });

    // Adjust map bounds to show both agents AND leads (only on initial load)
    if (!initialBoundsFitRef.current && (agents.length > 0 || leads.length > 0)) {
      const bounds = new mapboxgl.LngLatBounds();

      agents.forEach((agent) => {
        bounds.extend([agent.longitude, agent.latitude]);
      });

      leads.forEach((lead) => {
        if (!hasValidCoords(lead.latitude, lead.longitude)) return;
        bounds.extend([lead.longitude, lead.latitude]);
      });

      map.fitBounds(bounds, { padding: 50, maxZoom: 14 });
      initialBoundsFitRef.current = true;
    }
  };

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await containerRef.current?.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
      setTimeout(() => mapInstanceRef.current?.resize(), 200);
    } catch (e) {
      console.error("Fullscreen error:", e);
    }
  };

  const openInNewWindow = () => {
    window.open("/admin/map", "_blank", "width=1400,height=900,noopener,noreferrer");
  };

  useEffect(() => {
    onAvailabilityChange?.(mapAvailabilityOf({
      failed: mapFailed,
      loaded: mapLoaded,
      slow: loadingTimeout,
      message: loadingStatus,
    }));
  }, [mapFailed, mapLoaded, loadingTimeout, loadingStatus, onAvailabilityChange]);

  return (
    <div ref={containerRef} className={geographyOnly ? undefined : "bg-background"} style={geographyOnly ? { ...mapFillStyle, background: "transparent" } : mapFillStyle} data-testid="map-view" data-geography-only={geographyOnly ? "true" : undefined}>
      {/* Inline position: mapbox-gl.css sets .mapboxgl-map{position:relative}, which collapsed the canvas to 0. */}
      <div ref={mapRef} style={mapFillStyle} data-testid="map-canvas" />
      {mapFailed && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-card p-6 text-center" data-testid="map-unavailable">
          <AlertCircle className="h-12 w-12 text-muted-foreground mb-3" />
          <h3 className="text-lg font-semibold text-foreground mb-1">Map Unavailable</h3>
          <p className="text-sm text-muted-foreground mb-4 max-w-xs">
            {loadingStatus || "Unable to load map tiles. Check your internet connection and try again."}
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={handleRetryMap}>Retry</Button>
          </div>
        </div>
      )}
      {!mapFailed && (
        <>


          {/* Map controls: traffic + route */}
          {mapLoaded && (
            <div className="absolute top-16 right-2 z-10 flex flex-col gap-2">
              {!hideChromeControls && (
                <>
                  <div className="bg-card/90 backdrop-blur-sm border rounded-lg px-2 py-1.5 flex items-center gap-1 shadow-md">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      onClick={toggleFullscreen}
                      title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                    >
                      {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      onClick={openInNewWindow}
                      title="Open map in new window"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="bg-card/90 backdrop-blur-sm border rounded-lg px-3 py-2 flex items-center gap-2 shadow-md">
                    <Layers className="h-4 w-4 text-muted-foreground" />
                    <span className="text-xs font-medium">Traffic</span>
                    <Switch checked={trafficEnabled} onCheckedChange={setTrafficEnabled} className="scale-75" />
                  </div>
                </>
              )}
              {agents.length > 0 && (
                <div className="hidden lg:block bg-card/90 backdrop-blur-sm border rounded-lg px-3 py-2 shadow-md">
                  <div className="flex items-center gap-2 mb-1">
                    <Navigation className="h-4 w-4 text-muted-foreground" />
                    <span className="text-xs font-medium">Route</span>
                  </div>
                  <select
                    className="w-full text-xs bg-transparent border rounded px-2 py-1 text-foreground"
                    value={selectedAgentId || ""}
                    onChange={(e) => setSelectedAgentId(e.target.value || null)}
                  >
                    <option value="">None</option>
                    {agents.map((a) => (
                      <option key={a.agent_id} value={a.agent_id}>{a.profiles?.full_name || "Agent"}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}



          {/* Status filters — discreet top-of-map chips, desktop only (parents render header chips on smaller screens) */}
          {mapLoaded && !hideStatusFilters && (
            <div className="hidden lg:block absolute top-3 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100%-1rem)] pointer-events-auto rounded-full border border-border/50 bg-background/90 backdrop-blur-md px-1.5 py-1 shadow-sm">
              <StatusFilterButtons
                variant="quiet"
                className="flex-nowrap max-w-[min(92vw,32rem)]"
                activeFilters={statusFilters}
                counts={{
                  pending: leads.filter((l) => leadStatusCategory(l.status) === "pending").length,
                  accepted: leads.filter((l) => leadStatusCategory(l.status) === "accepted").length,
                  in_progress: leads.filter((l) => leadStatusCategory(l.status) === "in_progress").length,
                  completed: leads.filter((l) => leadStatusCategory(l.status) === "completed").length,
                  cancelled: leads.filter((l) => leadStatusCategory(l.status) === "cancelled").length,
                }}
                onToggle={(status) => {
                  setStatusFilters((prev) => {
                    const next = new Set(prev);
                    if (next.has(status)) next.delete(status);
                    else next.add(status);
                    onStatusFiltersChange?.(next);
                    return next;
                  });
                }}
              />
            </div>
          )}

          {/* Route loading overlay */}
          {routeLoading && (
            <div className="absolute inset-0 bg-background/40 flex items-center justify-center z-20">
              <div className="bg-card border rounded-lg p-4 shadow-lg flex items-center gap-3">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span className="text-sm font-medium">Calculating route…</span>
              </div>
            </div>
          )}

          {!mapLoaded && !geographyOnly && (
            <div className="absolute inset-0 z-10 flex items-center justify-center" data-testid="map-loading" style={{ background: "hsl(var(--background) / 0.92)" }}>
              <div className="text-center space-y-3 p-6 bg-card rounded-lg border shadow-lg max-w-xs">
                {loadingTimeout ? <AlertCircle className="h-8 w-8 text-destructive mx-auto" /> : <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />}
                <div>
                  <p className="text-sm font-medium">{loadingStatus}</p>
                  {loadingTimeout && <p className="text-xs text-muted-foreground mt-1">Check your internet connection.</p>}
                </div>
                {loadingTimeout && (
                  <div className="flex gap-2 justify-center pt-2">
                    <Button size="sm" onClick={handleRetryMap}>Retry</Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
});

export default MapView;
