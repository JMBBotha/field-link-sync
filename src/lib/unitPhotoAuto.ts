import { supabase } from "@/integrations/supabase/client";
import type { FindUnitPhotoResult } from "@/lib/unitPhotoSource";

const asked = new Set<string>();

/**
 * Background photo lookup for units on a quote (Johan 6 Dec 2026). Fire and forget: a unit with no photo, or with a
 * "not sure" photo that has not been checked for 30 days, is looked up by the find-unit-photo function, which cuts the
 * photo out and attaches it. Never awaited by the quote, never throws, and each model is asked about once per page visit.
 * The server decides again whether a lookup is due, so asking twice is harmless.
 */
export async function autoFindUnitPhotos(modelKeys: string[]): Promise<FindUnitPhotoResult[]> {
  const todo = [...new Set(modelKeys)].filter((k) => k && !asked.has(k));
  todo.forEach((k) => asked.add(k));
  const out: FindUnitPhotoResult[] = [];
  for (let i = 0; i < todo.length; i += 3) {
    try {
      const { data } = await supabase.functions.invoke("find-unit-photo", { body: { action: "auto", model_keys: todo.slice(i, i + 3) } });
      out.push(...(((data as { results?: FindUnitPhotoResult[] } | null)?.results) || []));
    } catch { /* the quote does not depend on it */ }
  }
  return out;
}
