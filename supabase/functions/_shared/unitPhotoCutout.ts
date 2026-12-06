import { Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import { borderIsClear, cutoutRgba, type CutoutResult } from "./unitPhotoCutoutCore.ts";

/** Longest side of a stored cut-out. Big enough for the PDF at 2x, small enough to load fast on a phone. */
export const MAX_CUTOUT_SIDE = 900;
const MAX_INPUT_SIDE = 1400;

export type CutoutOutcome =
  | { ok: true; png: Uint8Array; width: number; height: number; method: "already_transparent" | "background_removed" }
  | { ok: false; reason: string };

/** Decodes a PNG or JPEG, cuts the background out, trims, pads, caps the size and encodes a transparent PNG. */
export async function cutOutPhoto(bytes: Uint8Array): Promise<CutoutOutcome> {
  let img: Image;
  try {
    img = (await Image.decode(bytes)) as Image;
  } catch {
    return { ok: false, reason: "image_not_decodable" };
  }
  // Very large photos are shrunk first so the work stays quick.
  const side = Math.max(img.width, img.height);
  if (side > MAX_INPUT_SIDE) img.resize(Math.round((img.width * MAX_INPUT_SIDE) / side), Math.round((img.height * MAX_INPUT_SIDE) / side));
  const res: CutoutResult = cutoutRgba(img.bitmap, img.width, img.height);
  if (!res.ok) return { ok: false, reason: res.reason };
  if (!borderIsClear(res.rgba, res.width, res.height)) return { ok: false, reason: "background_left_over" };
  const out = new Image(res.width, res.height);
  out.bitmap.set(res.rgba);
  const longest = Math.max(res.width, res.height);
  if (longest > MAX_CUTOUT_SIDE) {
    const k = MAX_CUTOUT_SIDE / longest;
    out.resize(Math.round(res.width * k), Math.round(res.height * k));
  }
  return { ok: true, png: await out.encode(3), width: out.width, height: out.height, method: res.method };
}
