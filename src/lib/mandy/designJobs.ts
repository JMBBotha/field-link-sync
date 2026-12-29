/**
 * Persist and poll design-desk jobs. Mandy hands off; the designer works
 * in the background so the chat can stay open or close.
 */
import { supabase } from "@/integrations/supabase/client";
import type { MandyAttachmentRef } from "./attachments";
import { signedMandyUrl } from "./attachments";
import { DESIGN_STATUS_LABEL, type DesignStatus } from "../../../supabase/functions/_shared/mandyDesigner";
import { nextRevisionLabel, roomScheduleLines, type DesignLayout } from "../../../supabase/functions/_shared/mandyDrawing";

export type DesignRevision = {
  revision: string;
  layout: DesignLayout;
  svg_path?: string;
  png_path?: string;
  pdf_path?: string;
  schedule: string[];
  questions: string[];
  created_at: string;
};

export type DesignJob = {
  id: string;
  company_id: string;
  user_id: string;
  status: DesignStatus;
  brief: string;
  client_name: string | null;
  inputs: { attachments?: MandyAttachmentRef[]; change?: string | null };
  revisions: DesignRevision[];
  current_revision: string | null;
  questions: string[];
  error: string | null;
  announced_at: string | null;
  updated_at: string;
};

export function statusLabel(status: string): string {
  return DESIGN_STATUS_LABEL[status as DesignStatus] || status;
}

export async function createDesignJob(opts: {
  companyId: string;
  userId: string;
  brief: string;
  clientName?: string | null;
  attachments: MandyAttachmentRef[];
  change?: string | null;
  existingId?: string | null;
}): Promise<DesignJob> {
  if (opts.existingId) {
    const { data, error } = await (supabase.from("mandy_design_jobs" as any) as any)
      .update({
        status: "received",
        brief: opts.brief,
        inputs: { attachments: opts.attachments, change: opts.change ?? null },
        announced_at: null,
        error: null,
      })
      .eq("id", opts.existingId)
      .select("*")
      .maybeSingle();
    if (error || !data) throw new Error(error?.message || "Could not send the changes to the designer.");
    return data as DesignJob;
  }
  const { data, error } = await (supabase.from("mandy_design_jobs" as any) as any)
    .insert({
      company_id: opts.companyId,
      user_id: opts.userId,
      status: "received",
      brief: opts.brief,
      client_name: opts.clientName ?? null,
      inputs: { attachments: opts.attachments, change: opts.change ?? null },
    })
    .select("*")
    .maybeSingle();
  if (error || !data) throw new Error(error?.message || "Could not send this to the designer.");
  return data as DesignJob;
}

export async function startDesignJob(jobId: string, change?: string | null): Promise<void> {
  void supabase.functions.invoke("mandy-designer", { body: { job_id: jobId, change: change ?? null } });
}

export async function loadDesignJob(jobId: string): Promise<DesignJob | null> {
  const { data } = await (supabase.from("mandy_design_jobs" as any) as any).select("*").eq("id", jobId).maybeSingle();
  return (data as DesignJob) || null;
}

export async function listOpenDesignJobs(): Promise<DesignJob[]> {
  const { data } = await (supabase.from("mandy_design_jobs" as any) as any)
    .select("*")
    .in("status", ["received", "reading", "sizing", "drawing", "checking", "ready"])
    .order("updated_at", { ascending: false })
    .limit(8);
  return (data || []) as DesignJob[];
}

export async function markDesignAnnounced(jobId: string): Promise<void> {
  await (supabase.from("mandy_design_jobs" as any) as any).update({ announced_at: new Date().toISOString() }).eq("id", jobId);
}

export function latestRevision(job: DesignJob): DesignRevision | null {
  return job.revisions?.length ? job.revisions[job.revisions.length - 1] : null;
}

export function nextRevFor(job: DesignJob | null): string {
  return nextRevisionLabel((job?.revisions || []).map((r) => r.revision));
}

export async function revisionPreviewUrl(rev: DesignRevision | null): Promise<string> {
  if (!rev) return "";
  if (rev.png_path) return signedMandyUrl(rev.png_path);
  if (rev.svg_path) return signedMandyUrl(rev.svg_path);
  return "";
}

export { roomScheduleLines };
