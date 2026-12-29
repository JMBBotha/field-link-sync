/**
 * Turn a design-desk SVG into a PNG and a PDF the chat card can download.
 * The overlay is drawn from the stored layout; the original plan stays intact.
 */
import { jsPDF } from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { MANDY_ATTACHMENT_BUCKET, mandyAttachmentObjectPath } from "../../../supabase/functions/_shared/mandyAttachments";
import { signedMandyUrl } from "./attachments";

export async function svgUrlToPngBlob(svgUrl: string): Promise<Blob> {
  const res = await fetch(svgUrl);
  const svg = await res.text();
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not open the drawing."));
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 1000;
    canvas.height = 1000;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not draw the layout.");
    ctx.fillStyle = "#f7f4ee";
    ctx.fillRect(0, 0, 1000, 1000);
    ctx.drawImage(img, 0, 0, 1000, 1000);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("Could not make the drawing image.");
    return png;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function pngToPdfBlob(png: Blob, title: string): Promise<Blob> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(png);
  });
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  doc.setFontSize(11);
  doc.text(title.slice(0, 80), 36, 32);
  doc.addImage(dataUrl, "PNG", 28, 44, 540, 540);
  return doc.output("blob");
}

export async function storeDrawingRasters(opts: {
  companyId: string;
  userId: string;
  svgPath: string;
  title: string;
}): Promise<{ pngPath: string; pdfPath: string; pngUrl: string }> {
  const svgUrl = await signedMandyUrl(opts.svgPath);
  const png = await svgUrlToPngBlob(svgUrl);
  const pdf = await pngToPdfBlob(png, opts.title);
  const pngPath = mandyAttachmentObjectPath(opts.companyId, opts.userId, crypto.randomUUID(), "png");
  const pdfPath = mandyAttachmentObjectPath(opts.companyId, opts.userId, crypto.randomUUID(), "pdf");
  const pngUp = await supabase.storage.from(MANDY_ATTACHMENT_BUCKET).upload(pngPath, png, { contentType: "image/png", upsert: false });
  if (pngUp.error) throw new Error(pngUp.error.message);
  const pdfUp = await supabase.storage.from(MANDY_ATTACHMENT_BUCKET).upload(pdfPath, pdf, { contentType: "application/pdf", upsert: false });
  if (pdfUp.error) throw new Error(pdfUp.error.message);
  return { pngPath, pdfPath, pngUrl: await signedMandyUrl(pngPath) };
}
