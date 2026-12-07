/**
 * Edge copy of src/lib/modelCode.ts. Supabase bundles only files under
 * supabase/functions, so this cannot import src/. Keep the two primaryModelCode
 * copies the same; src/test/edgeImportBoundary.test.ts checks they agree.
 */
/** Same rule as public.normalize_model_code(): upper, no spaces, drop -DUP<n> suffix. */
export function normalizeModelCode(code?: string | null): string | null {
  const s = String(code || "").toUpperCase().replace(/\s+/g, "").replace(/-DUP\d*$/, "");
  return s || null;
}

/** Region suffix such as /EU, /AF, /EA, /FA, /SA. Used only to find a photo; the quoted model number stays as written. */
export function baseModelCode(code?: string | null): string | null {
  const n = normalizeModelCode(code);
  if (!n) return null;
  return n.replace(/\/[A-Z]{2,3}$/, "") || n;
}

/**
 * First model of a combo. Phase notes and quantity notes in () or [] are not
 * part of the model, so "R32-MICAS-48 (1PH) + CST-…" and "MCI-36-FS(3PH)"
 * still resolve to a unit card and an image.
 */
export function primaryModelCode(code?: string | null): string | null {
  let first = String(code || "").split("+")[0].trim();
  // A code wrapped as a whole, e.g. "[AR70F12C1FW/FA]", still names that model.
  const wrapped = first.match(/^[([]\s*([^()[\]]+?)\s*[)\]]$/);
  if (wrapped) first = wrapped[1];
  // Phase and quantity notes sit in brackets beside the model: "(1PH)", "(3Ph)", "(X2)".
  const stripped = first.replace(/\([^)]*\)/g, " ").replace(/\[[^\]]*\]/g, " ");
  return normalizeModelCode(stripped);
}
