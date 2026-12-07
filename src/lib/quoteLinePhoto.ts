import { supabase } from "@/integrations/supabase/client";

/** Store a photo on a custom / lump-sum quote line in the product-media bucket and save its public URL on the line. */
export async function uploadQuoteLineImage(lineId: string, companyId: string, file: File): Promise<string> {
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `mockups/${companyId}/line-${lineId}.${ext}`;
  const { error } = await supabase.storage.from("product-media").upload(path, file, { upsert: true, contentType: file.type || "image/jpeg" });
  if (error) throw error;
  const { data } = supabase.storage.from("product-media").getPublicUrl(path);
  const url = data.publicUrl;
  const { error: updateError } = await (supabase.from("quote_items") as any).update({ image_url: url }).eq("id", lineId);
  if (updateError) throw updateError;
  return url;
}
