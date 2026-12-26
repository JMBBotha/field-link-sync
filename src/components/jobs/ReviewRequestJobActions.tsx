import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { useCompanyReviewSettings } from "@/hooks/useCompanyReviewSettings";
import ReviewRequestPanel from "@/components/jobs/ReviewRequestPanel";

type JobLike = {
  id: string;
  status?: string | null;
  review_requested_at?: string | null;
  customers?: { name?: string | null; first_name?: string | null; email?: string | null; phone?: string | null } | null;
};

/** Live wrapper: loads this company's review link and sends through send_job_review_request. */
export default function ReviewRequestJobActions({ job, compact }: { job: JobLike; compact?: boolean }) {
  const qc = useQueryClient();
  const { data } = useCompanyReviewSettings();
  const [sending, setSending] = useState(false);
  const [stamped, setStamped] = useState<string | null>(job.review_requested_at ?? null);
  const customer = Array.isArray(job.customers) ? job.customers[0] : job.customers;

  const send = async (): Promise<void> => {
    setSending(true);
    const { data: result, error } = await (supabase.rpc as any)("send_job_review_request", { p_job_id: job.id, p_mode: "send" });
    setSending(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    const at = result?.review_requested_at || new Date().toISOString();
    setStamped(at);
    toast.success(result?.emailed ? `Review request emailed to ${result.to}` : "Review request saved. Copy the message for SMS.");
    ["job-detail", "jobs-calm", "jobs-calm-unassigned"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  };

  return (
    <ReviewRequestPanel
      compact={compact}
      status={job.status}
      googleReviewUrl={data?.googleReviewUrl}
      companyName={data?.companyName}
      customerName={customer?.name}
      customerFirstName={customer?.first_name}
      contact={{ email: customer?.email, phone: customer?.phone }}
      reviewRequestedAt={stamped || job.review_requested_at}
      sending={sending}
      onSend={send}
    />
  );
}
