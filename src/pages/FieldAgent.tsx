import JobLocationShare from "@/components/jobs/JobLocationShare";
import { useContext, useEffect, useState, useRef, useCallback, useMemo } from "react";
import { V8BarContext } from "@/components/v8/v8BarContext";
import { useNavigate, useLocation } from "react-router-dom";
import { useRole } from "@/hooks/useRole";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, LogOut, MapPin, Navigation, ChevronUp, ChevronDown, List, Clock, Loader2, Map, Timer, AlertCircle, RefreshCw, Home, CheckCircle2, FileText, CloudOff, Calculator, Menu, NavigationOff } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import mapboxgl from 'mapbox-gl';
import { SOUTH_AFRICA_MAP_LIMITS, clampCenterToSouthAfrica } from '@/lib/southAfricaMapBounds';
import 'mapbox-gl/dist/mapbox-gl.css';
import { getMapboxToken, getMapboxTokenSync } from "@/lib/mapboxToken";
import CompanyLogo from "@/components/shared/CompanyLogo";
import { HomeLogoLink } from "@/components/shared/HomeLogoLink";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import LeadDetailSheet from "@/components/LeadDetailSheet";
import LeadCardProgress from "@/components/LeadCardProgress";
import AvailabilityIndicator from "@/components/AvailabilityIndicator";
import { formatElapsedTime } from "@/hooks/useJobTimer";
import { AvailabilitySwitch } from "@/components/availability/AvailabilitySwitch";
import { LocationShareButton } from "@/components/availability/LocationShareCard";
import { shareLocationIfAllowed } from "@/lib/locationPing";
import { useAvailability, type AvailabilityStatus } from "@/hooks/useAvailability";
import { calculateDistanceKm, formatDistance } from "@/lib/geolocation";
import { useOfflineContext } from "@/contexts/OfflineContext";
import { useOfflineLeads } from "@/hooks/useOfflineLeads";
import { OfflineIndicator } from "@/components/OfflineIndicator";
import { notifyJobAssigned, notifyTechEnRoute, notifyTechArrived, notifyJobCompleted, sendNotificationOfflineAware } from "@/lib/notificationService";
import PullToRefresh from "@/components/PullToRefresh";
import Layout from "@/components/Layout";
import SyncConflictDialog from "@/components/SyncConflictDialog";

import IdentityBadge from "@/components/IdentityBadge";
import { createTeardropMarkerElement } from "@/utils/MarkerUtils";
import StatusFilterButtons, { LeadStatusFilter } from "@/components/StatusFilterButtons";
import NotificationBell from "@/components/notifications/NotificationBell";
import LeadListFilterPills, { LeadListStatus } from "@/components/LeadListFilterPills";
import FieldAgentLeadCard from "@/components/FieldAgentLeadCard";
import DepositPaymentChip, { type DepositInvoiceLike } from "@/components/shared/DepositPaymentChip";
import CompletedJobsFilterDrawer from "@/components/CompletedJobsFilterDrawer";
import { TechOfficeChip, useMyInvoiceRequests } from "@/components/jobs/TechOfficeStatus";
import { useCompletedJobsFilter } from "@/hooks/useCompletedJobsFilter";
import { Filter, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import FieldAgentBottomNav from "@/components/FieldAgentBottomNav";
import { MyEarningsPeek } from "@/components/field/MyEarnings";
import { useIsSalaried } from "@/hooks/usePayType";
import { PeekCard, frontCardClass, usePeekStack } from "@/components/shared/CardStack";
import { LeadListSegmented } from "@/components/LeadListFilterPills";
import RoleAccentStrip from "@/components/RoleAccentStrip";
import AcceptLeadDialog from "@/components/leads/AcceptLeadDialog";
import { useQueryClient } from "@tanstack/react-query";
import { useTechOffers } from "@/hooks/useTechOffers";
import { applyTechOffers, type TechOffer } from "@/lib/leadOffers";
import InstallOfferCards from "@/components/field/InstallOfferCards";
import { escapeHtml } from "@/lib/safeText";

interface Lead {
  id: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  service_type: string;
  status: string;
  latitude: number;
  longitude: number;
  notes?: string | null;
  created_at?: string | null;
  assigned_agent_id?: string | null;
  scheduled_date?: string | null;
  started_at?: string | null;
  priority?: string;
  customer_id?: string | null;
  equipment_id?: string | null;
  // New duration tracking fields
  estimated_duration_minutes?: number | null;
  estimated_end_time?: string | null;
  actual_start_time?: string | null;
  completed_at?: string | null;
}

// Priority order for sorting
const priorityOrder: Record<string, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
};

// Format relative time for popup display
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

// Status colors for popup badges (matching Admin Dashboard)
const statusColors: Record<string, string> = {
  pending: "#ef4444",
  open: "#ef4444",
  released: "#f97316",
  claimed: "#eab308",
  accepted: "#eab308",
  in_progress: "#22c55e",
  completed: "#000000",
};

// Priority colors
const getPriorityColor = (priority: string | undefined): string | null => {
  if (priority === "urgent") return "#ef4444";
  if (priority === "high") return "#f97316";
  return null;
};

const FieldAgent = () => {
  const v8Bar = useContext(V8BarContext);
  const MAP_CHROME_BOTTOM_OFFSET_PX = 64;
  const [loading, setLoading] = useState(true);
  const [locationEnabled, setLocationEnabled] = useState(false);
  const [currentLocation, setCurrentLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [, setMapboxToken] = useState<string>("");
  const [showTokenInput, setShowTokenInput] = useState(true);
  // Clear map states instead of a blank middle (Johan 18:58)
  const [locationError, setLocationError] = useState<null | "denied" | "unavailable">(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<"available" | "active" | "completed">("available");
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);
  const [acceptDialogLead, setAcceptDialogLead] = useState<(Lead & { techOffer?: TechOffer }) | null>(null);
  const queryClient = useQueryClient();
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const { session, loading: authLoading } = useAuth();
  const currentUserId = session?.user.id;
  // Tech offers: server keeps only service leads that fit my day (hours, bookings, blocked time, travel, 15 km).
  const techOffers = useTechOffers(!!currentUserId);
  const [userName, setUserName] = useState<string>("");
  const [showMapOnMobile, setShowMapOnMobile] = useState(false);
  // Starts OFF until the saved choice loads: signing in never makes a tech available.
  const [isAvailableForLeads, setIsAvailableForLeads] = useState(false);
  const [locationUpdating, setLocationUpdating] = useState(false);
  const [homeBaseLat, setHomeBaseLat] = useState<number | null>(null);
  const [homeBaseLng, setHomeBaseLng] = useState<number | null>(null);
  const [, setTimerTick] = useState(0); // Force re-renders for timer updates
  const [statusFilters, setStatusFilters] = useState<Set<LeadStatusFilter>>(
    new Set(["pending", "accepted", "in_progress"])
  );
  // Map-list sync state
  const [highlightedLeadId, setHighlightedLeadId] = useState<string | null>(null);
  const [visibleLeadIds, setVisibleLeadIds] = useState<Set<string>>(new Set());
  const [availableListFilter, setAvailableListFilter] = useState<LeadListStatus>("all");
  const [activeListFilter, setActiveListFilter] = useState<LeadListStatus>("all");
  const highlightTimeoutRef = useRef<number | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<mapboxgl.Marker[]>([]);
  const watchIdRef = useRef<number | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const navigate = useNavigate();
  const { isAdmin: roleIsAdmin, isDispatcher: roleIsDispatcher } = useRole();
  const canOpenQuoteBuilder = roleIsAdmin || roleIsDispatcher;
  // Techs never create or see invoices (Johan 23:11); office users on /field keep the invoice button.
  const canInvoice = roleIsAdmin || roleIsDispatcher;
  const salaried = useIsSalaried();
  const [autoStartCompletion, setAutoStartCompletion] = useState(false);
  const location = useLocation();
  const { toast } = useToast();
  const isMobile = useIsMobile();
  // Bottom-nav "Map" tab drives /field?view=map; keep the map sheet in sync.
  // Desktop keeps the classic map + side panels unless ?view=list is asked for.
  useEffect(() => {
    const view = new URLSearchParams(location.search).get("view");
    setShowMapOnMobile(view === "map" || (!isMobile && view !== "list"));
  }, [location.search, isMobile]);

  // Offline support
  const { isOnline, syncStatus, queueOperation, retrySyncFailedOperations, clearFailedOperations, deleteOperation, getPendingOperationsList, activeConflict, resolveConflict } = useOfflineContext();
  const offlineLeads = useOfflineLeads(currentUserId, isOnline, queueOperation);

  // Availability tracking
  const availability = useAvailability(currentUserId);
  // Leads follow the single availability status (profiles.availability_status).
  useEffect(() => { setIsAvailableForLeads(availability.status === "available"); }, [availability.status]);

  // Completed jobs filter
  const completedJobsFilter = useCompletedJobsFilter();
  const fieldPeek = usePeekStack<"completed">();
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [releaseDialogOpen, setReleaseDialogOpen] = useState(false);
  const [releaseLeadId, setReleaseLeadId] = useState<string | null>(null);
  const [releaseReason, setReleaseReason] = useState('');
  const [showOnboarding, setShowOnboarding] = useState(false);

  // Use offline leads data
  const leads = offlineLeads.leads as Lead[];

  useEffect(() => {
    if (!authLoading) checkAuth();
    startLocationTracking();

    // Load Mapbox public token from shared source (env / edge function / cache)
    (async () => {
      const cached = getMapboxTokenSync();
      if (cached && cached.startsWith("pk.")) {
        setMapboxToken(cached);
        setShowTokenInput(false);
        return;
      }
      const fetched = await getMapboxToken();
      if (fetched && fetched.startsWith("pk.")) {
        setMapboxToken(fetched);
        setShowTokenInput(false);
      } else {
        setShowTokenInput(false);
        setMapLoaded(false);
      }
    })();

    // Start timer interval for live job time updates
    timerIntervalRef.current = window.setInterval(() => {
      setTimerTick(t => t + 1);
    }, 60000); // Update every minute

    return () => {
      stopLocationTracking();
      // Clear timer interval
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
      }
      // Only remove if the map was fully initialized with a container
      if (mapInstanceRef.current && mapInstanceRef.current.getContainer()) {
        try {
          mapInstanceRef.current.remove();
        } catch (e) {
          console.warn("[Mapbox] Cleanup error ignored:", e);
        }
      }
      mapInstanceRef.current = null;
    };
  }, [authLoading, session]);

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

  // Initialize map when location is enabled - with delay to ensure DOM is ready
  useEffect(() => {
    if (!mapLoaded && locationEnabled && !showTokenInput && showMapOnMobile) {
      // Small delay to ensure DOM container is mounted after showTokenInput changes
      const timerId = setTimeout(() => {
        if (mapRef.current) {
          initializeMap();
        }
      }, 100);
      return () => clearTimeout(timerId);
    }
  }, [locationEnabled, mapLoaded, showTokenInput, showMapOnMobile]);

  // Never spin forever: if the map hasn't loaded after 20s, say so.
  useEffect(() => {
    if (!locationEnabled || mapLoaded || mapError || showTokenInput || !showMapOnMobile) return;
    const t = window.setTimeout(() => setMapError("The map took too long to load (check your connection)."), 20000);
    return () => window.clearTimeout(t);
  }, [locationEnabled, mapLoaded, mapError, showTokenInput, showMapOnMobile]);

  // Keep the map canvas sized correctly when returning to the Map tab
  useEffect(() => {
    if (showMapOnMobile && mapLoaded && mapInstanceRef.current) {
      const timerId = setTimeout(() => {
        try { mapInstanceRef.current?.resize(); } catch { /* ignore */ }
      }, 120);
      return () => clearTimeout(timerId);
    }
  }, [showMapOnMobile, mapLoaded]);

  useEffect(() => {
    if (mapLoaded && currentLocation) {
      updateMapView();
    }
  }, [leads, currentLocation, mapLoaded, statusFilters]);

  const checkAuth = async () => {
    try {
      if (authLoading) return;

      if (!session) {
        navigate("/auth");
        return;
      }

      // Check user role - only field_agent can access this page
      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", session.user.id);

      const userRoles = roles?.map(r => r.role) || [];
      const isFieldAgent = userRoles.includes("field_agent");
      const isAdmin = userRoles.includes("admin");

      // If user is admin only (not field agent), redirect to admin
      if (isAdmin && !isFieldAgent) {
        navigate("/admin");
        return;
      }

      // Fetch user profile for name and home base
      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name, home_base_lat, home_base_lng, onboarding_completed, company_id")
        .eq("id", session.user.id)
        .maybeSingle();

      if (profile?.full_name) {
        setUserName(profile.full_name);
      }
      if (profile?.home_base_lat && profile?.home_base_lng) {
        setHomeBaseLat(profile.home_base_lat);
        setHomeBaseLng(profile.home_base_lng);
      }
      if (!profile?.onboarding_completed && !profile?.company_id) {
        navigate("/onboarding");
        return;
      }

      fetchLeads();
      subscribeToLeads();
    } catch (error: any) {
      console.error("Auth check error:", error);
      navigate("/auth");
    } finally {
      setLoading(false);
    }
  };

  // fetchLeads now delegated to offlineLeads hook - kept for subscription callback
  const fetchLeads = useCallback(() => {
    if (isOnline) {
      offlineLeads.refetch();
    }
  }, [isOnline, offlineLeads]);

  const subscribeToLeads = () => {
    const channel = supabase
      .channel("leads-changes")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "leads",
        },
        () => {
          if (isOnline) {
            fetchLeads();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  };

  const LAST_POS_KEY = "fieldlynk:lastPosition";

  const startLocationTracking = () => {
    if (!("geolocation" in navigator)) {
      setLocationError("unavailable");
      return;
    }

    // Show the last known position straight away so the map isn't stuck waiting.
    try {
      const cached = JSON.parse(localStorage.getItem(LAST_POS_KEY) || "null");
      if (cached && typeof cached.lat === "number" && typeof cached.lng === "number") {
        setCurrentLocation({ lat: cached.lat, lng: cached.lng });
        setLocationEnabled(true);
      }
    } catch { /* ignore bad cache */ }

    const handlePosition = async (position: GeolocationPosition) => {
      const { latitude, longitude } = position.coords;
      setCurrentLocation({ lat: latitude, lng: longitude });
      setLocationError(null);
      setLocationEnabled(true);
      try { localStorage.setItem(LAST_POS_KEY, JSON.stringify({ lat: latitude, lng: longitude, t: Date.now() })); } catch { /* ignore */ }

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      await shareLocationIfAllowed(latitude, longitude);
    };

    let fallbackTried = false;
    watchIdRef.current = navigator.geolocation.watchPosition(
      handlePosition,
      (error) => {
        console.error("Location error:", error);
        if (error?.code === 1) {
          setLocationError("denied");
          toast({
            title: "Location is off for Field Lynk",
            description: "iPhone: Settings → Privacy & Security → Location Services → Safari Websites → While Using. Then tap Try again.",
            variant: "destructive",
          });
          return;
        }
        // Timeout / no GPS fix: try a quick low-accuracy fix once (Wi-Fi / cell).
        if (!fallbackTried) {
          fallbackTried = true;
          navigator.geolocation.getCurrentPosition(
            handlePosition,
            () => setLocationError((prev) => prev ?? "unavailable"),
            { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }
          );
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 30000,
        maximumAge: 15000,
      }
    );
  };

  const stopLocationTracking = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  };

  // Accept/Claim a lead → open the schedule-and-assign dialog.
  // The dialog handles the DB write, assignment, and job creation.
  const handleAcceptLead = async (leadId: string) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return;
    const techOffer = techOffers.data?.applies ? techOffers.data.offers.find((o) => o.lead_id === leadId) : undefined;
    setAcceptDialogLead({ ...lead, techOffer });
  };

  const handleAcceptDialogDone = (leadId: string, customerId?: string | null) => {
    if (isOnline && customerId) {
      notifyJobAssigned(
        customerId,
        leadId,
        userName || "Your technician",
        "within 2 hours",
      ).catch((err) => console.error("[Notification] Job assigned error:", err));
    }
    setDetailSheetOpen(false);
    setMobileTab("active");
  };

  // Start job - Now uses offline-first approach with duration tracking
  const handleStartJob = async (leadId: string, durationMinutes: number) => {
    setLoadingAction('start');

    try {
      const lead = leads.find(l => l.id === leadId);
      const now = new Date();
      const estimatedEnd = new Date(now.getTime() + durationMinutes * 60 * 1000);

      // Update lead with duration info
      if (isOnline) {
        await supabase
          .from("leads")
          .update({
            status: "in_progress",
            started_at: now.toISOString(),
            actual_start_time: now.toISOString(),
            estimated_duration_minutes: durationMinutes,
            estimated_end_time: estimatedEnd.toISOString(),
          })
          .eq("id", leadId);

        // Set availability to busy
        await availability.startJob(durationMinutes);
      } else {
        // Offline fallback
        await offlineLeads.startJob(leadId);
      }

      // Send WhatsApp notification (only if online and customer_id exists)
      if (isOnline && lead?.customer_id) {
        // Calculate ETA based on distance
        let etaMinutes = 30; // default estimate
        if (currentLocation && lead.latitude && lead.longitude) {
          const distanceKm = calculateDistanceKm(
            currentLocation.lat,
            currentLocation.lng,
            Number(lead.latitude),
            Number(lead.longitude)
          );
          // Rough estimate: 2 minutes per km in urban traffic
          etaMinutes = Math.max(10, Math.round(distanceKm * 2));
        }

        notifyTechEnRoute(
          lead.customer_id,
          leadId,
          userName || "Your technician",
          etaMinutes
        ).catch(err => console.error('[Notification] Tech en route error:', err));
      }

      // Refetch leads to get updated data
      offlineLeads.refetch();
      setDetailSheetOpen(false);

      const formatDuration = (mins: number) => {
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        if (h > 0 && m > 0) return `${h}h ${m}m`;
        if (h > 0) return `${h}h`;
        return `${m}m`;
      };

      toast({
        title: "Job Started! 🚀",
        description: `Estimated duration: ${formatDuration(durationMinutes)}`,
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to start job",
        variant: "destructive",
      });
    } finally {
      setLoadingAction(null);
    }
  };

  // Complete job - Now uses offline-first approach with availability update
  const handleCompleteJob = async (leadId: string) => {
    setLoadingAction('complete');

    try {
      const lead = leads.find(l => l.id === leadId);
      await offlineLeads.completeJob(leadId);

      // Update availability to available
      await availability.completeJob();

      // Send job_completed notification (offline-aware)
      if (lead?.customer_id) {
        console.log('[Notification] Triggering job_completed for lead:', leadId);
        sendNotificationOfflineAware(
          isOnline,
          queueOperation,
          "job_completed",
          lead.customer_id,
          {},
          { leadId }
        );
      }

      setDetailSheetOpen(false);

      toast({
        title: "Job Complete! ✅",
        description: isOnline ? "Great work! You're now available for new leads." : "Saved offline - will sync when connected",
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to complete job",
        variant: "destructive",
      });
    } finally {
      setLoadingAction(null);
    }
  };

  // Release lead back to available pool - Now uses offline-first approach
  const handleReleaseLead = (leadId: string) => {
    setReleaseLeadId(leadId);
    setReleaseReason('');
    setReleaseDialogOpen(true);
  };

  const confirmReleaseLead = async () => {
    if (!releaseLeadId) return;
    setLoadingAction('release');
    try {
      await offlineLeads.releaseLead(releaseLeadId, releaseReason || 'No reason provided');
      setDetailSheetOpen(false);
      setMobileTab('available');
      setReleaseDialogOpen(false);
      toast({
        title: "Lead Released",
        description: isOnline ? "Lead is now available for other agents" : "Saved offline - will sync when connected",
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to release lead",
        variant: "destructive",
      });
    } finally {
      setLoadingAction(null);
    }
  };

  const handleSignOut = async () => {
    stopLocationTracking();
    const { stopBackgroundLocation } = await import("@/lib/nativeBackgroundLocation");
    await stopBackgroundLocation();
    await supabase.auth.signOut();
    navigate("/auth");
  };

  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    return calculateDistanceKm(lat1, lon1, lat2, lon2);
  };

  // Manual location refresh
  const refreshLocation = useCallback(async () => {
    if (!("geolocation" in navigator)) return;

    setLocationUpdating(true);
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 20000,
          maximumAge: 15000,
        });
      });

      const { latitude, longitude } = position.coords;
      setCurrentLocation({ lat: latitude, lng: longitude });

      const { data: { user } } = await supabase.auth.getUser();
      if (user) await shareLocationIfAllowed(latitude, longitude);

      toast({
        title: "Location Updated 📍",
        description: "Your position has been refreshed",
      });
    } catch (error) {
      toast({
        title: "Location Error",
        description: "Could not update your location",
        variant: "destructive",
      });
    } finally {
      setLocationUpdating(false);
    }
  }, [toast]);

  const handleTokenSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const token = formData.get('token') as string;

    if (token && token.startsWith('pk.')) {
      localStorage.setItem('mapbox_token', token);
      setMapboxToken(token);
      setShowTokenInput(false);
      setMapLoaded(false);

      // Initialize map if location is already enabled
      if (locationEnabled && mapRef.current) {
        initializeMap();
      }
    } else {
      toast({
        title: "Invalid Token",
        description: "Mapbox tokens start with 'pk.'",
        variant: "destructive",
      });
    }
  };

  const initializeMap = () => {
    if (!mapRef.current) {
      console.error("[Mapbox] Map container not mounted yet");
      return;
    }

    const token = (getMapboxTokenSync() || "").trim();
    if (!token || !token.startsWith("pk.")) {
      console.error("[Mapbox] Missing/invalid public token");
      setMapError("The map key could not be loaded.");
      return;
    }

    try {
      // Always set the token before creating the map
      mapboxgl.accessToken = token;

      // Re-init cleanly - check container exists before removing
      if (mapInstanceRef.current && mapInstanceRef.current.getContainer()) {
        try {
          mapInstanceRef.current.remove();
        } catch (e) {
          console.warn("[Mapbox] Cleanup during reinit ignored:", e);
        }
      }
      mapInstanceRef.current = null;
      markersRef.current.forEach((m) => {
        try { m.remove(); } catch (e) { /* ignore */ }
      });
      markersRef.current = [];
      setMapLoaded(false);

      mapInstanceRef.current = new mapboxgl.Map({
        container: mapRef.current,
        style: "mapbox://styles/mapbox/streets-v12",
        center: clampCenterToSouthAfrica(
          currentLocation ? [currentLocation.lng, currentLocation.lat] : [22.2922, -34.0522],
          [22.2922, -34.0522],
        ),
        zoom: 13,
        ...SOUTH_AFRICA_MAP_LIMITS,
      });

      mapInstanceRef.current.addControl(new mapboxgl.NavigationControl(), "bottom-left");

      // Apply offsets immediately (controls are typically mounted right after addControl)
      applyMapChromeBottomOffset();

      setMapError(null);
      mapInstanceRef.current.on("load", () => {
        setMapLoaded(true);
        setMapError(null);
        // Mapbox CSS can land after layout; make sure the canvas fills the box.
        try { mapInstanceRef.current?.resize(); } catch { /* ignore */ }

        // Re-apply offsets after map style finishes loading
        applyMapChromeBottomOffset();
      });

      mapInstanceRef.current.on("error", (e) => {
        console.error("[Mapbox] error event:", e?.error ?? e);
        const status = (e as any)?.error?.status;
        if (status === 401 || status === 403) {
          toast({
            title: "Invalid Map Token",
            description: "Please verify your Mapbox public token and try again.",
            variant: "destructive",
          });
          setShowTokenInput(true);
          setMapLoaded(false);
          setMapError("The map key was rejected.");
        }
      });
    } catch (error) {
      console.error("[Mapbox] initializeMap threw:", error);
      setMapError("This browser could not start the map.");
      toast({
        title: "Map Error",
        description: "Failed to initialize map. Please check your token.",
        variant: "destructive",
      });
      setShowTokenInput(true);
    }
  };

  const updateMapView = () => {
    if (!mapInstanceRef.current || !mapInstanceRef.current.getContainer() || !currentLocation) return;

    // Clear existing markers safely
    markersRef.current.forEach(marker => {
      try { marker.remove(); } catch (e) { /* ignore */ }
    });
    markersRef.current = [];

    // Add current location marker
    const userEl = createTeardropMarkerElement('#29A9E1', undefined, 30, 38);

    const userMarker = new mapboxgl.Marker({ element: userEl, anchor: 'bottom' })
      .setLngLat([currentLocation.lng, currentLocation.lat])
      .setPopup(new mapboxgl.Popup({
        offset: [0, -25],
        maxWidth: "min(90vw, 280px)",
        anchor: "bottom"
      }).setHTML('<strong>Your Location</strong>'))
      .addTo(mapInstanceRef.current);

    markersRef.current.push(userMarker);

    // Add lead markers with status-based colors
    const getLeadColor = (status: string) => {
      switch (status) {
        case "pending":
        case "open":
        case "released": return "#ef4444"; // Red
        case "claimed":
        case "accepted": return "#eab308"; // Yellow
        case "in_progress": return "#22c55e"; // Green
        case "completed": return "#000000"; // Black
        default: return "#6b7280";
      }
    };

    // Filter leads based on active status filters
    const filteredLeads = leads.filter((lead) => {
      // Map various statuses to filter categories
      if (["pending", "open", "released"].includes(lead.status)) {
        return statusFilters.has("pending");
      }
      if (["claimed", "accepted"].includes(lead.status)) {
        return statusFilters.has("accepted");
      }
      if (lead.status === "in_progress") {
        return statusFilters.has("in_progress");
      }
      if (lead.status === "completed") {
        return statusFilters.has("completed");
      }
      return false;
    });

    filteredLeads.forEach((lead) => {
      const statusColor = getLeadColor(lead.status);
      const content = lead.status === "completed" ? "$" : undefined;

      const leadEl = createTeardropMarkerElement(statusColor, content);

      const distance = calculateDistance(
        currentLocation.lat,
        currentLocation.lng,
        lead.latitude,
        lead.longitude
      ).toFixed(1);

      // Build detailed popup HTML
      const popupStatusColor = statusColors[lead.status] || "#6b7280";
      const statusLabel = (lead.status || "").replace("_", " ");

      const popupHTML = `
        <div style="min-width: 200px; font-family: system-ui, -apple-system, sans-serif;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
            <div>
              <div style="font-weight: 600; font-size: 14px; color: #1f2937;">${escapeHtml(lead.customer_name)}</div>
              <div style="font-size: 11px; color: #6b7280;">${escapeHtml(lead.service_type)}</div>
            </div>
            <span style="background: ${popupStatusColor}; color: white; font-size: 10px; font-weight: 500; padding: 2px 8px; border-radius: 9999px; text-transform: capitalize;">${escapeHtml(statusLabel)}</span>
          </div>
          <div style="display: flex; align-items: center; gap: 4px; font-size: 11px; color: #6b7280;">
            <span>${distance}km away</span>
            ${lead.created_at ? `• ${formatTimeAgo(lead.created_at)}` : ''}
          </div>
          <div style="margin-top: 8px; font-size: 11px; color: #9ca3af;">Tap card for details</div>
        </div>
      `;

      const popup = new mapboxgl.Popup({
        offset: [0, -25],
        closeOnClick: true,
        maxWidth: "min(90vw, 280px)",
        anchor: "bottom"
      }).setHTML(popupHTML);

      // Click on marker opens detail sheet AND highlights card in list
      leadEl.addEventListener('click', () => {
        setSelectedLead(lead);
        setDetailSheetOpen(true);
        // Highlight the corresponding card in the list
        highlightLeadCard(lead.id);
      });

      const leadMarker = new mapboxgl.Marker({ element: leadEl, anchor: 'bottom' })
        .setLngLat([lead.longitude, lead.latitude])
        .setPopup(popup)
        .addTo(mapInstanceRef.current!);

      markersRef.current.push(leadMarker);
    });

    // Center map on user location
    mapInstanceRef.current.setCenter([currentLocation.lng, currentLocation.lat]);
  };

  const panToLocation = useCallback((lat: number, lng: number) => {
    console.log('[FieldAgent] panToLocation called:', { lat, lng, mapLoaded, hasMap: !!mapInstanceRef.current });
    
    if (!mapInstanceRef.current) {
      console.warn('[FieldAgent] panToLocation: Map instance not available');
      return;
    }
    
    if (!mapLoaded) {
      console.warn('[FieldAgent] panToLocation: Map not yet loaded');
      return;
    }
    
    try {
      mapInstanceRef.current.flyTo({
        center: [lng, lat],
        zoom: 15,
        duration: 1000,
        essential: true, // This animation is considered essential for accessibility
      });
      console.log('[FieldAgent] panToLocation: flyTo initiated successfully');
    } catch (error) {
      console.error('[FieldAgent] panToLocation: flyTo failed', error);
    }
  }, [mapLoaded]);

  // Highlight a lead card in the list (with auto-scroll)
  const highlightLeadCard = useCallback((leadId: string) => {
    // Clear any existing timeout
    if (highlightTimeoutRef.current) {
      clearTimeout(highlightTimeoutRef.current);
    }
    
    setHighlightedLeadId(leadId);
    
    // Auto-clear highlight after 3 seconds
    highlightTimeoutRef.current = window.setTimeout(() => {
      setHighlightedLeadId(null);
    }, 3000);
  }, []);

  // Update visible leads based on map bounds
  const updateVisibleLeads = useCallback(() => {
    if (!mapInstanceRef.current || !mapLoaded) return;
    
    const bounds = mapInstanceRef.current.getBounds();
    const visible = new Set<string>();
    
    leads.forEach((lead) => {
      if (bounds.contains([lead.longitude, lead.latitude])) {
        visible.add(lead.id);
      }
    });
    
    setVisibleLeadIds(visible);
  }, [leads, mapLoaded]);

  // Listen to map move events to update visible leads
  useEffect(() => {
    if (!mapInstanceRef.current || !mapLoaded) return;
    
    const handleMoveEnd = () => updateVisibleLeads();
    mapInstanceRef.current.on('moveend', handleMoveEnd);
    
    // Initial calculation
    updateVisibleLeads();
    
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.off('moveend', handleMoveEnd);
      }
    };
  }, [mapLoaded, updateVisibleLeads]);

  // Cleanup highlight timeout on unmount
  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current) {
        clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);

  const handleCardComplete = (leadId: string) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return;
    setAutoStartCompletion(true);
    openLeadDetail(lead);
  };

  const openLeadDetail = useCallback((lead: Lead) => {
    console.log('[FieldAgent] openLeadDetail called:', { leadId: lead.id, lat: lead.latitude, lng: lead.longitude });
    
    setSelectedLead(lead);
    setDetailSheetOpen(true);
    
    // Pan map to lead location
    panToLocation(lead.latitude, lead.longitude);
    
    // Highlight the card in the list
    highlightLeadCard(lead.id);
    
    // On mobile, close bottom sheet and show map
    if (isMobile) {
      setMobileSheetOpen(false);
      setShowMapOnMobile(true);
    }
  }, [panToLocation, highlightLeadCard, isMobile]);

  const getStatusBadge = (status: string) => {
    const statusConfig: Record<string, { bg: string; text: string; label: string }> = {
      pending: { bg: "bg-red-500", text: "text-white", label: "Available" },
      open: { bg: "bg-red-500", text: "text-white", label: "Open" },
      released: { bg: "bg-orange-500", text: "text-white", label: "Released" },
      claimed: { bg: "bg-yellow-500", text: "text-black", label: "Claimed" },
      accepted: { bg: "bg-yellow-500", text: "text-black", label: "Accepted" },
      in_progress: { bg: "bg-green-500", text: "text-white", label: "In Progress" },
      completed: { bg: "bg-black", text: "text-white", label: "Completed" },
    };

    const config = statusConfig[status] || { bg: "bg-gray-500", text: "text-white", label: status };

    return (
      <Badge className={`${config.bg} ${config.text} text-xs`}>
        {config.label}
      </Badge>
    );
  };

  // Toggle availability
  // NOTE: Must be declared before any conditional returns to follow the Rules of Hooks.
  const changeAvailability = useCallback(async (next: AvailabilityStatus) => {
    await availability.setManualStatus(next);
    toast({
      title: next === "available" ? "You're Available! ✅" : next === "busy" ? "You're Busy" : "You're Off",
      description: next === "available" ? "You'll see new available leads" : "You won't get new leads, but can work on active jobs",
    });
  }, [availability, toast]);

  // Filter and sort leads - MUST be before early returns to follow React hook rules
  const availableLeads = useMemo(() => applyTechOffers(leads
    .filter(l =>
      ["pending", "open", "released"].includes(l.status) && !l.assigned_agent_id
    )
    .sort((a, b) => {
      // Sort by priority first
      const priorityA = priorityOrder[a.priority || "normal"] ?? 2;
      const priorityB = priorityOrder[b.priority || "normal"] ?? 2;
      if (priorityA !== priorityB) return priorityA - priorityB;
      // Then by created_at
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    }), techOffers.data), [leads, techOffers.data]);

  // Includes leads the office booked for me on the calendar (drag/assign leaves them "pending")
  const activeLeads = useMemo(() => leads.filter(l =>
    ["claimed", "accepted", "in_progress", "pending"].includes(l.status) && l.assigned_agent_id === currentUserId
  ), [leads, currentUserId]);

  // /field?lead=<id> (from the Schedule page) opens that lead's sheet
  const openedLinkRef = useRef<string | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("lead");
    if (!id || openedLinkRef.current === id) return;
    const l = leads.find((x) => x.id === id);
    if (l) { openedLinkRef.current = id; openLeadDetail(l); }
  }, [location.search, leads, openLeadDetail]);

  const completedLeads = useMemo(() => {
    // If filtered results are active, use those
    if (completedJobsFilter.isFiltered) {
      return completedJobsFilter.jobs;
    }
    return leads
      .filter(l => l.status === "completed" && l.assigned_agent_id === currentUserId)
      .sort((a, b) => new Date(b.completed_at || b.created_at || 0).getTime() - new Date(a.completed_at || a.created_at || 0).getTime());
  }, [leads, currentUserId, completedJobsFilter.isFiltered, completedJobsFilter.jobs]);
  // Tech view of completed jobs: office request status instead of invoices.
  const { data: myInvoiceRequests } = useMyInvoiceRequests(canInvoice ? [] : completedLeads.map((l) => l.id));

  const inProgressLeads = useMemo(() => leads
    .filter(l => l.status === "in_progress" && l.assigned_agent_id === currentUserId)
    .sort((a, b) => new Date(b.started_at || b.created_at || 0).getTime() - new Date(a.started_at || a.created_at || 0).getTime())
  , [leads, currentUserId]);

  // Calculate filter counts for available leads
  const availableFilterCounts = useMemo(() => ({
    all: availableLeads.length,
    pending: availableLeads.filter(l => ["pending", "open", "released"].includes(l.status)).length,
    accepted: 0, // Not applicable for available
    in_progress: 0, // Not applicable for available
    completed: 0, // Not applicable for available
  }), [availableLeads]);

  // Calculate filter counts for active leads
  const activeFilterCounts = useMemo(() => ({
    all: activeLeads.length,
    pending: 0, // Not applicable for active
    accepted: activeLeads.filter(l => ["claimed", "accepted"].includes(l.status)).length,
    in_progress: activeLeads.filter(l => l.status === "in_progress").length,
    completed: 0, // Completed not shown in active
  }), [activeLeads]);

  // Apply list filters to available leads
  const filteredAvailableLeads = useMemo(() => {
    if (availableListFilter === "all") return availableLeads;
    // For available list, only "pending" filter makes sense
    if (availableListFilter === "pending") {
      return availableLeads.filter(l => ["pending", "open", "released"].includes(l.status));
    }
    return availableLeads;
  }, [availableLeads, availableListFilter]);

  // Apply list filters to active leads
  const filteredActiveLeads = useMemo(() => {
    if (activeListFilter === "all") return activeLeads;
    if (activeListFilter === "accepted") {
      return activeLeads.filter(l => ["claimed", "accepted"].includes(l.status));
    }
    if (activeListFilter === "in_progress") {
      return activeLeads.filter(l => l.status === "in_progress");
    }
    return activeLeads;
  }, [activeLeads, activeListFilter]);

  // Home list: today's jobs for this technician (scheduled today, not closed)
  // Jobs in progress always show first (whatever day they were booked), then today's and overdue bookings,
  // so a tech on a phone can always reach Complete (Johan 23:11 button check).
  const todaysJobs = useMemo(() => {
    const end = new Date(); end.setHours(23, 59, 59, 999);
    const due = activeLeads
      .filter(l => l.status !== "in_progress" && l.scheduled_date && new Date(l.scheduled_date) <= end)
      .sort((a, b) => new Date(a.scheduled_date || 0).getTime() - new Date(b.scheduled_date || 0).getTime());
    const seen = new Set<string>();
    return [...inProgressLeads, ...due].filter(l => !seen.has(l.id) && seen.add(l.id));
  }, [activeLeads, inProgressLeads]);

  // Deposit invoices for install jobs linked to my active leads (chip on lead tiles)
  const [installInvoicesByLead, setInstallInvoicesByLead] = useState<Record<string, DepositInvoiceLike>>({});
  // Linked quote id per lead for install jobs (drives the "Open estimate" affordance)
  const [installQuoteByLead, setInstallQuoteByLead] = useState<Record<string, string>>({});
  const activeLeadIdsKey = useMemo(
    () => Array.from(new Set([...activeLeads, ...inProgressLeads, ...completedLeads].map((l) => l.id)))
      .sort()
      .join(","),
    [activeLeads, inProgressLeads, completedLeads]
  );
  useEffect(() => {
    const ids = activeLeadIdsKey ? activeLeadIdsKey.split(",") : [];
    if (ids.length === 0) {
      setInstallInvoicesByLead({});
      return;
    }
    let cancelled = false;
    (async () => {
      const { data: installJobs, error } = await supabase
        .from("jobs")
        .select("id, lead_id, quote_id")
        .eq("job_type", "installation")
        .in("lead_id", ids);
      if (cancelled || error || !installJobs?.length) {
        if (!cancelled) {
          setInstallInvoicesByLead({});
          setInstallQuoteByLead({});
        }
        return;
      }
      const quoteMap: Record<string, string> = {};
      for (const j of installJobs as any[]) {
        if (j.lead_id) quoteMap[j.lead_id] = j.id; // job id: techs open /field/jobs/:id (no money)
      }
      if (!cancelled) setInstallQuoteByLead(quoteMap);
      const found: Record<string, DepositInvoiceLike> = {};
      const { data: chips, error: chipErr } = await (supabase.rpc as any)("get_field_deposit_chips", { p_lead_ids: ids });
      if (chipErr) {
        if (!cancelled) setInstallInvoicesByLead({});
        return;
      }
      for (const row of (chips ?? []) as any[]) {
        found[row.lead_id] = { id: row.invoice_id, chip_state: row.chip_state, remaining: Number(row.remaining) };
      }
      if (!cancelled) setInstallInvoicesByLead({ ...found });
    })();
    return () => { cancelled = true; };
  }, [activeLeadIdsKey]);

  // Filtered available leads based on availability toggle
  const displayedAvailableLeads = useMemo(() => 
    isAvailableForLeads ? filteredAvailableLeads : []
  , [isAvailableForLeads, filteredAvailableLeads]);

  // Check if a lead is visible on the map (for dimming non-visible cards)
  const isLeadVisible = useCallback((leadId: string) => {
    // If no bounds tracking yet, consider all visible
    if (visibleLeadIds.size === 0) return true;
    return visibleLeadIds.has(leadId);
  }, [visibleLeadIds]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-2">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  const footerLeftContent = (
    <Button
      variant={mobileSheetOpen ? "secondary" : "ghost"}
      size="sm"
      onClick={() => {
        const next = !showMapOnMobile;
        setShowMapOnMobile(next);
        if (isMobile) {
          setMobileSheetOpen(!next);
        }
        // Keep the URL in sync so the view=* effect does not undo the toggle.
        navigate(next ? "/field?view=map" : "/field?view=list", { replace: true });
      }}
      className={mobileSheetOpen ? "bg-white text-blue-600 dark:text-blue-300 hover:bg-blue-50 gap-2" : "text-white hover:bg-blue-500 gap-2"}
    >
      {showMapOnMobile ? (
        <>
          <List className="h-4 w-4" />
          <span className="hidden sm:inline">Show Leads</span>
        </>
      ) : (
        <>
          <Map className="h-4 w-4" />
          <span className="hidden sm:inline">Show Map</span>
        </>
      )}
    </Button>
  );

  return (
    <Layout footerLeftContent={footerLeftContent} hideFooterOnMobile>
      <div className="h-screen h-[100dvh] flex flex-col overflow-hidden pb-12">
        {/* Header - Cyan Theme */}
        <header className="v8-bar-hdr border-b px-2 sm:px-3 md:px-4 py-2 md:py-3 flex items-center justify-between gap-2 min-w-0 z-20" style={{ backgroundColor: 'var(--v8-bar)', borderColor: 'var(--v8-bar-bd)', color: '#FFFFFF', paddingTop: 'calc(env(safe-area-inset-top, 0px) + 0.5rem)' }}>
          {/* Left: logo, office links (text at xl, icons at tablet, menu on phones), GPS state.
              The signed-in person is shown once, by the orange IdentityBadge on the right. */}
          <div className="flex min-w-0 items-center gap-1.5 md:gap-2 xl:gap-3">
            {!v8Bar && (
              <HomeLogoLink>
                <CompanyLogo className="h-14 w-auto max-w-[10rem] shrink-0 object-contain sm:max-w-[14rem] md:h-16 xl:h-[4.5rem]" />
              </HomeLogoLink>
            )}
            <h1 className="sr-only">Field Agent{userName ? ` – ${userName}` : ""}</h1>
            {!canInvoice && !salaried && (
              <Button variant="ghost" size="sm" onClick={() => navigate("/field/earnings")} aria-label="My earnings" title="My earnings" data-testid="hdr-my-earnings"
                className="hidden md:flex min-h-[44px] shrink-0 gap-1 px-2 xl:px-3 text-white hover:bg-white/20">
                <Wallet className="h-4 w-4" /><span>My earnings</span>
              </Button>
            )}
            {(roleIsAdmin || roleIsDispatcher || canOpenQuoteBuilder) && (
              <>
                <div className="hidden md:block h-6 w-px shrink-0 bg-white/30" />
                {(roleIsAdmin || roleIsDispatcher) && <Button variant="ghost" size="sm" onClick={() => navigate("/admin")} aria-label="Dashboard" title="Dashboard" className="hidden md:flex shrink-0 gap-1 px-2 xl:px-3 text-white hover:bg-white/20">
                  <ArrowLeft className="h-4 w-4 text-white" />
                  <span className="hidden xl:inline">Dashboard</span>
                </Button>}
                {canOpenQuoteBuilder && <Button variant="ghost" size="sm" onClick={() => navigate("/field/quote-builder")} aria-label="Quote Builder" title="Quote Builder" className="hidden md:flex shrink-0 gap-1 px-2 xl:px-3 text-white hover:bg-white/20">
                  <Calculator className="h-4 w-4 text-white" />
                  <span className="hidden xl:inline">Quote Builder</span>
                </Button>}
              </>
            )}
            {locationEnabled ? (
              <Badge variant="outline" title="Live location on" aria-label="Live location on" className="shrink-0 whitespace-nowrap text-xs bg-green-500/20 text-white border-green-400">
                <Navigation className="h-3 w-3 xl:mr-1" />
                <span className="hidden xl:inline">Live</span>
              </Badge>
            ) : (
              <Badge variant="outline" title="No GPS" aria-label="No GPS" className="shrink-0 whitespace-nowrap text-xs bg-red-500/20 text-white border-red-400">
                <NavigationOff className="h-3 w-3 xl:mr-1" />
                <span className="hidden xl:inline">No GPS</span>
              </Badge>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5 md:gap-2">
            <IdentityBadge />
            <NotificationBell />
            {/* One availability control: connection/sync state, schedule status dot, and the
                Available / Busy / Off switch. Hours and location opt-in sit beside it. */}
            <div data-testid="availability-control" className="hidden md:flex h-8 shrink-0 items-center gap-1 rounded-full border border-white/25 bg-white/10 py-0 pl-1.5 pr-1">
              {(syncStatus.isSyncing || !isOnline || syncStatus.pendingCount > 0 || syncStatus.failedOperations > 0) && (
                <OfflineIndicator
                  isOnline={isOnline}
                  syncStatus={syncStatus}
                  onRetrySync={retrySyncFailedOperations}
                  onClearFailed={clearFailedOperations}
                  onDeleteOperation={deleteOperation}
                  getPendingOperations={getPendingOperationsList}
                  compact
                />
              )}
              <AvailabilityIndicator
                status={availability.status}
                isInBufferWindow={availability.isInBufferWindow}
                nextAvailableText={availability.formatNextAvailable()}
                compact
                hideLabel
              />
              <AvailabilitySwitch status={availability.status} onChange={changeAvailability} className="border-0 bg-transparent p-0" />
              <LocationShareButton />
            </div>
            {(roleIsAdmin || roleIsDispatcher || canOpenQuoteBuilder) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" aria-label="Menu" className="md:hidden shrink-0 p-2 text-white hover:bg-white/20">
                    <Menu className="h-5 w-5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="z-[60]">
                  {(roleIsAdmin || roleIsDispatcher) && (
                    <DropdownMenuItem onSelect={() => navigate("/admin")}><ArrowLeft className="mr-2 h-4 w-4" />Dashboard</DropdownMenuItem>
                  )}
                  {canOpenQuoteBuilder && (
                    <DropdownMenuItem onSelect={() => navigate("/field/quote-builder")}><Calculator className="mr-2 h-4 w-4" />Quote Builder</DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <Button variant="ghost" size="sm" onClick={handleSignOut} aria-label="Sign out" title="Sign out" className="shrink-0 text-white hover:bg-white/20 p-2">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>
        <JobLocationShare />
        {/* Phones only: labelled availability strip under the header (row 1 keeps menu/logo/bell/avatar). */}
        <div data-testid="field-mobile-strip" className="v8-bar-hdr md:hidden flex h-11 shrink-0 items-center gap-1.5 border-b px-2 z-20" style={{ backgroundColor: 'var(--v8-bar)', borderColor: 'var(--v8-bar-bd)' }}>
          <AvailabilitySwitch labelled status={availability.status} onChange={changeAvailability} className="flex-1 max-w-[260px]" />
          <LocationShareButton />
          <div className="ml-auto flex items-center">
            <AvailabilityIndicator status={availability.status} isInBufferWindow={availability.isInBufferWindow} nextAvailableText={availability.formatNextAvailable()} compact hideLabel />
          </div>
        </div>
        <RoleAccentStrip />

        {/* Offline Banner */}
        {!isOnline && (
          <div className="flex items-center justify-between px-4 py-2 bg-orange-500 text-white text-sm font-medium z-50">
            <div className="flex items-center gap-2">
              <CloudOff className="h-4 w-4" />
              <span>Offline{syncStatus.pendingCount > 0 ? ` — ${syncStatus.pendingCount} change${syncStatus.pendingCount > 1 ? 's' : ''} pending` : ''}</span>
            </div>
            {syncStatus.pendingCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-6 text-xs text-white hover:bg-white/20 px-2"
                onClick={retrySyncFailedOperations}
                disabled={syncStatus.isSyncing}
              >
                <RefreshCw className={`h-3 w-3 mr-1 ${syncStatus.isSyncing ? 'animate-spin' : ''}`} />
                Retry
              </Button>
            )}
          </div>
        )}

        {/* Map header status chips (all devices) */}
        {showMapOnMobile && (
          <div className="border-b bg-background/95 px-3 py-1.5 z-20 overflow-x-auto scrollbar-hide">
            <StatusFilterButtons
              variant="quiet"
              className="w-max flex-nowrap"
              activeFilters={statusFilters}
              onToggle={(status) => {
                setStatusFilters((prev) => {
                  const next = new Set(prev);
                  if (next.has(status)) {
                    next.delete(status);
                  } else {
                    next.add(status);
                  }
                  return next;
                });
              }}
            />
          </div>
        )}

        {/* Main Content - Full Page Map with Overlays (Map tab only) */}
        <div className={`flex-1 relative ${showMapOnMobile ? "" : "hidden"}`}>
          {/* Map Container */}
          {!locationEnabled ? (
            <div className="absolute inset-0 flex items-center justify-center bg-muted/50 z-10" data-testid="map-location-msg">
              <div className="text-center space-y-2 bg-card p-6 rounded-lg border shadow-lg max-w-xs">
                <Navigation className={`h-8 w-8 text-primary mx-auto ${locationError ? "" : "animate-pulse"}`} />
                <p className="text-sm font-semibold">Allow location to see the map</p>
                <p className="text-xs text-muted-foreground">
                  {locationError === "denied"
                    ? "Location is blocked. On iPhone: Settings → Privacy & Security → Location Services → turn on, then Safari Websites → While Using. Then tap Try again."
                    : locationError === "unavailable"
                      ? "We couldn't get a GPS fix yet. Move near a window or outside, check Location Services is on, then tap Try again."
                      : "Waiting for your location… please allow location access."}
                </p>
                {locationError && (
                  <Button size="sm" variant="outline" onClick={() => { setLocationError(null); stopLocationTracking(); startLocationTracking(); }}>
                    Try again
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Inline position/size: mapbox-gl.css sets .mapboxgl-map{position:relative},
                  which beat the Tailwind "absolute inset-0" and collapsed the map to 0px (blank middle). */}
              <div ref={mapRef} className="absolute inset-0" style={{ position: "absolute", inset: 0 }} data-testid="field-map" />

              {mapError ? (
                <div className="absolute inset-0 flex items-center justify-center bg-muted/50 z-10" data-testid="map-unavailable-msg">
                  <div className="text-center space-y-2 bg-card p-6 rounded-lg border shadow-lg max-w-xs">
                    <AlertCircle className="h-8 w-8 text-destructive mx-auto" />
                    <p className="text-sm font-semibold">Map unavailable</p>
                    <p className="text-xs text-muted-foreground">{mapError} Your leads still work in the side panels.</p>
                    <Button size="sm" variant="outline" onClick={() => { setMapError(null); setMapLoaded(false); window.setTimeout(() => initializeMap(), 50); }}>
                      Try again
                    </Button>
                  </div>
                </div>
              ) : !mapLoaded && (
                <div className="absolute inset-0 flex items-center justify-center bg-muted/50 z-10">
                  <div className="text-center space-y-2 bg-card p-6 rounded-lg border shadow-lg">
                    <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />
                    <p className="text-sm text-muted-foreground">Loading map...</p>
                  </div>
                </div>
              )}
            </>
          )}
          {/* Glass recenter control — sits on the map, clear of the bottom nav */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={refreshLocation}
                disabled={locationUpdating}
                aria-label="Update my location"
                className="absolute left-3 bottom-20 md:bottom-4 z-20 h-10 w-10 rounded-full border border-border bg-background/80 text-foreground backdrop-blur-md shadow-md hover:bg-accent"
              >
                {locationUpdating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Update My Location</TooltipContent>
          </Tooltip>
          {/* Desktop: Left Panel - Available Leads */}
          <div className="hidden md:flex absolute left-3 top-3 bottom-3 w-72 z-10 flex-col pointer-events-none">
            <div
              className="backdrop-blur-md border border-white/20 rounded-lg shadow-[0_0_30px_rgba(34,197,94,0.15)] overflow-hidden flex flex-col max-h-full pointer-events-auto"
              style={{ background: 'linear-gradient(135deg, rgba(21, 112, 152, 0.05) 0%, rgba(34, 197, 94, 0.08) 100%)' }}
            >
              <div className="p-3 border-b border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full bg-red-500" />
                    <h3 className="font-semibold text-sm text-foreground">Available Leads</h3>
                  </div>
                  <Badge variant="secondary" className="text-xs">{displayedAvailableLeads.length}</Badge>
                </div>
                {/* Filter Pills */}
                <LeadListFilterPills
                  activeFilter={availableListFilter}
                  onFilterChange={setAvailableListFilter}
                  availableStatuses={["all", "pending"]}
                  counts={availableFilterCounts}
                  compact
                />
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-2">
                {!isAvailableForLeads ? (
                  <div className="text-center py-8 text-muted-foreground text-sm">
                    <p>You're offline</p>
                    <p className="text-xs mt-1">Turn on availability to see leads</p>
                  </div>
                ) : displayedAvailableLeads.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground text-sm">
                    No available leads
                  </div>
                ) : (
                  displayedAvailableLeads.map((lead) => {
                    const distance = currentLocation
                      ? calculateDistance(currentLocation.lat, currentLocation.lng, lead.latitude, lead.longitude).toFixed(1)
                      : null;
                    return (
                      <FieldAgentLeadCard
                        key={lead.id}
                        lead={lead}
                        distance={distance}
                        variant="available"
                        offer={lead.techOffer}
                        isHighlighted={highlightedLeadId === lead.id}
                        isDimmed={visibleLeadIds.size > 0 && !isLeadVisible(lead.id)}
                        onCardClick={openLeadDetail}
                        onAccept={handleAcceptLead}
                        loadingAction={loadingAction}
                        scrollIntoView={highlightedLeadId === lead.id}
                      />
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Desktop: Right Panel — playing-card stack (pipeline pattern, Johan 09:44):
              My earnings (slim strip, opens on hover/tap) → My Active Leads (main card) → Completed (peeks underneath, opens on tap). */}
          <div className="hidden md:flex absolute right-3 top-3 bottom-3 w-72 z-10 flex-col pointer-events-none" data-field-stack>
            {!canInvoice && <MyEarningsPeek className="pointer-events-auto" />}
            <div className={cn(frontCardClass, canInvoice && "!mt-0", "flex min-h-0 flex-1 flex-col overflow-hidden pointer-events-auto")} data-card-stack="front" data-stack-id="active">
              <div className="p-2 border-b border-border/60 space-y-1.5">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-yellow-500" />
                  <h3 className="font-semibold text-sm text-foreground">My Active Leads</h3>
                  <Badge variant="secondary" className="ml-auto text-xs">{filteredActiveLeads.length}</Badge>
                </div>
                <LeadListSegmented
                  activeFilter={activeListFilter}
                  onFilterChange={setActiveListFilter}
                  availableStatuses={["all", "accepted", "in_progress"]}
                  counts={activeFilterCounts}
                />
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2" data-active-list>
                {filteredActiveLeads.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground text-sm">
                    No active leads
                  </div>
                ) : (
                  filteredActiveLeads.map((lead) => {
                    const distance = currentLocation
                      ? calculateDistance(currentLocation.lat, currentLocation.lng, lead.latitude, lead.longitude).toFixed(1)
                      : null;
                    return (
                      <FieldAgentLeadCard
                        compact
                        key={lead.id}
                        lead={lead}
                        distance={distance}
                        variant="active"
                        isHighlighted={highlightedLeadId === lead.id}
                        isDimmed={visibleLeadIds.size > 0 && !isLeadVisible(lead.id)}
                        onCardClick={openLeadDetail}
                        onStart={openLeadDetail}
                        onComplete={handleCardComplete}
                        onRelease={handleReleaseLead}
                        invoice={canInvoice ? (installInvoicesByLead[lead.id] ?? null) : null}
                        estimateUrl={installQuoteByLead[lead.id] ? `/field/jobs/${installQuoteByLead[lead.id]}` : null}
                        loadingAction={loadingAction}
                        scrollIntoView={highlightedLeadId === lead.id}
                      />
                    );
                  })
                )}

                {/* In Progress Leads Section */}
                {inProgressLeads.length > 0 && (
                  <>
                    <div className="flex items-center gap-2 pt-3 pb-1 border-t border-white/10">
                      <Timer className="h-3.5 w-3.5 text-green-600 dark:text-green-300" />
                      <span className="font-semibold text-xs text-foreground">In Progress</span>
                      <Badge variant="secondary" className="text-xs ml-auto">{inProgressLeads.length}</Badge>
                    </div>
                    {inProgressLeads.map((lead) => (
                      <FieldAgentLeadCard
                        key={lead.id}
                        lead={lead}
                        variant="active"
                        onCardClick={openLeadDetail}
                        onComplete={handleCardComplete}
                        loadingAction={loadingAction}
                        invoice={canInvoice ? (installInvoicesByLead[lead.id] ?? null) : null}
                        estimateUrl={installQuoteByLead[lead.id] ? `/field/jobs/${installQuoteByLead[lead.id]}` : null}
                      />
                    ))}
                  </>
                )}

              </div>
            </div>
            <PeekCard id="completed" overlap="below" className="pointer-events-auto shrink-0"
              open={fieldPeek.isOpen("completed")} onToggle={() => fieldPeek.toggle("completed")}
              onPointerEnter={fieldPeek.enter("completed")} onPointerLeave={fieldPeek.leave("completed")}
              title={<><CheckCircle2 className="h-3.5 w-3.5 shrink-0" />Completed</>}
              summary={<Badge variant="secondary" className="text-xs" data-testid="completed-count">{completedLeads.length}</Badge>}
              bodyClassName="">
              <div className="max-h-[45vh] overflow-y-auto space-y-2 px-2 pb-2" data-completed-list>
                <div className="flex justify-end">
                  <Button variant={completedJobsFilter.isFiltered ? "default" : "ghost"} size="sm" data-no-min className="h-6 gap-1 px-2 text-xs" onClick={() => setFilterDrawerOpen(true)}>
                    <Filter className="h-3 w-3" />Filter
                  </Button>
                </div>
                  {completedLeads.length > 0 ? (
                    completedLeads.map((lead) => (
                      <Card
                        key={lead.id}
                        className="bg-gradient-to-r from-blue-100 to-slate-50 cursor-pointer hover:from-blue-50 hover:to-white transition-all shadow-md border-border/50"
                        onClick={() => openLeadDetail(lead)}
                      >
                        <CardContent className="p-2.5 space-y-1.5">
                          <div className="flex items-start justify-between">
                            <div className="min-w-0 flex-1">
                              <p className="font-medium text-sm truncate">{lead.customer_name}</p>
                              <p className="text-xs text-muted-foreground truncate">{lead.service_type}</p>
                            </div>
                            <div className="flex flex-col items-end gap-1">
                              {getStatusBadge(lead.status)}
                              {canInvoice && installInvoicesByLead[lead.id]?.id && (
                                <DepositPaymentChip
                                  invoice={installInvoicesByLead[lead.id]}
                                  accepted
                                  className="text-xs"
                                />
                              )}
                              {installQuoteByLead[lead.id] && (
                                <button
                                  type="button"
                                  className="text-xs font-medium text-primary hover:underline"
                                  onClick={(e) => { e.stopPropagation(); navigate(`/field/jobs/${installQuoteByLead[lead.id]}`); }}
                                >
                                  Open job sheet
                                </button>
                              )}
                            </div>
                          </div>
                          {canInvoice ? (
                          <Button
                            variant="default"
                            size="sm"
                            className="w-full"
                            style={{ backgroundColor: '#136386', color: '#FFFFFF' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              openLeadDetail(lead);
                            }}
                          >
                            <FileText className="mr-1.5 h-4 w-4" />
                            Create Invoice
                          </Button>
                          ) : (
                            <TechOfficeChip row={myInvoiceRequests?.[lead.id]} className="text-xs" />
                          )}
                        </CardContent>
                      </Card>
                    ))
                  ) : (
                    <div className="text-center py-4 text-muted-foreground text-xs">
                      {completedJobsFilter.isFiltered ? "No jobs match filters" : "No completed jobs"}
                    </div>
                  )}
              </div>
            </PeekCard>
          </div>

          {/* Mobile toggle moved to footer */}

          {/* Mobile: Bottom Sheet */}
          {isMobile && (
            <div
              className={`absolute left-0 right-0 bottom-0 z-20 transition-all duration-300 ease-in-out ${mobileSheetOpen ? "h-[60vh]" : "h-auto"
                }`}
            >
              {/* Handle Bar */}
              <div
                className="bg-card/55 backdrop-blur-md border-t border-x rounded-t-2xl shadow-lg cursor-pointer"
                onClick={() => setMobileSheetOpen(!mobileSheetOpen)}
              >
                <div className="flex items-center justify-center py-2">
                  <div className="w-10 h-1 bg-muted-foreground/30 rounded-full" />
                </div>
                <div className="flex items-center justify-between px-4 pb-2">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <div className="w-2.5 h-2.5 rounded-full bg-red-500" />
                      <span className="text-xs font-medium">{availableLeads.length}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-2.5 h-2.5 rounded-full bg-yellow-500" />
                      <span className="text-xs font-medium">{activeLeads.length}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-2.5 h-2.5 text-foreground" />
                      <span className="text-xs font-medium">{completedLeads.length}</span>
                    </div>
                  </div>
                  {mobileSheetOpen ? (
                    <ChevronDown className="h-5 w-5 text-muted-foreground" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-muted-foreground" />
                  )}
                </div>
              </div>

              {/* Sheet Content */}
              {mobileSheetOpen && (
                <div
                  className="backdrop-blur-md h-full overflow-hidden flex flex-col"
                  style={{ background: 'linear-gradient(135deg, rgba(21, 112, 152, 0.05) 0%, rgba(34, 197, 94, 0.08) 100%)' }}
                >
                  <Tabs value={mobileTab} onValueChange={(v) => setMobileTab(v as "available" | "active" | "completed")} className="flex-1 flex flex-col min-h-0">
                    <TabsList className="grid w-full grid-cols-3 mx-4 mt-2 mb-1 flex-shrink-0" style={{ width: "calc(100% - 32px)" }}>
                      <TabsTrigger value="available" className="gap-1 text-xs">
                        <List className="h-3.5 w-3.5" />
                        Open ({availableLeads.length})
                      </TabsTrigger>
                      <TabsTrigger value="active" className="gap-1 text-xs">
                        <Clock className="h-3.5 w-3.5" />
                        Active ({activeLeads.length})
                      </TabsTrigger>
                      <TabsTrigger value="completed" className="gap-1 text-xs">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Jobs ({inProgressLeads.length + completedLeads.length})
                      </TabsTrigger>
                    </TabsList>

                    <TabsContent
                      value="available"
                      className="flex-1 mt-0"
                      style={{ maxHeight: 'calc(60vh - 100px)' }}
                    >
                      <PullToRefresh
                        onRefresh={async () => {
                          await offlineLeads.refetch();
                          toast({
                            title: "Refreshed",
                            description: "Available leads updated",
                          });
                        }}
                        className="h-full p-3 space-y-2"
                      >
                        <InstallOfferCards />
                        {availableLeads.length === 0 ? (
                          <div className="text-center py-8 text-muted-foreground text-sm">
                            No available leads
                          </div>
                        ) : (
                          availableLeads.map((lead) => {
                            const distance = currentLocation
                              ? calculateDistance(currentLocation.lat, currentLocation.lng, lead.latitude, lead.longitude).toFixed(1)
                              : null;
                            return (
                              <FieldAgentLeadCard
                                key={lead.id}
                                lead={lead}
                                distance={distance}
                                variant="available"
                                offer={lead.techOffer}
                                onCardClick={openLeadDetail}
                                onAccept={handleAcceptLead}
                                loadingAction={loadingAction}
                                invoice={canInvoice ? (installInvoicesByLead[lead.id] ?? null) : null}
                        estimateUrl={installQuoteByLead[lead.id] ? `/field/jobs/${installQuoteByLead[lead.id]}` : null}
                              />
                            );
                          })
                        )}
                      </PullToRefresh>
                    </TabsContent>

                    <TabsContent
                      value="active"
                      className="flex-1 mt-0"
                      style={{ maxHeight: 'calc(60vh - 100px)' }}
                    >
                      <PullToRefresh
                        onRefresh={async () => {
                          await offlineLeads.refetch();
                          toast({
                            title: "Refreshed",
                            description: "Active leads updated",
                          });
                        }}
                        className="h-full p-3 pb-20 space-y-2"
                      >
                        {activeLeads.length === 0 ? (
                          <div className="text-center py-8 text-muted-foreground text-sm">
                            No active leads
                          </div>
                        ) : (
                          activeLeads.map((lead) => {
                            const distance = currentLocation
                              ? calculateDistance(currentLocation.lat, currentLocation.lng, lead.latitude, lead.longitude).toFixed(1)
                              : null;
                            return (
                              <FieldAgentLeadCard
                                compact
                                key={lead.id}
                                lead={lead}
                                distance={distance}
                                variant="active"
                                onCardClick={openLeadDetail}
                                onStart={openLeadDetail}
                                onComplete={handleCardComplete}
                                onRelease={handleReleaseLead}
                                loadingAction={loadingAction}
                                invoice={canInvoice ? (installInvoicesByLead[lead.id] ?? null) : null}
                        estimateUrl={installQuoteByLead[lead.id] ? `/field/jobs/${installQuoteByLead[lead.id]}` : null}
                              />
                            );
                          })
                        )}
                      </PullToRefresh>
                    </TabsContent>

                    <TabsContent
                      value="completed"
                      className="flex-1 mt-0"
                      style={{ maxHeight: 'calc(60vh - 100px)' }}
                    >
                      <PullToRefresh
                        onRefresh={async () => {
                          await offlineLeads.refetch();
                          toast({
                            title: "Refreshed",
                            description: "Completed leads updated",
                          });
                        }}
                        className="h-full p-3 space-y-2"
                      >
                        {/* In Progress Section */}
                        {inProgressLeads.length > 0 && (
                          <>
                            <div className="flex items-center gap-2 pb-1">
                              <Timer className="h-3.5 w-3.5 text-green-600 dark:text-green-300" />
                              <span className="font-semibold text-xs text-foreground">In Progress</span>
                              <Badge variant="secondary" className="text-xs ml-auto">{inProgressLeads.length}</Badge>
                            </div>
                            {inProgressLeads.map((lead) => (
                              <FieldAgentLeadCard
                                key={lead.id}
                                lead={lead}
                                variant="active"
                                onCardClick={openLeadDetail}
                                onComplete={handleCardComplete}
                                loadingAction={loadingAction}
                                invoice={canInvoice ? (installInvoicesByLead[lead.id] ?? null) : null}
                        estimateUrl={installQuoteByLead[lead.id] ? `/field/jobs/${installQuoteByLead[lead.id]}` : null}
                              />
                            ))}
                          </>
                        )}

                        {/* Completed Section */}
                        <>
                          <div className="flex items-center gap-2 pt-2 pb-1 border-t border-border/30">
                            <CheckCircle2 className="h-3.5 w-3.5 text-foreground" />
                            <span className="font-semibold text-xs text-foreground">Completed</span>
                            <Badge variant="secondary" className="text-xs ml-auto">{completedLeads.length}</Badge>
                            <Button
                              variant={completedJobsFilter.isFiltered ? "default" : "ghost"}
                              size="icon"
                              className="h-6 w-6"
                              onClick={() => setFilterDrawerOpen(true)}
                            >
                              <Filter className="h-3 w-3" />
                            </Button>
                          </div>
                          {completedLeads.length > 0 ? (
                            completedLeads.map((lead) => (
                              <Card
                                key={lead.id}
                                className="bg-gradient-to-r from-blue-100 to-slate-50 cursor-pointer active:from-blue-50 active:to-white transition-all shadow-md border-border/50"
                                onClick={() => openLeadDetail(lead)}
                              >
                                <CardContent className="p-3 space-y-2">
                                  <div className="flex items-start justify-between">
                                    <div>
                                      <p className="font-medium text-sm">{lead.customer_name}</p>
                                      <p className="text-xs text-muted-foreground">{lead.service_type}</p>
                                    </div>
                                    <div className="flex flex-col items-end gap-1">
                                      {getStatusBadge(lead.status)}
                                      {canInvoice && installInvoicesByLead[lead.id]?.id && (
                                        <DepositPaymentChip
                                          invoice={installInvoicesByLead[lead.id]}
                                          accepted
                                          className="text-xs"
                                        />
                                      )}
                                      {installQuoteByLead[lead.id] && (
                                        <button
                                          type="button"
                                          className="text-xs font-medium text-primary hover:underline"
                                          onClick={(e) => { e.stopPropagation(); navigate(`/field/jobs/${installQuoteByLead[lead.id]}`); }}
                                        >
                                          Open job sheet
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  {lead.created_at && (
                                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                                      <Clock className="h-3 w-3" />
                                      {formatTimeAgo(lead.created_at)}
                                    </p>
                                  )}
                                  {canInvoice ? (
                                  <Button
                                    variant="default"
                                    size="lg"
                                    className="w-full"
                                    style={{ backgroundColor: '#136386', color: '#FFFFFF' }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openLeadDetail(lead);
                                    }}
                                  >
                                    <FileText className="mr-2 h-5 w-5" />
                                    Create Invoice
                                  </Button>
                                  ) : (
                                    <TechOfficeChip row={myInvoiceRequests?.[lead.id]} className="text-xs" />
                                  )}
                                </CardContent>
                              </Card>
                            ))
                          ) : (
                            <div className="text-center py-4 text-muted-foreground text-xs">
                              {completedJobsFilter.isFiltered ? "No jobs match filters" : "No completed jobs"}
                            </div>
                          )}
                        </>

                        {inProgressLeads.length === 0 && completedLeads.length === 0 && (
                          <div className="text-center py-8 text-muted-foreground text-sm">
                            No jobs yet
                          </div>
                        )}
                      </PullToRefresh>
                    </TabsContent>
                  </Tabs>
                </div>
              )}
            </div>
          )}

        </div>

        {/* Home list (default /field view — not the map) */}
        {!showMapOnMobile && (
          <div className="flex-1 overflow-y-auto px-3 md:px-6 py-3 space-y-6 pb-24">
            {!canInvoice && <MyEarningsPeek />}
            {/* Today's jobs for this technician */}
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-primary" />
                <h2 className="font-semibold text-sm">Today's jobs</h2>
                <Badge variant="secondary" className="text-xs">{todaysJobs.length}</Badge>
              </div>
              {todaysJobs.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">No jobs scheduled for today.</p>
              ) : (
                todaysJobs.map((lead) => (
                  <FieldAgentLeadCard
                    key={lead.id}
                    lead={lead}
                    variant="active"
                    onCardClick={openLeadDetail}
                    onStart={openLeadDetail}
                    onComplete={handleCardComplete}
                    onRelease={handleReleaseLead}
                    invoice={canInvoice ? (installInvoicesByLead[lead.id] ?? null) : null}
                        estimateUrl={installQuoteByLead[lead.id] ? `/field/jobs/${installQuoteByLead[lead.id]}` : null}
                    loadingAction={loadingAction}
                  />
                ))
              )}
            </section>

            {/* First-accept offers */}
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-green-600 dark:text-green-300" />
                <h2 className="font-semibold text-sm">Available offers</h2>
                <Badge variant="secondary" className="text-xs">{displayedAvailableLeads.length}</Badge>
              </div>
              <InstallOfferCards />
              {!isAvailableForLeads ? (
                <p className="text-xs text-muted-foreground py-4 text-center">You're offline — turn on availability to see offers.</p>
              ) : displayedAvailableLeads.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">No available offers right now.</p>
              ) : (
                displayedAvailableLeads.map((lead) => (
                  <FieldAgentLeadCard
                    key={lead.id}
                    lead={lead}
                    distance={currentLocation ? calculateDistance(currentLocation.lat, currentLocation.lng, lead.latitude, lead.longitude).toFixed(1) : null}
                    variant="available"
                    offer={lead.techOffer}
                    onCardClick={openLeadDetail}
                    onAccept={handleAcceptLead}
                    loadingAction={loadingAction}
                  />
                ))
              )}
            </section>
          </div>
        )}

        {/* Lead Detail Sheet */}
        <LeadDetailSheet
          lead={selectedLead}
          open={detailSheetOpen}
          autoStartCompletion={autoStartCompletion}
          onAutoStartHandled={() => setAutoStartCompletion(false)}
          onClose={() => setDetailSheetOpen(false)}
          onAccept={handleAcceptLead}
          onStart={handleStartJob}
          onComplete={handleCompleteJob}
          onRelease={handleReleaseLead}
          currentUserId={currentUserId}
          loadingAction={loadingAction}
          onLeadUpdated={() => offlineLeads.refetch()}
        />

        {/* Completed Jobs Filter Drawer */}
        <CompletedJobsFilterDrawer
          open={filterDrawerOpen}
          onOpenChange={setFilterDrawerOpen}
          filters={completedJobsFilter.filters}
          onApply={completedJobsFilter.applyFilters}
          onClear={completedJobsFilter.clearFilters}
          currentLocation={currentLocation}
          loading={completedJobsFilter.loading}
        />
        <SyncConflictDialog conflict={activeConflict} onResolve={resolveConflict} />

        {/* Release Lead Reason Dialog */}
        <Dialog open={releaseDialogOpen} onOpenChange={setReleaseDialogOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Release Lead</DialogTitle>
              <DialogDescription>
                Please provide a reason for releasing this lead. This will be logged and reviewed by admin.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {['Too far away', 'Schedule conflict', 'Not my skill set', 'Customer request'].map((reason) => (
                  <Button
                    key={reason}
                    variant={releaseReason === reason ? "default" : "outline"}
                    size="sm"
                    className="text-xs"
                    onClick={() => setReleaseReason(reason)}
                  >
                    {reason}
                  </Button>
                ))}
              </div>
              <Textarea
                placeholder="Or type your own reason..."
                value={releaseReason}
                onChange={(e) => setReleaseReason(e.target.value)}
                rows={2}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReleaseDialogOpen(false)}>Cancel</Button>
              <Button variant="destructive" onClick={confirmReleaseLead} disabled={!!loadingAction}>
                {loadingAction === 'release' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Release Lead'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Fixed Bottom Navigation - Mobile Only */}
        {isMobile && <FieldAgentBottomNav />}

        <AcceptLeadDialog
          lead={acceptDialogLead ? {
            id: acceptDialogLead.id,
            customer_id: acceptDialogLead.customer_id,
            customer_name: acceptDialogLead.customer_name,
            customer_address: acceptDialogLead.customer_address,
            service_type: acceptDialogLead.service_type,
            latitude: acceptDialogLead.latitude,
            longitude: acceptDialogLead.longitude,
            priority: acceptDialogLead.priority,
            notes: acceptDialogLead.notes,
          } : null}
          open={!!acceptDialogLead}
          defaultAgentId={currentUserId}
          defaults={acceptDialogLead?.techOffer?.slot_date && acceptDialogLead.techOffer.slot_start ? {
            date: acceptDialogLead.techOffer.slot_date,
            startTime: acceptDialogLead.techOffer.slot_start.slice(0, 5),
            durationMinutes: acceptDialogLead.techOffer.minutes ?? 120,
          } : undefined}
          onOpenChange={(o) => { if (!o) setAcceptDialogLead(null); }}
          onDone={() => {
            const l = acceptDialogLead;
            setAcceptDialogLead(null);
            queryClient.invalidateQueries({ queryKey: ["tech-offers"] });
            if (l) handleAcceptDialogDone(l.id, l.customer_id);
          }}
        />
      </div>
    </Layout>
  );
};

export default FieldAgent;
