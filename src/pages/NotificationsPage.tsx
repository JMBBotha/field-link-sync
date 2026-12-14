import NotificationsList, { type NotifRole } from "@/components/notifications/NotificationsList";
import { useBellNotifications } from "@/components/notifications/useBellNotifications";
import { useSalesRep } from "@/hooks/useSalesRep";

/** Full notifications page (Johan 14 Dec 2026): the same grouped sections as the bell, with more room. */
const NotificationsPage = ({ role }: { role: NotifRole }) => {
  const { open, handled, resolve, reopen, markAsRead, markAllRead } = useBellNotifications();
  return (
    <div className="mx-auto w-full max-w-2xl p-2 sm:p-4" data-testid="notifications-page">
      <div className="overflow-hidden rounded-xl border bg-popover shadow-sm">
        <NotificationsList
          fullPage
          notifications={open}
          handled={handled}
          role={role}
          onResolve={resolve}
          onReopen={reopen}
          onMarkAsRead={markAsRead}
          onMarkAllRead={markAllRead}
          onClose={() => {}}
        />
      </div>
    </div>
  );
};

export const AdminNotificationsPage = () => {
  const { isSalesRep } = useSalesRep();
  return <NotificationsPage role={isSalesRep ? "sales" : "admin"} />;
};
export const FieldNotificationsPage = () => <NotificationsPage role="tech" />;
export default NotificationsPage;
