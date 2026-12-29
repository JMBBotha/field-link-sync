/**
 * Mandy composer attachments: validate, convert HEIC/PDF, upload to the
 * private company folder, and sign for thumbnails. No base64 in localStorage.
 */
import imageCompression from "browser-image-compression";
import { supabase } from "@/integrations/supabase/client";
import {
  MANDY_ATTACHMENT_BUCKET,
  MANDY_MAX_FILE_BYTES,
  MANDY_MAX_FILES,
  MANDY_MAX_PDF_PAGES,
  MANDY_SIGNED_URL_SECONDS,
  attachmentLimitError,
  classifyAttachment,
  mandyAttachmentObjectPath,
  mandyAttachmentPathOk,
  type MandyAttachmentRef,
} from "../../../supabase/functions/_shared/mandyAttachments";

export {
  MANDY_ATTACHMENT_BUCKET,
  MANDY_MAX_FILE_BYTES,
  MANDY_MAX_FILES,
  MANDY_MAX_PDF_PAGES,
  attachmentLimitError,
  classifyAttachment,
  mandyAttachmentPathOk,
};
export type { MandyAttachmentRef };

export type PendingAttachment = MandyAttachmentRef & {
  previewUrl: string;
  file?: File;
};

const JPEG_QUALITY = 0.86;

function isHeic(file: File): boolean {
  const t = file.type.toLowerCase();
  const n = file.name.toLowerCase();
  return t.includes("heic") || t.includes("heif") || n.endsWith(".heic") || n.endsWith(".heif");
}

async function blobToJpeg(blob: Blob, maxSide = 1800): Promise<Blob> {
  if (typeof createImageBitmap !== "function") {
    const compressed = await imageCompression(blob as File, {
      maxSizeMB: 1.4,
      maxWidthOrHeight: maxSide,
      useWebWorker: true,
      fileType: "image/jpeg",
    });
    return compressed;
  }
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not read that photo.");
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
  if (!out) throw new Error("Could not convert that photo.");
  return out;
}

async function convertImage(file: File): Promise<Blob> {
  try {
    return await blobToJpeg(file);
  } catch (e) {
    if (isHeic(file)) throw new Error(`${file.name} is a HEIC photo this browser could not convert. Save it as JPEG and try again.`);
    throw e instanceof Error ? e : new Error("Could not read that photo.");
  }
}

async function pdfPages(file: File): Promise<{ pages: Blob[]; text: string }> {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages: Blob[] = [];
  const texts: string[] = [];
  const limit = Math.min(pdf.numPages, MANDY_MAX_PDF_PAGES);
  for (let n = 1; n <= limit; n++) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 1.4 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.84));
    if (blob) pages.push(blob);
    const tc = await page.getTextContent();
    const line = (tc.items as Array<{ str?: string }>).map((i) => i.str || "").join(" ").trim();
    if (line) texts.push(line);
  }
  return { pages, text: texts.join("\n").slice(0, 4000) };
}

export async function signedMandyUrl(path: string, seconds = MANDY_SIGNED_URL_SECONDS): Promise<string> {
  const { data, error } = await supabase.storage.from(MANDY_ATTACHMENT_BUCKET).createSignedUrl(path, seconds);
  if (error || !data?.signedUrl) return "";
  return data.signedUrl;
}

export function validateIncomingFiles(files: File[], already: number): { accepted: File[]; error: string | null } {
  if (already + files.length > MANDY_MAX_FILES) {
    return { accepted: [], error: `You can attach up to ${MANDY_MAX_FILES} files in one message.` };
  }
  const accepted: File[] = [];
  for (const file of files) {
    const err = attachmentLimitError(file);
    if (err) return { accepted: [], error: err };
    accepted.push(file);
  }
  return { accepted, error: null };
}

export async function prepareAndUploadAttachment(
  file: File,
  companyId: string,
  userId: string,
): Promise<PendingAttachment> {
  const kind = classifyAttachment(file.type, file.name);
  if (!kind) throw new Error(attachmentLimitError(file) || "That file type is not allowed.");
  const id = crypto.randomUUID();

  if (kind === "pdf") {
    const pdfPath = mandyAttachmentObjectPath(companyId, userId, id, "pdf");
    const up = await supabase.storage.from(MANDY_ATTACHMENT_BUCKET).upload(pdfPath, file, { contentType: "application/pdf", upsert: false });
    if (up.error) throw new Error(up.error.message);
    const { pages, text } = await pdfPages(file);
    const pagePaths: string[] = [];
    for (let i = 0; i < pages.length; i++) {
      const pagePath = `${companyId}/${userId}/${id}-p${i + 1}.jpg`;
      const pageUp = await supabase.storage.from(MANDY_ATTACHMENT_BUCKET).upload(pagePath, pages[i], { contentType: "image/jpeg", upsert: false });
      if (pageUp.error) throw new Error(pageUp.error.message);
      pagePaths.push(pagePath);
    }
    const previewPath = pagePaths[0];
    return {
      id,
      path: pdfPath,
      name: file.name.slice(0, 120),
      mime: "application/pdf",
      kind: "pdf",
      previewPath,
      pagePaths,
      pdfText: text || undefined,
      previewUrl: previewPath ? await signedMandyUrl(previewPath) : "",
    };
  }

  const jpeg = await convertImage(file);
  const path = mandyAttachmentObjectPath(companyId, userId, id, "jpg");
  const up = await supabase.storage.from(MANDY_ATTACHMENT_BUCKET).upload(path, jpeg, { contentType: "image/jpeg", upsert: false });
  if (up.error) throw new Error(up.error.message);
  return {
    id,
    path,
    name: file.name.slice(0, 120),
    mime: "image/jpeg",
    kind: "image",
    previewPath: path,
    previewUrl: await signedMandyUrl(path),
  };
}

export function refsOnly(list: PendingAttachment[]): MandyAttachmentRef[] {
  return list.map(({ previewUrl: _u, file: _f, ...ref }) => ref);
}

export function looksLikePlanRequest(text: string, attachments: MandyAttachmentRef[]): boolean {
  const t = text.toLowerCase();
  if (/\b(floor\s*plan|drawing|sketch|layout|design|markup|mark-up|boq)\b/.test(t)) return true;
  if (attachments.some((a) => a.kind === "pdf")) return true;
  return false;
}
