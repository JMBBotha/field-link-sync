/**
 * Deterministic HVAC drawing layout. The design desk returns normalised
 * boxes and points; this module turns them into SVG. No image-generation model.
 */

export type NormBox = { x: number; y: number; w: number; h: number };
export type NormPoint = { x: number; y: number };

export type DesignRoom = {
  name: string;
  width_m?: number | null;
  depth_m?: number | null;
  floor_m2?: number | null;
  box?: NormBox | null;
  indoor?: { size: string; x: number; y: number; wall?: string | null } | null;
  confidence?: string | null;
  catalog_name?: string | null;
  catalog_price?: number | null;
  btu?: number | null;
  note?: string | null;
};

export type DesignRoute = {
  kind: "pipe" | "drain";
  points: NormPoint[];
};

export type DesignLayout = {
  mode: "overlay" | "schematic";
  client?: string | null;
  brand?: string | null;
  revision: string;
  rooms: DesignRoom[];
  outdoor?: { x: number; y: number; label?: string | null } | null;
  routes?: DesignRoute[];
  questions?: string[];
};

const clamp01 = (n: unknown, fallback = 0) => {
  const v = typeof n === "number" ? n : Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(1, v));
};

export function revisionLetter(index: number): string {
  const n = Math.max(0, Math.floor(index));
  let out = "";
  let x = n;
  do {
    out = String.fromCharCode(65 + (x % 26)) + out;
    x = Math.floor(x / 26) - 1;
  } while (x >= 0);
  return `Rev ${out}`;
}

export function nextRevisionLabel(existing: string[]): string {
  return revisionLetter(existing.length);
}

function boxOf(raw: unknown): NormBox | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const w = clamp01(b.w, 0);
  const h = clamp01(b.h, 0);
  if (w < 0.02 || h < 0.02) return null;
  return { x: clamp01(b.x), y: clamp01(b.y), w, h };
}

export function parseDesignLayout(raw: unknown, revision: string): DesignLayout {
  const src = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const roomsIn = Array.isArray(src.rooms) ? src.rooms : [];
  const rooms: DesignRoom[] = roomsIn.slice(0, 16).map((row, i) => {
    const r = row && typeof row === "object" ? row as Record<string, unknown> : {};
    const indoorRaw = r.indoor && typeof r.indoor === "object" ? r.indoor as Record<string, unknown> : null;
    const width = Number(r.width_m);
    const depth = Number(r.depth_m);
    const floor = Number(r.floor_m2);
    return {
      name: String(r.name || `Room ${i + 1}`).slice(0, 40),
      width_m: Number.isFinite(width) && width > 0 ? Math.round(width * 10) / 10 : null,
      depth_m: Number.isFinite(depth) && depth > 0 ? Math.round(depth * 10) / 10 : null,
      floor_m2: Number.isFinite(floor) && floor > 0 ? Math.round(floor * 10) / 10 : null,
      box: boxOf(r.box),
      indoor: indoorRaw ? {
        size: String(indoorRaw.size || "").slice(0, 12) || "unit",
        x: clamp01(indoorRaw.x, 0.5),
        y: clamp01(indoorRaw.y, 0.5),
        wall: indoorRaw.wall ? String(indoorRaw.wall).slice(0, 24) : null,
      } : null,
      confidence: r.confidence ? String(r.confidence).slice(0, 40) : null,
      catalog_name: r.catalog_name ? String(r.catalog_name).slice(0, 80) : null,
      catalog_price: Number.isFinite(Number(r.catalog_price)) ? Number(r.catalog_price) : null,
      btu: Number.isFinite(Number(r.btu)) ? Number(r.btu) : null,
      note: r.note ? String(r.note).slice(0, 160) : null,
    };
  });
  const outdoorRaw = src.outdoor && typeof src.outdoor === "object" ? src.outdoor as Record<string, unknown> : null;
  const routesIn = Array.isArray(src.routes) ? src.routes : [];
  const routes: DesignRoute[] = routesIn.slice(0, 24).map((row) => {
    const r = row && typeof row === "object" ? row as Record<string, unknown> : {};
    const pts = Array.isArray(r.points) ? r.points : [];
    return {
      kind: r.kind === "drain" ? "drain" as const : "pipe" as const,
      points: pts.slice(0, 12).map((p) => {
        const pt = p && typeof p === "object" ? p as Record<string, unknown> : {};
        return { x: clamp01(pt.x), y: clamp01(pt.y) };
      }),
    };
  }).filter((r) => r.points.length >= 2);
  const questions = Array.isArray(src.questions)
    ? src.questions.map((q) => String(q).slice(0, 160)).filter(Boolean).slice(0, 4)
    : [];
  return {
    mode: src.mode === "overlay" ? "overlay" : "schematic",
    client: src.client ? String(src.client).slice(0, 80) : null,
    brand: src.brand ? String(src.brand).slice(0, 80) : "0800-BE-COOL",
    revision,
    rooms,
    outdoor: outdoorRaw ? { x: clamp01(outdoorRaw.x, 0.9), y: clamp01(outdoorRaw.y, 0.9), label: outdoorRaw.label ? String(outdoorRaw.label).slice(0, 24) : "Outdoor" } : null,
    routes,
    questions,
  };
}

/** Place rooms in a row-major grid when the brief has sizes but no plan boxes. */
export function layoutSchematicRooms(rooms: DesignRoom[]): DesignRoom[] {
  const sized = rooms.map((r) => {
    const w = r.width_m && r.width_m > 0 ? r.width_m : (r.floor_m2 ? Math.sqrt(r.floor_m2) : 4);
    const d = r.depth_m && r.depth_m > 0 ? r.depth_m : (r.floor_m2 && w ? r.floor_m2 / w : 3.5);
    return { ...r, width_m: Math.round(w * 10) / 10, depth_m: Math.round(d * 10) / 10, floor_m2: r.floor_m2 ?? Math.round(w * d * 10) / 10 };
  });
  const cols = Math.max(1, Math.ceil(Math.sqrt(sized.length || 1)));
  const gap = 0.03;
  const cellW = (0.92 - gap * (cols - 1)) / cols;
  const rows = Math.ceil(sized.length / cols) || 1;
  const cellH = (0.62 - gap * (rows - 1)) / rows;
  return sized.map((room, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const box = room.box ?? { x: 0.04 + col * (cellW + gap), y: 0.08 + row * (cellH + gap), w: cellW, h: cellH };
    const indoor = room.indoor ?? { size: room.btu ? `${Math.round(room.btu / 1000)}k` : "unit", x: box.x + box.w * 0.5, y: box.y + 0.04, wall: "north" };
    return { ...room, box, indoor };
  });
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function px(n: number, size: number) {
  return Math.round(n * size);
}

/** SVG overlay or schematic. view is 1000×1000; the plan image sits underneath in overlay mode. */
export function renderDesignSvg(layout: DesignLayout, opts?: { planHref?: string | null }): string {
  const W = 1000;
  const H = 1000;
  const rooms = layout.mode === "schematic" ? layoutSchematicRooms(layout.rooms) : layout.rooms;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  parts.push(`<rect width="${W}" height="${H}" fill="#f7f4ee"/>`);
  if (layout.mode === "overlay" && opts?.planHref) {
    parts.push(`<image href="${esc(opts.planHref)}" x="0" y="0" width="${W}" height="760" preserveAspectRatio="xMidYMid meet"/>`);
  }
  for (const room of rooms) {
    if (!room.box) {
      if (room.indoor) {
        const ix = px(room.indoor.x, W);
        const iy = px(room.indoor.y, 760);
        parts.push(`<rect x="${ix - 28}" y="${iy - 12}" width="56" height="24" rx="4" fill="#3D9BEB" stroke="#0f3d5c" stroke-width="2"/>`);
        parts.push(`<text x="${ix}" y="${iy + 5}" text-anchor="middle" font-family="Arial, sans-serif" font-size="14" font-weight="700" fill="#fff">${esc(room.indoor.size)}</text>`);
      }
      continue;
    }
    const x = px(room.box.x, W);
    const y = px(room.box.y, 760);
    const w = px(room.box.w, W);
    const h = px(room.box.h, 760);
    if (layout.mode === "schematic") {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="#1e3a4c" stroke-width="3"/>`);
    }
    const dim = room.width_m && room.depth_m ? `${room.width_m} × ${room.depth_m} m` : (room.floor_m2 ? `${room.floor_m2} m²` : "");
    parts.push(`<text x="${x + 8}" y="${y + 22}" font-family="Arial, sans-serif" font-size="18" fill="#1e3a4c">${esc(room.name)}${dim ? ` · ${esc(dim)}` : ""}</text>`);
    if (room.indoor) {
      const ix = px(room.indoor.x, W);
      const iy = px(room.indoor.y, 760);
      parts.push(`<rect x="${ix - 28}" y="${iy - 12}" width="56" height="24" rx="4" fill="#3D9BEB" stroke="#0f3d5c" stroke-width="2"/>`);
      parts.push(`<text x="${ix}" y="${iy + 5}" text-anchor="middle" font-family="Arial, sans-serif" font-size="14" font-weight="700" fill="#fff">${esc(room.indoor.size)}</text>`);
    }
  }
  for (const route of layout.routes || []) {
    const d = route.points.map((p, i) => `${i ? "L" : "M"}${px(p.x, W)},${px(p.y, 760)}`).join(" ");
    const color = route.kind === "drain" ? "#0f766e" : "#C2410C";
    parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round"/>`);
  }
  if (layout.outdoor) {
    const ox = px(layout.outdoor.x, W);
    const oy = px(layout.outdoor.y, 760);
    parts.push(`<rect x="${ox - 22}" y="${oy - 22}" width="44" height="44" fill="#1e3a4c"/>`);
    parts.push(`<text x="${ox}" y="${oy + 36}" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#1e3a4c">${esc(layout.outdoor.label || "Outdoor")}</text>`);
  }
  parts.push(`<rect x="0" y="780" width="${W}" height="220" fill="#1e3a4c"/>`);
  parts.push(`<text x="24" y="812" font-family="Arial, sans-serif" font-size="22" font-weight="700" fill="#fff">${esc(layout.brand || "0800-BE-COOL")} · design desk</text>`);
  parts.push(`<text x="24" y="840" font-family="Arial, sans-serif" font-size="16" fill="#dbeafe">${esc(layout.client || "Client not named")} · ${esc(layout.revision)}</text>`);
  parts.push(`<text x="24" y="868" font-family="Arial, sans-serif" font-size="14" fill="#fff">Legend: blue = indoor unit · dark square = outdoor · orange = pipe · teal = drain</text>`);
  const schedule = rooms.map((r) => `${r.name}: ${r.indoor?.size || "—"}`).join("   ");
  parts.push(`<text x="24" y="900" font-family="Arial, sans-serif" font-size="14" fill="#fff">${esc(schedule.slice(0, 140) || "No rooms yet")}</text>`);
  parts.push(`<text x="24" y="968" font-family="Arial, sans-serif" font-size="12" fill="#93c5fd">Drawn by the design desk from the brief. Not a site survey.</text>`);
  parts.push(`</svg>`);
  return parts.join("");
}

export function roomScheduleLines(layout: DesignLayout): string[] {
  return layout.rooms.map((r) => {
    const size = r.indoor?.size || (r.btu ? `${Math.round(r.btu / 1000)}k` : "size TBC");
    const area = r.floor_m2 ? `${r.floor_m2} m²` : (r.width_m && r.depth_m ? `${r.width_m}×${r.depth_m} m` : "size unread");
    const cat = r.catalog_name ? ` · ${r.catalog_name}` : "";
    const price = r.catalog_price != null ? ` · R${Number(r.catalog_price).toFixed(2)} from the price list` : "";
    const conf = r.confidence ? ` · ${r.confidence}` : "";
    return `${r.name}: ${area}, ${size}${cat}${price}${conf}`;
  });
}
