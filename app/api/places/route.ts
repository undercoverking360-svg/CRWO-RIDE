import { NextResponse } from "next/server";
import { randomUUID } from "crypto";

export interface PlaceResultItem {
  label: string;
  mainText: string;
  subText: string;
  lat: number;
  lng: number;
  distanceKm: number | null;
}

interface CacheEntry {
  expiresAt: number;
  results: PlaceResultItem[];
  provider: "ola" | "osm-fallback";
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const searchCache = new Map<string, CacheEntry>();

function approxKm(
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
  const straight = 6371 * Math.acos(clamped);
  if (!Number.isFinite(straight) || straight < 0) return 0;
  return Number((straight * 1.3).toFixed(1));
}

function formatPhotonProperties(p: Record<string, unknown>): {
  mainText: string;
  subText: string;
  label: string;
} {
  const name = typeof p.name === "string" ? p.name : "";
  const housenumber = typeof p.housenumber === "string" ? p.housenumber : "";
  const street = typeof p.street === "string" ? p.street : "";
  const suburb = typeof p.suburb === "string" ? p.suburb : "";
  const district = typeof p.district === "string" ? p.district : "";
  const city =
    (typeof p.city === "string" && p.city) ||
    (typeof p.town === "string" && p.town) ||
    (typeof p.village === "string" && p.village) ||
    (typeof p.county === "string" && p.county) ||
    "";
  const state = typeof p.state === "string" ? p.state : "";

  const streetLine = [housenumber, street].filter(Boolean).join(" ").trim();
  const mainText = name || streetLine || suburb || city || "Pinned Location";
  const subParts = [
    mainText !== streetLine ? streetLine : "",
    suburb !== mainText ? suburb : "",
    district && district !== suburb ? district : "",
    city !== mainText ? city : "",
    state,
  ]
    .filter(Boolean)
    .filter((item, idx, arr) => arr.indexOf(item) === idx)
    .slice(0, 3);

  const subText = subParts.join(", ");
  const label = [mainText, subText].filter(Boolean).join(", ");
  return { mainText, subText, label };
}

async function reverseWithOla(
  lat: number,
  lng: number,
  olaKey: string
): Promise<string | null> {
  try {
    const url = `https://api.olamaps.io/places/v1/reverse-geocode?latlng=${encodeURIComponent(
      `${lat},${lng}`
    )}&api_key=${encodeURIComponent(olaKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      headers: {
        "X-Request-Id": randomUUID(),
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: { formatted_address?: string }[];
    };
    const addr = data.results?.[0]?.formatted_address?.trim();
    return addr || null;
  } catch {
    return null;
  }
}

async function reverseWithPhoton(lat: number, lng: number): Promise<string> {
  try {
    const url = `https://photon.komoot.io/reverse?lon=${encodeURIComponent(
      lng
    )}&lat=${encodeURIComponent(lat)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    const data = (await res.json()) as {
      features?: { properties?: Record<string, unknown> }[];
    };
    const props = data.features?.[0]?.properties;
    if (!props) return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    const formatted = formatPhotonProperties(props);
    return formatted.label || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  } catch {
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }
}

interface OlaPrediction {
  description?: string;
  place_id?: string;
  distance_meters?: number;
  structured_formatting?: {
    main_text?: string;
    secondary_text?: string;
  };
  geometry?: {
    location?: {
      lat?: number;
      lng?: number;
    };
  };
}

async function fetchOlaPlaceDetails(
  placeId: string,
  olaKey: string
): Promise<{ lat: number; lng: number } | null> {
  try {
    const url = `https://api.olamaps.io/places/v1/details?place_id=${encodeURIComponent(
      placeId
    )}&api_key=${encodeURIComponent(olaKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(url, {
      headers: {
        "X-Request-Id": randomUUID(),
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      result?: { geometry?: { location?: { lat?: number; lng?: number } } };
    };
    const loc = data.result?.geometry?.location;
    if (typeof loc?.lat === "number" && typeof loc?.lng === "number") {
      return { lat: loc.lat, lng: loc.lng };
    }
    return null;
  } catch {
    return null;
  }
}

async function searchWithOla(
  q: string,
  nearLat: number | null,
  nearLng: number | null,
  olaKey: string
): Promise<PlaceResultItem[] | null> {
  try {
    const params = new URLSearchParams({
      input: q,
      api_key: olaKey,
    });
    if (nearLat !== null && nearLng !== null) {
      params.set("location", `${nearLat},${nearLng}`);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://api.olamaps.io/places/v1/autocomplete?${params.toString()}`,
      {
        headers: {
          "X-Request-Id": randomUUID(),
          Accept: "application/json",
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;

    const data = (await res.json()) as { predictions?: OlaPrediction[] };
    const predictions = Array.isArray(data.predictions)
      ? data.predictions.slice(0, 6)
      : [];
    if (predictions.length === 0) return null;

    const resolved = await Promise.all(
      predictions.map(async (pred): Promise<PlaceResultItem | null> => {
        let lat = pred.geometry?.location?.lat;
        let lng = pred.geometry?.location?.lng;
        if (
          (typeof lat !== "number" || typeof lng !== "number") &&
          pred.place_id
        ) {
          const details = await fetchOlaPlaceDetails(pred.place_id, olaKey);
          if (details) {
            lat = details.lat;
            lng = details.lng;
          }
        }
        if (typeof lat !== "number" || typeof lng !== "number") return null;

        const label = (pred.description ?? "").trim();
        const mainText =
          pred.structured_formatting?.main_text?.trim() ||
          label.split(",")[0] ||
          "Selected Place";
        const subText =
          pred.structured_formatting?.secondary_text?.trim() ||
          label.split(",").slice(1).join(",").trim();

        let distanceKm: number | null = null;
        if (typeof pred.distance_meters === "number") {
          distanceKm = Number((pred.distance_meters / 1000).toFixed(1));
        } else if (nearLat !== null && nearLng !== null) {
          distanceKm = approxKm(nearLat, nearLng, lat, lng);
        }

        return {
          label: label || [mainText, subText].filter(Boolean).join(", "),
          mainText,
          subText,
          lat,
          lng,
          distanceKm,
        };
      })
    );

    const clean = resolved.filter((x): x is PlaceResultItem => x !== null);
    if (clean.length === 0) return null;

    clean.sort((a, b) => {
      if (a.distanceKm === null && b.distanceKm === null) return 0;
      if (a.distanceKm === null) return 1;
      if (b.distanceKm === null) return -1;
      return a.distanceKm - b.distanceKm;
    });
    return clean;
  } catch {
    return null;
  }
}

async function searchOsmFallback(
  q: string,
  nearLat: number | null,
  nearLng: number | null
): Promise<PlaceResultItem[]> {
  const photonParams = new URLSearchParams({
    q,
    limit: "6",
    lang: "en",
    bbox: "68.1,6.5,97.4,37.1",
    zoom: "16",
  });
  if (nearLat !== null && nearLng !== null) {
    photonParams.set("lat", String(nearLat));
    photonParams.set("lon", String(nearLng));
  }

  const nomParams = new URLSearchParams({
    q,
    format: "jsonv2",
    countrycodes: "in",
    limit: "6",
    addressdetails: "1",
  });

  const [photonRes, nomRes] = await Promise.allSettled([
    fetch(`https://photon.komoot.io/api/?${photonParams.toString()}`, {
      headers: { Accept: "application/json" },
    }),
    fetch(`https://nominatim.openstreetmap.org/search?${nomParams.toString()}`, {
      headers: {
        Accept: "application/json",
        "User-Agent": "CRWO-Ride-App/1.0",
      },
    }),
  ]);

  const combined: PlaceResultItem[] = [];

  if (photonRes.status === "fulfilled" && photonRes.value.ok) {
    try {
      const pJson = (await photonRes.value.json()) as {
        features?: {
          geometry?: { coordinates?: [number, number] };
          properties?: Record<string, unknown>;
        }[];
      };
      for (const f of pJson.features ?? []) {
        const coords = f.geometry?.coordinates;
        if (!coords || coords.length < 2) continue;
        const [lng, lat] = coords;
        if (typeof lat !== "number" || typeof lng !== "number") continue;
        const fmt = formatPhotonProperties(f.properties ?? {});
        combined.push({
          label: fmt.label,
          mainText: fmt.mainText,
          subText: fmt.subText,
          lat,
          lng,
          distanceKm:
            nearLat !== null && nearLng !== null
              ? approxKm(nearLat, nearLng, lat, lng)
              : null,
        });
      }
    } catch {
      // ignore parse failure
    }
  }

  if (nomRes.status === "fulfilled" && nomRes.value.ok) {
    try {
      const nJson = (await nomRes.value.json()) as {
        display_name?: string;
        lat?: string;
        lon?: string;
      }[];
      for (const item of Array.isArray(nJson) ? nJson : []) {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        const display = (item.display_name ?? "").trim();
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || !display) continue;
        const parts = display.split(",").map((s) => s.trim());
        const mainText = parts[0] || display;
        const subText = parts.slice(1, 4).join(", ");
        const dup = combined.some(
          (c) => Math.abs(c.lat - lat) < 0.001 && Math.abs(c.lng - lng) < 0.001
        );
        if (!dup) {
          combined.push({
            label: display,
            mainText,
            subText,
            lat,
            lng,
            distanceKm:
              nearLat !== null && nearLng !== null
                ? approxKm(nearLat, nearLng, lat, lng)
                : null,
          });
        }
      }
    } catch {
      // ignore parse failure
    }
  }

  combined.sort((a, b) => {
    if (a.distanceKm === null && b.distanceKm === null) return 0;
    if (a.distanceKm === null) return 1;
    if (b.distanceKm === null) return -1;
    return a.distanceKm - b.distanceKm;
  });

  return combined.slice(0, 6);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode");
  const olaKey = (process.env.OLA_MAPS_API_KEY ?? "").trim();

  // Mode A: Reverse Geocode
  if (mode === "reverse") {
    const lat = Number(searchParams.get("lat"));
    const lng = Number(searchParams.get("lng"));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return NextResponse.json(
        { error: "Valid lat and lng are required." },
        { status: 400 }
      );
    }

    if (olaKey) {
      const olaAddr = await reverseWithOla(lat, lng, olaKey);
      if (olaAddr) {
        return NextResponse.json({ label: olaAddr, provider: "ola" });
      }
    }

    const photonAddr = await reverseWithPhoton(lat, lng);
    return NextResponse.json({ label: photonAddr, provider: "osm-fallback" });
  }

  // Mode B: Autocomplete Search
  const q = (searchParams.get("q") ?? "").trim();
  if (q.length < 3) {
    return NextResponse.json({ results: [], provider: "none" });
  }

  const rawLat = searchParams.get("lat");
  const rawLng = searchParams.get("lng");
  const nearLat =
    rawLat !== null && rawLat !== "" && Number.isFinite(Number(rawLat))
      ? Number(rawLat)
      : null;
  const nearLng =
    rawLng !== null && rawLng !== "" && Number.isFinite(Number(rawLng))
      ? Number(rawLng)
      : null;

  const cacheKey = `${q.toLowerCase()}|${
    nearLat !== null ? nearLat.toFixed(2) : "na"
  }|${nearLng !== null ? nearLng.toFixed(2) : "na"}`;

  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({
      results: cached.results,
      provider: cached.provider,
      cached: true,
    });
  }

  if (olaKey) {
    const olaResults = await searchWithOla(q, nearLat, nearLng, olaKey);
    if (olaResults && olaResults.length > 0) {
      searchCache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        results: olaResults,
        provider: "ola",
      });
      return NextResponse.json({ results: olaResults, provider: "ola" });
    }
  }

  const fallbackResults = await searchOsmFallback(q, nearLat, nearLng);
  searchCache.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    results: fallbackResults,
    provider: "osm-fallback",
  });
  return NextResponse.json({
    results: fallbackResults,
    provider: "osm-fallback",
  });
}
