/**
 * Mandy tools for chat photos and the design-desk handoff.
 * Writes return a Confirm card. The designer owns plan reading and drawings.
 */
import { supabase } from "@/integrations/supabase/client";
import type { MandyResult } from "./actions";
import { refsOnly, type PendingAttachment } from "./attachments";
import { createDesignJob, latestRevision, loadDesignJob, revisionPreviewUrl, startDesignJob, statusLabel, type DesignJob } from "./designJobs";
import { storeDrawingRasters } from "./drawingExport";
import { searchCompanyJobs, searchCompanyQuotes, spokenDocQuery } from "./documentLookup";
import { jobPhotoStoragePath } from "@/lib/jobPhotoPath";
import { quotePhotoFolder } from "@/lib/quotePhotos";
import type { MandyCard } from "./assistantUi";

type Ctx = {
  companyId: string | null;
  userId: string | null;
  pending: () => PendingAttachment[];
  conversationAttachments: () => PendingAttachment[];
  activeJobId: () => string | null;
  setActiveJobId: (id: string | null) => void;
};

async function copyBlob(path: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from("mandy-attachments").download(path);
  if (error || !data) throw new Error(error?.message || "Could not read that photo.");
  return data;
}

export function handoffCard(job: DesignJob, thumb?: string): MandyCard {
  return {
    kind: "design_handoff",
    id: job.id,
    title: "With the designer",
    subtitle: job.brief,
    status: statusLabel(job.status),
    designJobId: job.id,
    designStatus: job.status,
    previewUrl: thumb,
    lines: [job.client_name ? `Client: ${job.client_name}` : "No client named yet"],
  };
}

export async function drawingCard(job: DesignJob, companyId: string, userId: string): Promise<MandyCard> {
  const rev = latestRevision(job);
  let preview = await revisionPreviewUrl(rev);
  let pngPath = rev?.png_path;
  let pdfPath = rev?.pdf_path;
  if (rev?.svg_path && !rev.png_path) {
    try {
      const stored = await storeDrawingRasters({
        companyId,
        userId,
        svgPath: rev.svg_path,
        title: `${rev.revision} · ${job.client_name || "Design"}`,
      });
      pngPath = stored.pngPath;
      pdfPath = stored.pdfPath;
      preview = stored.pngUrl;
      const revisions = job.revisions.map((r, i) => i === job.revisions.length - 1 ? { ...r, png_path: pngPath, pdf_path: pdfPath } : r);
      await (supabase.from("mandy_design_jobs" as any) as any).update({ revisions }).eq("id", job.id);
    } catch { /* card can still show the SVG */ }
  }
  return {
    kind: "design_drawing",
    id: job.id,
    title: `The designer sent back ${rev?.revision || "a drawing"}`,
    subtitle: job.client_name || "Design desk",
    status: rev?.revision,
    designJobId: job.id,
    previewUrl: preview,
    pngPath,
    pdfPath,
    lines: [...(rev?.schedule || []), ...(rev?.questions || []).map((q) => `Question: ${q}`)],
    share: {
      kind: "draft",
      subject: `${rev?.revision || "Drawing"} from the design desk`,
      body: (rev?.schedule || []).join("\n"),
      emailReady: false,
      whatsappReady: false,
    },
  };
}

export function makeAttachmentHandlers(ctx: Ctx): Record<string, (args: Record<string, any>) => Promise<MandyResult>> {
  const files = () => {
    const pending = ctx.pending();
    return pending.length ? pending : ctx.conversationAttachments();
  };

  return {
    handoff_to_designer: async ({ brief, client }) => {
      if (!ctx.companyId || !ctx.userId) return { ok: false, message: "Not signed in." };
      const attachments = refsOnly(files());
      const text = String(brief || "").trim() || "Please design from the attached plan.";
      const job = await createDesignJob({
        companyId: ctx.companyId,
        userId: ctx.userId,
        brief: text,
        clientName: client ? String(client) : null,
        attachments,
      });
      ctx.setActiveJobId(job.id);
      startDesignJob(job.id);
      const thumb = files()[0]?.previewUrl;
      return {
        ok: true,
        message: "I've sent this to our designer, I'll let you know when it's back.",
        cards: [handoffCard(job, thumb)],
        data: { job_id: job.id, stay_in_chat: true },
      };
    },

    revise_design: async ({ change }) => {
      if (!ctx.companyId || !ctx.userId) return { ok: false, message: "Not signed in." };
      const id = ctx.activeJobId();
      if (!id) return { ok: false, message: "There isn't a design on this chat yet." };
      const current = await loadDesignJob(id);
      if (!current) return { ok: false, message: "That design job is no longer available." };
      const job = await createDesignJob({
        companyId: ctx.companyId,
        userId: ctx.userId,
        brief: current.brief,
        clientName: current.client_name,
        attachments: (current.inputs?.attachments || []) as any,
        change: String(change || ""),
        existingId: id,
      });
      startDesignJob(job.id, String(change || ""));
      return {
        ok: true,
        message: "Sending your changes back to the designer...",
        cards: [handoffCard(job, undefined)],
        data: { job_id: job.id, stay_in_chat: true },
      };
    },

    attach_chat_file: async ({ target, query }) => {
      const file = files()[0];
      if (!file) return { ok: false, message: "Attach a photo first." };
      const kind = target === "quote" || target === "client" ? target : "job";
      return {
        ok: true,
        message: `Awaiting confirmation to attach ${file.name} to that ${kind}.`,
        confirm: {
          summary: `Attach ${file.name} to this ${kind}?`,
          run: async () => {
            if (!ctx.companyId) return { ok: false, message: "No company on this login." };
            const blob = await copyBlob(file.previewPath || file.path);
            if (kind === "quote") {
              const spoken = spokenDocQuery(query);
              const quotes = spoken ? await searchCompanyQuotes(supabase, spoken, 5) : [];
              const quote = quotes[0] as { id?: string; quote_number?: string } | undefined;
              if (!quote?.id) return { ok: false, message: "Which quote should I attach it to?" };
              const folder = await quotePhotoFolder();
              const path = `${folder}/${quote.id}/${crypto.randomUUID()}.jpg`;
              const up = await supabase.storage.from("quote-photos").upload(path, blob, { contentType: "image/jpeg" });
              if (up.error) return { ok: false, message: up.error.message };
              const { error } = await supabase.from("quote_attachments").insert({ quote_id: quote.id, storage_path: path, filename: file.name, caption: "From Mandy" });
              if (error) return { ok: false, message: error.message };
              return { ok: true, message: `Attached to ${quote.quote_number || "the quote"}.` };
            }
            const spoken = spokenDocQuery(query);
            const jobs = spoken ? await searchCompanyJobs(supabase, spoken, 5, ctx.companyId) : [];
            const job = jobs[0] as { id?: string; title?: string; lead_id?: string | null } | undefined;
            if (!job?.lead_id) return { ok: false, message: kind === "client" ? "I need a job or quote for that client before I can attach the photo." : "Which job should I attach it to?" };
            const path = jobPhotoStoragePath(ctx.companyId, job.lead_id, `${crypto.randomUUID()}.jpg`);
            const up = await supabase.storage.from("job-photos").upload(path, blob, { contentType: "image/jpeg" });
            if (up.error) return { ok: false, message: up.error.message };
            const { error } = await (supabase.from("job_photos") as any).insert({
              lead_id: job.lead_id,
              company_id: ctx.companyId,
              storage_path: path,
              photo_type: "site",
              caption: "From Mandy",
              uploaded_by: ctx.userId,
            });
            if (error) return { ok: false, message: error.message };
            return { ok: true, message: `Attached to ${job.title || "the job"}.` };
          },
        },
      };
    },

    draft_expense: async ({ supplier, date, amount_incl, reference }) => {
      const amount = Number(amount_incl);
      if (!(amount > 0)) return { ok: false, message: "I need the amount from the receipt." };
      const file = files()[0];
      return {
        ok: true,
        message: "Awaiting confirmation to save that draft expense.",
        confirm: {
          summary: `Save a draft expense of R${amount.toFixed(2)}${supplier ? ` from ${supplier}` : ""}?`,
          run: async () => {
            if (!ctx.companyId) return { ok: false, message: "No company on this login." };
            let receipt: string | null = null;
            if (file) {
              const blob = await copyBlob(file.path.endsWith(".pdf") ? file.path : (file.previewPath || file.path));
              receipt = `${ctx.companyId}/expenses/${crypto.randomUUID()}.${file.kind === "pdf" ? "pdf" : "jpg"}`;
              const up = await supabase.storage.from("expense-receipts").upload(receipt, blob, { contentType: file.kind === "pdf" ? "application/pdf" : "image/jpeg" });
              if (up.error) return { ok: false, message: up.error.message };
            }
            const { error } = await (supabase.from("expenses" as any) as any).insert({
              company_id: ctx.companyId,
              supplier_name: supplier ? String(supplier) : null,
              expense_date: typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
              amount_incl: amount,
              reference: reference ? String(reference) : null,
              receipt_path: receipt,
              category: "materials",
              description: "Draft from Mandy",
            });
            if (error) return { ok: false, message: error.message };
            return { ok: true, message: "Draft expense saved." };
          },
        },
      };
    },
  };
}
