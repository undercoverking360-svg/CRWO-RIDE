import type { RateCard } from "./supabase";

export interface PlaceSuggestion {
  label: string;
  shortName: string;
  lat: number;
  lng: number;
}

export interface RouteEstimate {
  distanceKm: number;
  durationMin: number;
  source: "osrm" | "approx";
  routeCoords?: [number, number][];
}

interface PhotonFeature {
  geometry?: {
    coordinates?: [number, number];
  };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    suburb?: string;
    district?: string;
    city?: string;
    town?: string;
    village?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
}

function formatPhotonFeature(feature: PhotonFeature): PlaceSuggestion | null {
  const coords = feature.geometry?.coordinates;
  if (!coords || coords.length < 2) return null;

  const [lng, lat] = coords;
  if (typeof lat !== "number" || typeof lng !== "number") return null;

  const p = feature.properties ?? {};
  const streetLine = [p.housenumber, p.street].filter(Boolean).join(" ").trim();
  const primary = p.name || streetLine || p.suburb || p.city || p.town || "";
  const locality = [
    primary !== streetLine ? streetLine : "",
    p.suburb !== primary ? p.suburb : "",
    p.district && p.district !== p.suburb ? p.district : "",
    p.city || p.town || p.village || p.county || "",
    p.state || "",
  ]
    .filter(Boolean)
    .filter((item, idx, arr) => arr.indexOf(item) === idx)
    .slice(0, 3)
    .join(", ");

  const label = [primary, locality].filter(Boolean).join(", ") || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  const shortName = primary || label.split(",")[0] || "Pinned Location";

  return {
    label,
    shortName,
    lat,
    lng,
  };
}

/**
 * OpenStreetMap Photon autocomplete search (zero-cost, no API key).
 */
export async function searchAddress(
  query: string,
  biasLat?: number | null,
  biasLng?: number | null
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  const params = new URLSearchParams({
    q: trimmed,
    limit: "6",
    lang: "en",
  });

  if (typeof biasLat === "number" && typeof biasLng === "number") {
    params.set("lat", biasLat.toString());
    params.set("lon", biasLng.toString());
  }

  try {
    const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { features?: PhotonFeature[] };
    const features = Array.isArray(data.features) ? data.features : [];
    const results: PlaceSuggestion[] = [];
    for (const f of features) {
      const parsed = formatPhotonFeature(f);
      if (parsed) results.push(parsed);
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * OpenStreetMap Photon reverse geocoding for GPS pickup detection.
 */
export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  try {
    const res = await fetch(
      `https://photon.komoot.io/reverse?lon=${encodeURIComponent(lng)}&lat=${encodeURIComponent(lat)}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
      }
    );
    if (!res.ok) return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    const data = (await res.json()) as { features?: PhotonFeature[] };
    const first = data.features?.[0];
    if (!first) return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    const parsed = formatPhotonFeature(first);
    return parsed?.label ?? `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  } catch {
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }
}

/**
 * Safe clamped Haversine straight-line distance * 1.3 road factor fallback.
 */
export function approxRoadDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r1 = toRad(lat1);
  const r2 = toRad(lat2);
  const dLng = toRad(lng2 - lng1);

  const cosVal =
    Math.cos(r1) * Math.cos(r2) * Math.cos(dLng) + Math.sin(r1) * Math.sin(r2);
  const clamped = Math.min(1, Math.max(-1, cosVal));
  const straightKm = 6371 * Math.acos(clamped);

  if (!Number.isFinite(straightKm) || straightKm <= 0) return 0;
  return Number((straightKm * 1.3).toFixed(2));
}

/**
 * OSRM public driving route API with Haversine * 1.3 fallback.
 */
export async function getRoadDistanceAndEta(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): Promise<RouteEstimate> {
  const fallbackKm = approxRoadDistanceKm(lat1, lng1, lat2, lng2);
  const fallbackEta = Math.max(3, Math.round((fallbackKm / 26) * 60));

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${lng1},${lat1};${lng2},${lat2}?overview=simplified&geometries=geojson`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) {
      return { distanceKm: fallbackKm, durationMin: fallbackEta, source: "approx" };
    }

    const data = (await res.json()) as {
      routes?: {
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: [number, number][] };
      }[];
    };

    const route = data.routes?.[0];
    if (!route || typeof route.distance !== "number") {
      return { distanceKm: fallbackKm, durationMin: fallbackEta, source: "approx" };
    }

    const distanceKm = Number((route.distance / 1000).toFixed(2));
    const durationMin = Math.max(1, Math.round((route.duration ?? 0) / 60));
    const routeCoords = route.geometry?.coordinates?.map(
      ([lon, lat]) => [lat, lon] as [number, number]
    );

    return {
      distanceKm,
      durationMin,
      source: "osrm",
      routeCoords: routeCoords && routeCoords.length > 1 ? routeCoords : undefined,
    };
  } catch {
    return { distanceKm: fallbackKm, durationMin: fallbackEta, source: "approx" };
  }
}

/**
 * External Google Maps turn-by-turn deep link (₹0 API cost).
 */
export function getGoogleMapsNavUrl(destLat: number, destLng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    `${destLat},${destLng}`
  )}&travelmode=driving`;
}

/**
 * Direct UPI payment deep link (₹0 gateway fee).
 */
export function getUpiPayUrl(
  upiId: string,
  payeeName: string,
  amount: number,
  note = "CRWO Ride Payment"
): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: payeeName || "CRWO Owner",
    am: amount.toFixed(2),
    cu: "INR",
    tn: note,
  });
  return `upi://pay?${params.toString()}`;
}

/**
 * Calculates 100% transparent fare (0% company commission).
 */
export function calculateFare(
  distanceKm: number,
  rateCard: Pick<RateCard, "base_fare" | "per_km_rate" | "min_fare"> | RateCard
): number {
  const safeDist = Math.max(0, Number(distanceKm) || 0);
  const raw = Number(rateCard.base_fare) + safeDist * Number(rateCard.per_km_rate);
  const min = Number(rateCard.min_fare);
  return Math.round(Math.max(raw, min));
}
