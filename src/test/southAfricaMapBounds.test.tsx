import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  SOUTH_AFRICA_MAX_BOUNDS,
  SOUTH_AFRICA_MIN_ZOOM,
  SOUTH_AFRICA_MAP_LIMITS,
  isInsideSouthAfricaBounds,
  clampCenterToSouthAfrica,
} from "@/lib/southAfricaMapBounds";

const mapCtor = vi.fn();
vi.mock("mapbox-gl", () => {
  class Map {
    constructor(opts: unknown) { mapCtor(opts); }
    addControl() { return this; }
    on() { return this; }
    off() { return this; }
    once() { return this; }
    remove() {}
    resize() {}
    getCanvas() { return document.createElement("canvas"); }
    getContainer() { return document.createElement("div"); }
  }
  class Marker {
    setLngLat() { return this; }
    addTo() { return this; }
    remove() {}
    on() { return this; }
    getElement() { return document.createElement("div"); }
  }
  class NavigationControl {}
  class LngLatBounds { extend() { return this; } }
  const api = { Map, Marker, NavigationControl, LngLatBounds, accessToken: "" };
  return { default: api, ...api };
});

const CITIES: Record<string, [number, number]> = {
  "Cape Town (Western Cape)": [18.4241, -33.9249],
  "Johannesburg (Gauteng)": [28.0473, -26.2041],
  "Pretoria (Gauteng)": [28.2293, -25.7479],
  "Durban (KwaZulu-Natal)": [31.0218, -29.8587],
  "Gqeberha (Eastern Cape)": [25.6022, -33.9608],
  "Bloemfontein (Free State)": [26.1596, -29.0852],
  "Polokwane (Limpopo)": [29.4689, -23.9045],
  "Mbombela (Mpumalanga)": [30.9694, -25.4753],
  "Kimberley (Northern Cape)": [24.7499, -28.7282],
  "Upington (Northern Cape)": [21.2561, -28.4478],
  "Mahikeng (North West)": [25.6442, -25.8652],
};

const OUTSIDE: Record<string, [number, number]> = {
  London: [-0.1276, 51.5072],
  "New York": [-74.006, 40.7128],
  Cairo: [31.2357, 30.0444],
};

describe("South Africa map bounds", () => {
  it("covers major cities in all nine provinces", () => {
    for (const [name, [lng, lat]] of Object.entries(CITIES)) {
      expect(isInsideSouthAfricaBounds(lng, lat), name).toBe(true);
    }
  });

  it("excludes places outside South Africa", () => {
    for (const [name, [lng, lat]] of Object.entries(OUTSIDE)) {
      expect(isInsideSouthAfricaBounds(lng, lat), name).toBe(false);
    }
    expect(isInsideSouthAfricaBounds(NaN, -30)).toBe(false);
  });

  it("is ordered south-west to north-east and spans the whole country", () => {
    const [[w, s], [e, n]] = SOUTH_AFRICA_MAX_BOUNDS;
    expect(w).toBeLessThan(e);
    expect(s).toBeLessThan(n);
    expect(SOUTH_AFRICA_MAP_LIMITS.maxBounds).toBe(SOUTH_AFRICA_MAX_BOUNDS);
    expect(SOUTH_AFRICA_MAP_LIMITS.minZoom).toBe(SOUTH_AFRICA_MIN_ZOOM);
    expect(SOUTH_AFRICA_MAP_LIMITS.renderWorldCopies).toBe(false);
    expect(SOUTH_AFRICA_MIN_ZOOM).toBeGreaterThanOrEqual(4);
    expect(SOUTH_AFRICA_MIN_ZOOM).toBeLessThanOrEqual(5);
  });

  it("keeps a safe starting centre inside the bounds", () => {
    expect(clampCenterToSouthAfrica([18.4241, -33.9249])).toEqual([18.4241, -33.9249]);
    expect(clampCenterToSouthAfrica([-0.1276, 51.5072], [22.2922, -34.0522])).toEqual([22.2922, -34.0522]);
    expect(clampCenterToSouthAfrica(null)).toEqual([24.75, -28.5]);
    expect(clampCenterToSouthAfrica([NaN, NaN])).toEqual([24.75, -28.5]);
    expect(isInsideSouthAfricaBounds(...clampCenterToSouthAfrica(undefined))).toBe(true);
  });
});

function walk(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

describe("every interactive map is locked to South Africa", () => {
  const files = walk(join(process.cwd(), "src"));
  const withMaps = files.filter((f) => !f.endsWith("southAfricaMapBounds.ts")).filter((f) => /new\s+mapboxgl\.Map\s*\(/.test(readFileSync(f, "utf8")));

  it("finds the known map components", () => {
    const rel = withMaps.map((f) => f.slice(f.indexOf("/src/") + 1)).sort();
    expect(rel).toEqual([
      "src/components/LocationPicker.tsx",
      "src/components/MapView.tsx",
      "src/components/admin/JobsMapCard.tsx",
      "src/components/analytics/AnalyticsHeatMap.tsx",
      "src/components/map/LeadHeatmap.tsx",
      "src/pages/FieldAgent.tsx",
      "src/pages/admin/AdminDispatchPage.tsx",
    ]);
  });

  it("spreads the shared South Africa limits into every mapboxgl.Map constructor", () => {
    for (const f of withMaps) {
      const src = readFileSync(f, "utf8");
      const count = (src.match(/new\s+mapboxgl\.Map\s*\(/g) || []).length;
      const limited = (src.match(/\.\.\.SOUTH_AFRICA_MAP_LIMITS/g) || []).length;
      expect(limited, f).toBeGreaterThanOrEqual(count);
      expect(src, f).toMatch(/from ["']@\/lib\/southAfricaMapBounds["']/);
    }
  });
});

describe("LocationPicker map initialisation", () => {
  beforeEach(() => {
    mapCtor.mockClear();
    localStorage.setItem("mapbox_token", "pk.test-token");
  });

  it("passes maxBounds, minZoom and renderWorldCopies: false", async () => {
    const { default: LocationPicker } = await import("@/components/LocationPicker");
    render(<LocationPicker latitude={-33.9249} longitude={18.4241} onLocationChange={() => {}} />);
    await waitFor(() => expect(mapCtor).toHaveBeenCalled());
    const opts = mapCtor.mock.calls[0][0] as Record<string, unknown>;
    expect(opts.maxBounds).toEqual(SOUTH_AFRICA_MAX_BOUNDS);
    expect(opts.minZoom).toBe(SOUTH_AFRICA_MIN_ZOOM);
    expect(opts.renderWorldCopies).toBe(false);
    expect(opts.center).toEqual([18.4241, -33.9249]);
  });

  it("starts inside South Africa even if the saved pin is abroad", async () => {
    const { default: LocationPicker } = await import("@/components/LocationPicker");
    render(<LocationPicker latitude={51.5072} longitude={-0.1276} onLocationChange={() => {}} />);
    await waitFor(() => expect(mapCtor).toHaveBeenCalled());
    const opts = mapCtor.mock.calls[0][0] as Record<string, unknown>;
    expect(opts.center).toEqual([18.4241, -33.9249]);
    expect(opts.maxBounds).toEqual(SOUTH_AFRICA_MAX_BOUNDS);
  });
});
