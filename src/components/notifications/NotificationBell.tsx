import { useState, useEffect, useRef } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { toast } from "@/components/ui/sonner";
import { ACCEPT_ALERT_TYPE, resultMessage, sendInvoiceNow } from "@/lib/invoiceSendApproval";
import NotificationsList, { notificationHref } from "./NotificationsList";
import { markFollowUpDone } from "./notificationFollowUp";
import { applyPatch, reopenPatch, resolvePatch, splitOpenHandled } from "./notificationResolve";
import { useRole } from "@/hooks/useRole";
import SoundControls from "./SoundControls";
import { useHeartbeatAudience } from "@/hooks/useSalesHeartbeat";
import { useSalesRep } from "@/hooks/useSalesRep";

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  read: boolean;
  related_id: string | null;
  created_at: string;
  metadata?: Record<string, any> | null;
  resolved_at?: string | null;
  resolution?: string | null;
  resolution_note?: string | null;
}

const OPEN_LIMIT = 50;
const HANDLED_LIMIT = 30;

const NotificationBell = () => {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const navigate = useNavigate();
  const navRef = useRef(navigate);
  const { isAdmin, isDispatcher, isFieldAgent } = useRole();
  const techOnly = isFieldAgent && !isAdmin && !isDispatcher;
  navRef.current = navigate;
  const { isSalesRep } = useSalesRep();
  const roleRef = useRef<"admin" | "sales" | "tech">("admin");
  roleRef.current = window.location.pathname.startsWith("/field") || techOnly ? "tech" : isSalesRep ? "sales" : "admin";
  const { canSee: hearsSounds } = useHeartbeatAudience();

  useEffect(() => {
    const getUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) setUserId(user.id);
    };
    getUser();
  }, []);

  useEffect(() => {
    if (!userId) return;

    // Open bells (not handled) and the most recently closed ones for the Handled tab.
    // Bells whose lead / quote has moved on are closed by the database (auto_close_notifications).
    const fetchNotifications = async () => {
      const base = () => (supabase.from("notifications") as any).select("*").eq("user_id", userId);
      const [openRes, doneRes] = await Promise.all([
        base().is("resolved_at", null).order("created_at", { ascending: false }).limit(OPEN_LIMIT),
        base().not("resolved_at", "is", null).order("resolved_at", { ascending: false }).limit(HANDLED_LIMIT),
      ]);
      setNotifications([...((openRes.data as Notification[]) || []), ...((doneRes.data as Notification[]) || [])]);
    };

    fetchNotifications();

    // Subscribe to realtime changes
    const channel = supabase
      .channel("user-notifications")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const n = payload.new as Notification;
          setNotifications((prev) => [n, ...prev]);
          // Quote accepted: tell the rep/admin straight away and offer to send the deposit invoice now
          if (n.type === ACCEPT_ALERT_TYPE) {
            const invoiceId = (n as any).metadata?.invoice_id || n.related_id;
            const markRead = () => {
              markFollowUpDone(n.id);
              supabase.from("notifications").update({ read: true }).eq("id", n.id).then(() =>
                setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)))
              );
            };
            toast.success(n.title, {
              description: n.body ?? undefined,
              duration: 30000,
              action: invoiceId ? {
                label: "Send invoice now",
                onClick: async () => {
                  markRead();
                  try { const m = resultMessage(await sendInvoiceNow(invoiceId)); (m.ok ? toast.success : toast.error)(m.text); }
                  catch (e: any) { toast.error(e?.message || "Could not send the invoice"); }
                },
              } : undefined,
              cancel: { label: "Review", onClick: () => { markRead(); navRef.current(notificationHref(n.type, n.related_id, roleRef.current)); } },
            });
          }
          // Lead SLA alerts (check_lead_sla cron) also pop a toast; Open marks read + opens the lead
          if ((n.type || "").startsWith("lead_sla")) {
            toast.warning(n.title, {
              description: n.body ?? undefined,
              duration: 15000,
              action: {
                label: "Open",
                onClick: () => {
                  markFollowUpDone(n.id);
                  supabase.from("notifications").update({ read: true }).eq("id", n.id).then(() =>
                    setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)))
                  );
                  navRef.current(notificationHref(n.type, n.related_id, roleRef.current));
                },
              },
            });
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          setNotifications((prev) =>
            prev.map((n) => (n.id === (payload.new as Notification).id ? (payload.new as Notification) : n))
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  const { open: openList, handled: handledList } = splitOpenHandled(notifications);
  const unreadCount = openList.filter((n) => !n.read).length;

  const resolve = async (ids: string[], resolution: "handled" | "dismissed", note?: string) => {
    if (!userId || ids.length === 0) return;
    const patch = resolvePatch(resolution, note, userId);
    setNotifications((prev) => applyPatch(prev, ids, patch));
    ids.forEach((id) => markFollowUpDone(id));
    const { error } = await (supabase.from("notifications") as any).update(patch).eq("user_id", userId).in("id", ids);
    if (error) {
      toast.error("Couldn't save that. Please try again.");
      setNotifications((prev) => applyPatch(prev, ids, reopenPatch()));
      return;
    }
    toast.success(ids.length === 1 ? (resolution === "handled" ? "Marked handled" : "Marked not needed") : `${ids.length} marked handled`, {
      action: { label: "Undo", onClick: () => reopen(ids) },
    });
  };

  const reopen = async (idOrIds: string | string[]) => {
    const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
    if (!userId || ids.length === 0) return;
    const before = notifications.filter((n) => ids.includes(n.id));
    setNotifications((prev) => applyPatch(prev, ids, reopenPatch()));
    const { error } = await (supabase.from("notifications") as any).update(reopenPatch()).eq("user_id", userId).in("id", ids);
    if (error) {
      toast.error("Couldn't reopen that. Please try again.");
      setNotifications((prev) => prev.map((n) => before.find((x) => x.id === n.id) || n));
    }
  };

  const markAsRead = async (id: string) => {
    await supabase.from("notifications").update({ read: true }).eq("id", id);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
  };

  const markAllRead = async (ids?: string[]) => {
    if (!userId) return;
    if (ids && ids.length === 0) return;
    let query = supabase
      .from("notifications")
      .update({ read: true })
      .eq("user_id", userId)
      .eq("read", false);
    if (ids) query = query.in("id", ids);
    await query;
    setNotifications((prev) =>
      prev.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n))
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-10 w-10 shrink-0 text-white hover:bg-white/20"
          onPointerEnter={(e) => { if (e.pointerType === "mouse") setOpen(true); }}
        >
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <Badge
              variant="destructive"
              className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center p-0 px-1 text-caption leading-none ring-2 ring-[var(--brand-bar)]"
            >
              {unreadCount > 99 ? "99+" : unreadCount}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        data-testid="notif-panel"
        className="w-[calc(100vw-1rem-env(safe-area-inset-left)-env(safe-area-inset-right))] max-w-[26rem] sm:w-96 p-0 overflow-hidden bg-popover"
        align="end"
        collisionPadding={8}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") setOpen(false); }}
      >
        <NotificationsList
          notifications={openList}
          handled={handledList}
          onResolve={resolve}
          onReopen={reopen}
          hideLeadsFilter={techOnly}
          role={roleRef.current}
          onMarkAsRead={markAsRead}
          onMarkAllRead={markAllRead}
          onClose={() => setOpen(false)}
        />
        {hearsSounds && <div className="border-t p-3"><SoundControls compact /></div>}
      </PopoverContent>
    </Popover>
  );
};

export default NotificationBell;
