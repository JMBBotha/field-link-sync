/**
 * Shared limits that keep every interactive Field Lynk map inside South Africa
 * (Johan, 19 Dec 2026: "lock the map so that it shows South Africa only").
 *
 * Bounds are [south-west, north-east] as [lng, lat] and cover all nine provinces
 * with a small margin past the coast and borders, so national jobs are included.
 */
export const SOUTH_AFRICA_MAX_BOUNDS: [[number, number], [number, number]] = [
  [16.0, -35.5],
  [33.5, -21.5],
];

/** Furthest the user can zoom out (Mapbox raises this on wide screens so the bounds always fill the view). */
export const SOUTH_AFRICA_MIN_ZOOM = 4.5;

/** Spread into every `new mapboxgl.Map({...})` call. */
export const SOUTH_AFRICA_MAP_LIMITS = {
  maxBounds: SOUTH_AFRICA_MAX_BOUNDS,
  minZoom: SOUTH_AFRICA_MIN_ZOOM,
  renderWorldCopies: false,
} as const;

/** True when [lng, lat] lies inside the locked South Africa bounds. */
export function isInsideSouthAfricaBounds(lng: number, lat: number): boolean {
  const [[west, south], [east, north]] = SOUTH_AFRICA_MAX_BOUNDS;
  return (
    Number.isFinite(lng) && Number.isFinite(lat) &&
    lng >= west && lng <= east && lat >= south && lat <= north
  );
}

/**
 * Returns a map centre that is safe to start a bounds-locked map on.
 * A missing/invalid or outside-SA centre falls back to `fallback` (default: centre of SA),
 * so a bad coordinate can never push the starting view outside the lock.
 */
export function clampCenterToSouthAfrica(
  center: [number, number] | null | undefined,
  fallback: [number, number] = [24.75, -28.5],
): [number, number] {
  if (center && isInsideSouthAfricaBounds(center[0], center[1])) return center;
  return fallback;
}
