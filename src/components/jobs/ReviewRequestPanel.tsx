import { useMemo, useState } from "react";
import { Copy, Send } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  alreadyRequested,
  canOfferReviewRequest,
  formatReviewRequestedAt,
  reviewRequestBody,
  type ReviewContact,
} from "@/lib/reviewRequest";

export type ReviewRequestPanelProps = {
  status?: string | null;
  googleReviewUrl?: string | null;
  companyName?: string | null;
  customerName?: string | null;
  customerFirstName?: string | null;
  contact?: ReviewContact | null;
  reviewRequestedAt?: string | null;
  sending?: boolean;
  compact?: boolean;
  onSend?: () => void | Promise<void>;
};

/** Completed-job review request: 1-tap send, copyable preview, then a once-only Review requested badge. */
export default function ReviewRequestPanel({
  status, googleReviewUrl, companyName, customerName, customerFirstName, contact,
  reviewRequestedAt, sending, compact, onSend,
}: ReviewRequestPanelProps) {
  const [copied, setCopied] = useState(false);
  const requested = alreadyRequested(reviewRequestedAt);
  const canSend = canOfferReviewRequest({ status, googleReviewUrl, contact, reviewRequestedAt });
  const body = useMemo(() => reviewRequestBody({
    customerFirstName, customerName, companyName, googleReviewUrl,
  }), [customerFirstName, customerName, companyName, googleReviewUrl]);

  if (!requested && !canSend) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      toast.success("Message copied");
    } catch {
      toast.error("Could not copy the message");
    }
  };

  return (
    <div
      className={cn(
        "rounded-2xl border border-sky-100 bg-white/90 p-3 shadow-[0_6px_18px_rgba(15,42,68,0.08)] dark:border-white/10 dark:bg-[#1B2836]",
        compact ? "mt-3" : "",
      )}
      data-testid="review-request-panel"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {requested ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="review-requested-badge">
          <Badge className="rounded-lg bg-emerald-50 px-2.5 py-1 text-caption font-semibold text-emerald-800 hover:bg-emerald-50 dark:bg-emerald-500/15 dark:text-emerald-300">
            Review requested
          </Badge>
          <span className="text-caption text-slate-600 dark:text-slate-300">{formatReviewRequestedAt(reviewRequestedAt!)}</span>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              className="min-h-11 bg-[#C2410C] text-white hover:bg-[#9A3412]"
              disabled={sending}
              onClick={() => void onSend?.()}
              data-testid="send-review-request"
            >
              <Send className="h-4 w-4" />
              {sending ? "Sending…" : "Send Review Request"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => void copy()}
              data-testid="copy-review-message"
            >
              <Copy className="h-4 w-4" />
              {copied ? "Copied" : "Copy message"}
            </Button>
          </div>
          <div>
            <p className="mb-1 text-caption font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Message preview</p>
            <pre
              className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3 text-caption leading-relaxed text-slate-800 dark:bg-white/5 dark:text-slate-100"
              data-testid="review-message-preview"
            >{body}</pre>
            <p className="mt-1 text-caption text-slate-500 dark:text-slate-400">
              Email goes out when an address is on file. Copy the same text for a phone SMS.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
