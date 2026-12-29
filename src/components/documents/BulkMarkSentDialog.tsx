import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SENT_CHANNELS } from "@/components/documents/MarkSentManually";
import { markSentDialogCopy } from "@/lib/bulkMarkSent";

/** Same question on admin Home and the quotes list. The channel is only a label, same as one quote. */
export function BulkMarkSentDialog({
  open,
  onOpenChange,
  markCount,
  already,
  other,
  channel,
  onChannel,
  busy,
  onConfirm,
  testId = "bulk-mark-dialog",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  markCount: number;
  already: number;
  other: number;
  channel: string;
  onChannel: (channel: string) => void;
  busy?: boolean;
  onConfirm: () => void;
  testId?: string;
}) {
  const copy = markSentDialogCopy(markCount, already, other);
  const nothing = markCount <= 0;
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <DialogContent className="sm:max-w-md" data-testid={testId}>
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.body}</DialogDescription>
        </DialogHeader>
        {!nothing && (
          <div className="space-y-2">
            <div className="text-sm font-medium">How was it sent?</div>
            <div className="flex flex-wrap gap-2">
              {SENT_CHANNELS.map((item) => (
                <Button key={item.k} type="button" size="sm" className="min-h-11" variant={channel === item.k ? "default" : "outline"} onClick={() => onChannel(item.k)}>{item.label}</Button>
              ))}
            </div>
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => onOpenChange(false)}>{nothing ? "Close" : "Cancel"}</Button>
          {!nothing && (
            <Button type="button" className="min-h-11 bg-[#C2410C] text-white hover:bg-[#9a3412]" disabled={busy} data-testid="bulk-mark-confirm" onClick={onConfirm}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Mark {markCount} sent
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
