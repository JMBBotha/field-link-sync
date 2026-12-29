import { useState } from "react";
import { Link2, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { PUBLISHED_APP_ORIGIN } from "@/lib/publicAppUrl";

/**
 * Office-only: copies this client's personal portal link so staff can share it themselves.
 * Nothing is sent to the client.
 */
export default function CopyPortalLinkItem({ customerId }: { customerId: string }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const copy = async () => {
    setBusy(true);
    const { data, error } = await (supabase as any).rpc("get_or_create_customer_token", { p_customer_id: customerId });
    setBusy(false);
    if (error || !data) return toast({ title: "Could not get the portal link", description: error?.message, variant: "destructive" });
    const url = `${PUBLISHED_APP_ORIGIN}/customer/${String(data)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Portal link copied", description: "Nothing was sent to the client. Share it yourself." });
    } catch {
      toast({ title: "Portal link", description: url });
    }
  };
  return (
    <DropdownMenuItem data-testid="menu-copy-portal-link" disabled={busy} onSelect={(e) => { e.preventDefault(); void copy(); }}>
      {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Link2 className="mr-2 h-4 w-4" />} Copy portal link
    </DropdownMenuItem>
  );
}
