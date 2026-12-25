import { useEffect, useState } from "react";
import { toast } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { markFollowUpDone } from "./notificationFollowUp";
import { applyPatch, reopenPatch, resolvePatch, splitOpenHandled } from "./notificationResolve";

export interface BellNotification {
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

const OPEN_LIMIT = 200;
const HANDLED_LIMIT = 100;

/** The signed-in user's open and handled bells, with mark / reopen / read. Used by the full notifications page. */
export function useBellNotifications() {
  const [notifications, setNotifications] = useState<BellNotification[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => { if (user) setUserId(user.id); else setLoading(false); });
  }, []);

  useEffect(() => {
    if (!userId) return;
    const load = async () => {
      const base = () => (supabase.from("notifications") as any).select("*").eq("user_id", userId);
      const [openRes, doneRes] = await Promise.all([
        base().is("resolved_at", null).order("created_at", { ascending: false }).limit(OPEN_LIMIT),
        base().not("resolved_at", "is", null).order("resolved_at", { ascending: false }).limit(HANDLED_LIMIT),
      ]);
      setNotifications([...((openRes.data as BellNotification[]) || []), ...((doneRes.data as BellNotification[]) || [])]);
      setLoading(false);
    };
    load();
    const channel = supabase
      .channel("user-notifications-page")
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, () => { load(); })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [userId]);

  const { open, handled } = splitOpenHandled(notifications);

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

  const markAsRead = async (id: string) => {
    await supabase.from("notifications").update({ read: true }).eq("id", id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const markAllRead = async (ids?: string[]) => {
    if (!userId || (ids && ids.length === 0)) return;
    let query = supabase.from("notifications").update({ read: true }).eq("user_id", userId).eq("read", false);
    if (ids) query = query.in("id", ids);
    await query;
    setNotifications((prev) => prev.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)));
  };

  return { open, handled, loading, resolve, reopen, markAsRead, markAllRead };
}
