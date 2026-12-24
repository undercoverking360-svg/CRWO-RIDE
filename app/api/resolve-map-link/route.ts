import { NextResponse } from "next/server";
import { randomUUID } from "crypto";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const CURL_UA = "curl/8.7.1";
const WHATSAPP_UA = "WhatsApp/2.23.20.0 A";
const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

interface ExtractedCoords {
  lat: number;
  lng: number;
  source: string;
}

interface AddressParts {
  label: string;
  state: string;
  city: string;
  road_colony: string;
}

function jsonWithCors(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

function isValidLatLng(lat: unknown, lng: unknown): boolean {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return false;
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return false;
  // Reject Null Island (0, 0)
  return !(Math.abs(la) < 0.001 && Math.abs(ln) < 0.001);
}

function isIndiaLatLng(lat: unknown, lng: unknown): boolean {
  if (!isValidLatLng(lat, lng)) return false;
  const la = Number(lat);
  const ln = Number(lng);
  return la >= 6.0 && la <= 38.0 && ln >= 68.0 && ln <= 98.0;
}

function stripPlusCodes(s: string): string {
  return s
    .replace(/\b[2-9CFGHJMPQRVWX]{4,8}\+[2-9CFGHJMPQRVWX]{2,3}\b,?\s*/gi, "")
    .replace(/\+=[a-z0-9_-]+/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^,\s*|,\s*$/g, "")
    .trim();
}

function isCoordLikeText(s: unknown): boolean {
  const t = String(s ?? "").trim();
  if (!t) return true;
  return /^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(t);
}

function safeDecode(s: string): string {
  let cur = s;
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(cur);
      if (next === cur) break;
      cur = next;
    } catch {
      break;
    }
  }
  return cur;
}

function unescapeHtmlAndJson(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x3D;/gi, "=")
    .replace(/&#39;/g, "'")
    .replace(/\\u003d/gi, "=")
    .replace(/\\u0026/gi, "&")
    .replace(/\\u002f/gi, "/")
    .replace(/\\u0021/gi, "!")
    .replace(/\\u002c/gi, ",")
    .replace(/\\\//g, "/");
}

function isAllowedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  if (!h) return false;
  if (
    h === "localhost" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(h) ||
    h.includes(":")
  ) {
    return false;
  }
  if (
    h === "maps.app.goo.gl" ||
    h === "goo.gl" ||
    h === "share.google" ||
    h === "g.co" ||
    h === "openstreetmap.org" ||
    h === "www.openstreetmap.org" ||
    h === "osm.org"
  ) {
    return true;
  }
  // Google regional domains (google.com, google.co.in, maps.google.com, www.google.co.in, etc.)
  if (/^(?:(?:www|maps)\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?$/.test(h)) {
    return true;
  }
  return false;
}

function safeAllowedUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!isAllowedHost(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
}

function extractFirstHttpUrl(raw: string): string | null {
  const m = raw.match(/https?:\/\/[^\s<>"')\]]+/i);
  return m ? m[0].replace(/[.,;!?]+$/, "") : null;
}

function unwrapIntentOrRedirectUrl(rawUrl: string): string | null {
  const s = rawUrl.trim();
  if (!s) return null;

  // Handle intent:// URLs from Android Maps links
  if (/^intent:\/\//i.test(s)) {
    try {
      const hashIdx = s.indexOf("#Intent;");
      const base = hashIdx >= 0 ? s.slice(0, hashIdx) : s;
      const tail = hashIdx >= 0 ? s.slice(hashIdx + 8) : "";
      for (const part of tail.split(";")) {
        if (part.startsWith("S.browser_fallback_url=")) {
          const dec = safeDecode(part.slice("S.browser_fallback_url=".length));
          if (dec.startsWith("http")) return dec;
        }
        if (part.startsWith("S.link=")) {
          const dec = safeDecode(part.slice("S.link=".length));
          if (dec.startsWith("http")) return dec;
        }
      }
      const httpsCandidate = base.replace(/^intent:\/\//i, "https://");
      if (safeAllowedUrl(httpsCandidate)) return httpsCandidate;
    } catch {
      return null;
    }
  }

  try {
    const u = new URL(s);
    const redirectParams = [
      "continue",
      "link",
      "url",
      "redirect",
      "dest",
      "fallback_url",
      "q",
    ];
    // Consent pages / Firebase Dynamic Links wrap the real Maps URL in query params
    if (
      u.hostname.startsWith("consent.google.") ||
      u.hostname === "maps.app.goo.gl" ||
      u.hostname === "goo.gl" ||
      u.pathname.includes("/url")
    ) {
      for (const k of redirectParams) {
        const val = u.searchParams.get(k);
        if (val && /^https?:\/\//i.test(val.trim()) && safeAllowedUrl(val.trim())) {
          return val.trim();
        }
      }
    }
  } catch {
    return null;
  }

  return null;
}

function extractCoordsFromText(input: string, sourcePrefix = "url"): ExtractedCoords | null {
  if (!input) return null;
  const decoded = safeDecode(unescapeHtmlAndJson(input));
  const rawUnescaped = unescapeHtmlAndJson(input);
  const candidates = decoded === rawUnescaped ? [decoded] : [decoded, rawUnescaped];

  const orderedRules: Array<{ name: string; rx: RegExp }> = [
    // 1. Exact pinned place (!3dLAT!4dLNG)
    {
      name: `${sourcePrefix}:3d4d`,
      rx: /!3d(-?\d{1,2}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})/i,
    },
    // 2. Explicit query parameters (q, ll, destination, center, query, daddr, saddr)
    {
      name: `${sourcePrefix}:query`,
      rx: /[?&](?:q|ll|destination|center|query|daddr|saddr)=(?:loc:)?\s*(-?\d{1,2}\.\d{3,})\s*,\s*\+?(-?\d{1,3}\.\d{3,})/i,
    },
    // 3. Staticmap center / markers inside og:image or HTML
    {
      name: `${sourcePrefix}:staticmap`,
      rx: /staticmap\?[^"'\s<>]*?(?:center|markers)=[^&"'\s<>]*?(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/i,
    },
    // 4. geo: URI (rejects 0,0 via isValidLatLng)
    {
      name: `${sourcePrefix}:geo`,
      rx: /geo:\s*(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/i,
    },
    // 5. /maps/search/LAT,LNG
    {
      name: `${sourcePrefix}:search_path`,
      rx: /maps\/search\/(?:[^?/]*\/)?(-?\d{1,2}\.\d{3,})\s*,\s*\+?(-?\d{1,3}\.\d{3,})/i,
    },
    // 6. Viewport @LAT,LNG
    {
      name: `${sourcePrefix}:at`,
      rx: /@(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/,
    },
  ];

  for (const rule of orderedRules) {
    for (const hay of candidates) {
      const m = hay.match(rule.rx);
      if (m && isValidLatLng(m[1], m[2])) {
        return { lat: Number(m[1]), lng: Number(m[2]), source: rule.name };
      }
    }
  }

  return null;
}

function extractCoordsFromHtml(html: string): ExtractedCoords | null {
  if (!html) return null;

  // 1. Check meta og:image / twitter:image / og:url / canonical first (cleanest exact pin!)
  const metaMatches = [
    ...html.matchAll(/<meta[^>]+(?:property|name|itemprop)=["'](?:og:image|twitter:image|og:url|image)["'][^>]+content=["']([^"']+)["']/gi),
    ...html.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["'](?:og:image|twitter:image|og:url|image)["']/gi),
    ...html.matchAll(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/gi),
  ];
  for (const mm of metaMatches) {
    const c = extractCoordsFromText(mm[1], "meta");
    if (c && isIndiaLatLng(c.lat, c.lng)) return c;
  }

  // 2. Check !3d!4d and staticmap anywhere in HTML (strictly India bounds to avoid Google's London/US defaults)
  const unesc = unescapeHtmlAndJson(html);
  const exactInHtml = unesc.match(/!3d(-?\d{1,2}\.\d{4,})!4d(-?\d{1,3}\.\d{4,})/i);
  if (exactInHtml && isIndiaLatLng(exactInHtml[1], exactInHtml[2])) {
    return {
      lat: Number(exactInHtml[1]),
      lng: Number(exactInHtml[2]),
      source: "html:3d4d",
    };
  }

  const staticInHtml = unesc.match(
    /staticmap\?[^"'\s<>]*?(?:center|markers)=[^&"'\s<>]*?(-?\d{1,2}\.\d{4,})(?:,|%2C)\s*(-?\d{1,3}\.\d{4,})/i
  );
  if (staticInHtml && isIndiaLatLng(staticInHtml[1], staticInHtml[2])) {
    return {
      lat: Number(staticInHtml[1]),
      lng: Number(staticInHtml[2]),
      source: "html:staticmap",
    };
  }

  // 3. Google APP_INITIALIZATION_STATE arrays — ONLY accept India coordinates (never London/Mountain View!)
  const nullPair = unesc.match(/\[null,\s*null,\s*(-?\d{1,2}\.\d{4,}),\s*(-?\d{1,3}\.\d{4,})\]/);
  if (nullPair && isIndiaLatLng(nullPair[1], nullPair[2])) {
    return {
      lat: Number(nullPair[1]),
      lng: Number(nullPair[2]),
      source: "html:init_null_pair",
    };
  }

  const jsonLatLng = unesc.match(
    /"lat(?:itude)?"\s*:\s*(-?\d{1,2}\.\d{4,})\s*,\s*"l(?:ng|on|ongitude)"\s*:\s*(-?\d{1,3}\.\d{4,})/i
  );
  if (jsonLatLng && isIndiaLatLng(jsonLatLng[1], jsonLatLng[2])) {
    return {
      lat: Number(jsonLatLng[1]),
      lng: Number(jsonLatLng[2]),
      source: "html:json_latlng",
    };
  }

  const atInHtml = unesc.match(/@(-?\d{1,2}\.\d{5,}),(-?\d{1,3}\.\d{5,}),\d+/);
  if (atInHtml && isIndiaLatLng(atInHtml[1], atInHtml[2])) {
    return {
      lat: Number(atInHtml[1]),
      lng: Number(atInHtml[2]),
      source: "html:at",
    };
  }

  return null;
}

function extractPlaceLabelFromUrlOrHtml(expandedUrl: string, html: string): string {
  // Check /maps/place/NAME/
  const placeMatch = expandedUrl.match(/\/maps\/place\/([^/@?]+)/i);
  if (placeMatch?.[1]) {
    const clean = safeDecode(placeMatch[1].replace(/\+/g, " ")).trim();
    if (clean && !isCoordLikeText(clean) && clean.length >= 2) return clean;
  }

  // Check ?q=TEXT or ?query=TEXT
  try {
    const u = new URL(expandedUrl);
    for (const k of ["q", "query", "destination"]) {
      const v = u.searchParams.get(k);
      if (v) {
        const clean = safeDecode(v.replace(/^loc:/i, "").replace(/\+/g, " ")).trim();
        if (clean && !isCoordLikeText(clean) && !/^https?:/i.test(clean) && clean.length >= 2) {
          return clean;
        }
      }
    }
  } catch {
    // ignore
  }

  // Check meta og:title / twitter:title / <title>
  if (html) {
    const candidates = [
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1],
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i)?.[1],
      html.match(/<meta[^>]+itemprop=["']name["'][^>]+content=["']([^"']+)["']/i)?.[1],
      html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1],
    ];
    for (const rawTitle of candidates) {
      if (!rawTitle) continue;
      const cleaned = unescapeHtmlAndJson(rawTitle)
        .replace(/\s*[-–·|]\s*Google Maps.*$/i, "")
        .replace(/^Google Maps\s*[-–·|]?\s*/i, "")
        .trim();
      if (
        cleaned &&
        cleaned.length >= 3 &&
        !/^google\s*maps$/i.test(cleaned) &&
        !/^before you continue/i.test(cleaned) &&
        !/^sign in/i.test(cleaned) &&
        !isCoordLikeText(cleaned)
      ) {
        return cleaned;
      }
    }
  }

  return "";
}

function extractHtmlRedirectUrl(html: string, baseUrl: string): string | null {
  if (!html) return null;
  const metaRefresh = html.match(
    /<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*?url=([^"';>\s]+)/i
  );
  if (metaRefresh?.[1]) {
    try {
      const target = new URL(unescapeHtmlAndJson(metaRefresh[1]), baseUrl).toString();
      if (safeAllowedUrl(target)) return target;
    } catch {
      // ignore
    }
  }
  const jsRedirect = html.match(
    /(?:window\.location(?:\.replace)?|location\.href)\s*[=(]\s*["'](https?:\/\/[^"']+)["']/i
  );
  if (jsRedirect?.[1]) {
    const target = unescapeHtmlAndJson(jsRedirect[1]);
    if (safeAllowedUrl(target)) return target;
  }
  return null;
}

async function fetchWithTimeout(
  url: string,
  ua: string,
  timeoutMs = 5500
): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        "User-Agent": ua,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-IN,en;q=0.9",
      },
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function readBodyCapped(res: Response, maxBytes = 1024 * 1024): Promise<string> {
  try {
    const reader = res.body?.getReader();
    if (!reader) return (await res.text()).slice(0, maxBytes);
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
    reader.cancel().catch(() => {});
    const merged = new Uint8Array(Math.min(total, maxBytes));
    let offset = 0;
    for (const c of chunks) {
      const take = Math.min(c.byteLength, merged.byteLength - offset);
      if (take <= 0) break;
      merged.set(c.subarray(0, take), offset);
      offset += take;
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(merged);
  } catch {
    return "";
  }
}

async function expandAndExtract(
  startUrl: string,
  ua: string
): Promise<{
  expandedUrl: string;
  coords: ExtractedCoords | null;
  placeLabel: string;
}> {
  let cur = startUrl;
  let lastHtml = "";
  const visited = new Set<string>();

  for (let hop = 0; hop < 10; hop++) {
    if (visited.has(cur)) break;
    visited.add(cur);

    // Check URL immediately for exact !3d!4d pin before even fetching next hop
    const urlExact = extractCoordsFromText(cur, "url");
    if (urlExact && (urlExact.source.endsWith("3d4d") || urlExact.source.endsWith("query"))) {
      return {
        expandedUrl: cur,
        coords: urlExact,
        placeLabel: extractPlaceLabelFromUrlOrHtml(cur, ""),
      };
    }

    const unwrapped = unwrapIntentOrRedirectUrl(cur);
    if (unwrapped && unwrapped !== cur && !visited.has(unwrapped)) {
      cur = unwrapped;
      continue;
    }

    if (!safeAllowedUrl(cur)) break;

    const res = await fetchWithTimeout(cur, ua);
    if (!res) break;

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) break;
      let nextUrl = "";
      try {
        nextUrl = new URL(loc, cur).toString();
      } catch {
        break;
      }
      const nextUnwrapped = unwrapIntentOrRedirectUrl(nextUrl) || nextUrl;
      // Check coords in redirect target right away
      const locExact = extractCoordsFromText(nextUnwrapped, "redirect");
      if (locExact && (locExact.source.endsWith("3d4d") || locExact.source.endsWith("query"))) {
        return {
          expandedUrl: nextUnwrapped,
          coords: locExact,
          placeLabel: extractPlaceLabelFromUrlOrHtml(nextUnwrapped, ""),
        };
      }
      cur = nextUnwrapped;
      continue;
    }

    // Read HTML response (up to 1 MB) for og:image staticmap / !3d!4d / APP_INITIALIZATION_STATE
    const contentType = res.headers.get("content-type") || "";
    if (!contentType || /html|text|json|xml/i.test(contentType)) {
      lastHtml = await readBodyCapped(res, 1024 * 1024);
      const htmlCoords = extractCoordsFromHtml(lastHtml);
      if (htmlCoords) {
        return {
          expandedUrl: cur,
          coords: htmlCoords,
          placeLabel: extractPlaceLabelFromUrlOrHtml(cur, lastHtml),
        };
      }
      const metaNext = extractHtmlRedirectUrl(lastHtml, cur);
      if (metaNext && !visited.has(metaNext)) {
        cur = metaNext;
        continue;
      }
    }
    break;
  }

  // Fallback to any URL coords (including @lat,lng viewport)
  const fallbackCoords =
    extractCoordsFromText(cur, "url") || extractCoordsFromHtml(lastHtml);
  return {
    expandedUrl: cur,
    coords: fallbackCoords,
    placeLabel: extractPlaceLabelFromUrlOrHtml(cur, lastHtml),
  };
}

async function fetchJson(url: string, headers?: Record<string, string>, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", ...headers },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function geocodePlaceLabel(query: string): Promise<ExtractedCoords | null> {
  const q = query.trim();
  if (q.length < 3) return null;
  const olaKey = (process.env.OLA_MAPS_API_KEY ?? "").trim();

  if (olaKey) {
    const oj = (await fetchJson(
      `https://api.olamaps.io/places/v1/autocomplete?input=${encodeURIComponent(q)}&api_key=${encodeURIComponent(olaKey)}`,
      { "X-Request-Id": randomUUID() }
    )) as { predictions?: { geometry?: { location?: { lat?: number; lng?: number } }; place_id?: string }[] } | null;
    const pred = oj?.predictions?.[0];
    if (pred?.geometry?.location && isValidLatLng(pred.geometry.location.lat, pred.geometry.location.lng)) {
      return {
        lat: Number(pred.geometry.location.lat),
        lng: Number(pred.geometry.location.lng),
        source: "geocode:ola",
      };
    }
    if (pred?.place_id) {
      const dj = (await fetchJson(
        `https://api.olamaps.io/places/v1/details?place_id=${encodeURIComponent(pred.place_id)}&api_key=${encodeURIComponent(olaKey)}`,
        { "X-Request-Id": randomUUID() }
      )) as { result?: { geometry?: { location?: { lat?: number; lng?: number } } } } | null;
      const loc = dj?.result?.geometry?.location;
      if (loc && isValidLatLng(loc.lat, loc.lng)) {
        return { lat: Number(loc.lat), lng: Number(loc.lng), source: "geocode:ola_details" };
      }
    }
  }

  const nj = (await fetchJson(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=in&limit=1&q=${encodeURIComponent(q)}`,
    { "User-Agent": "CRWO-Ride-App/1.0" }
  )) as { lat?: string; lon?: string }[] | null;
  if (Array.isArray(nj) && nj[0] && isValidLatLng(nj[0].lat, nj[0].lon)) {
    return { lat: Number(nj[0].lat), lng: Number(nj[0].lon), source: "geocode:nominatim" };
  }

  const pj = (await fetchJson(
    `https://photon.komoot.io/api/?limit=1&lang=en&q=${encodeURIComponent(q)}`
  )) as { features?: { geometry?: { coordinates?: [number, number] } }[] } | null;
  const pc = pj?.features?.[0]?.geometry?.coordinates;
  if (pc && pc.length >= 2 && isValidLatLng(pc[1], pc[0])) {
    return { lat: Number(pc[1]), lng: Number(pc[0]), source: "geocode:photon" };
  }

  return null;
}

async function reverseGeocode(lat: number, lng: number, fallbackLabel: string): Promise<AddressParts> {
  const olaKey = (process.env.OLA_MAPS_API_KEY ?? "").trim();
  let label = "";
  let state = "";
  let city = "";
  let road_colony = "";

  if (olaKey) {
    const oj = (await fetchJson(
      `https://api.olamaps.io/places/v1/reverse-geocode?latlng=${lat},${lng}&api_key=${encodeURIComponent(olaKey)}`,
      { "X-Request-Id": randomUUID() }
    )) as { results?: { formatted_address?: string }[] } | null;
    const addr = oj?.results?.[0]?.formatted_address?.trim();
    if (addr && !isCoordLikeText(addr)) {
      label = addr;
    }
  }

  const nj = (await fetchJson(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat}&lon=${lng}`,
    { "User-Agent": "CRWO-Ride-App/1.0" }
  )) as { display_name?: string; address?: Record<string, string> } | null;
  if (nj) {
    const ad = nj.address || {};
    road_colony = [ad.road, ad.neighbourhood, ad.suburb, ad.residential, ad.hamlet, ad.locality]
      .filter(Boolean)
      .slice(0, 2)
      .join(", ");
    city = String(ad.city || ad.town || ad.village || ad.county || ad.state_district || "").trim();
    state = String(ad.state || "").trim();
    if (!label && nj.display_name && !isCoordLikeText(nj.display_name)) {
      label = nj.display_name.split(",").slice(0, 4).join(",").trim();
    }
  }

  if (!label) {
    const pj = (await fetchJson(
      `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`
    )) as { features?: { properties?: Record<string, string> }[] } | null;
    const p = pj?.features?.[0]?.properties;
    if (p) {
      const pLabel = [p.name, p.suburb, p.city || p.town || p.village, p.state]
        .filter(Boolean)
        .join(", ");
      if (pLabel && !isCoordLikeText(pLabel)) label = pLabel;
      if (!city) city = String(p.city || p.town || p.village || "").trim();
      if (!state) state = String(p.state || "").trim();
      if (!road_colony) road_colony = [p.street, p.suburb].filter(Boolean).join(", ");
    }
  }

  if (!label) {
    const bj = (await fetchJson(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`
    )) as { locality?: string; city?: string; principalSubdivision?: string } | null;
    if (bj) {
      const bLabel = [bj.locality, bj.city, bj.principalSubdivision].filter(Boolean).join(", ");
      if (bLabel && !isCoordLikeText(bLabel)) label = bLabel;
      if (!city) city = String(bj.city || bj.locality || "").trim();
      if (!state) state = String(bj.principalSubdivision || "").trim();
      if (!road_colony) road_colony = String(bj.locality || "").trim();
    }
  }

  const safeFallback = !isCoordLikeText(fallbackLabel) ? stripPlusCodes(fallbackLabel) : "";
  const cleanLabel = stripPlusCodes(label);
  const finalLabel = !isCoordLikeText(cleanLabel) ? cleanLabel : safeFallback || "Pinned Location";
  return { label: finalLabel, state, city, road_colony };
}

async function handleResolve(rawInput: string) {
  const input = rawInput.trim();
  if (!input) {
    return jsonWithCors({ ok: false, error: "Please paste a Google Maps share link." }, 400);
  }
  if (input.length > 4000) {
    return jsonWithCors({ ok: false, error: "Link text is too long." }, 400);
  }

  const httpUrl = extractFirstHttpUrl(input);
  let coords: ExtractedCoords | null = null;
  let expandedUrl = "";
  let placeLabel = "";

  if (httpUrl) {
    if (!safeAllowedUrl(httpUrl)) {
      return jsonWithCors(
        { ok: false, error: "Only Google Maps or OpenStreetMap share links are supported." },
        400
      );
    }

    // Attempt 1: curl UA (Google returns clean 302 redirects & og:image staticmap URLs)
    const pass1 = await expandAndExtract(httpUrl, CURL_UA);
    expandedUrl = pass1.expandedUrl || httpUrl;
    coords = pass1.coords;
    placeLabel = pass1.placeLabel;

    // Attempt 2: WhatsApp link-preview UA (Google returns clean staticmap og:image with exact pin!)
    if (!coords || !isIndiaLatLng(coords.lat, coords.lng)) {
      const passWa = await expandAndExtract(httpUrl, WHATSAPP_UA);
      if (passWa.coords && isIndiaLatLng(passWa.coords.lat, passWa.coords.lng)) {
        coords = passWa.coords;
        expandedUrl = passWa.expandedUrl || expandedUrl;
      }
      if (!placeLabel && passWa.placeLabel) placeLabel = passWa.placeLabel;
    }

    // Attempt 3: Desktop Chrome UA on final URL (or original short URL) if no exact India pin yet
    if (!coords || !isIndiaLatLng(coords.lat, coords.lng)) {
      const pass2Target =
        expandedUrl && safeAllowedUrl(expandedUrl) && expandedUrl !== httpUrl
          ? expandedUrl
          : httpUrl;
      const pass2 = await expandAndExtract(pass2Target, CHROME_UA);
      if (pass2.coords && isIndiaLatLng(pass2.coords.lat, pass2.coords.lng)) coords = pass2.coords;
      if (pass2.expandedUrl) expandedUrl = pass2.expandedUrl;
      if (!placeLabel && pass2.placeLabel) placeLabel = pass2.placeLabel;
    }

    // Fallback: extract coords from raw share text if link itself had no pin
    if (!coords) {
      coords = extractCoordsFromText(input, "raw");
    }

    // Fallback: geocode extracted place title (?cid= / place name / og:title)
    if (!coords && placeLabel) {
      coords = await geocodePlaceLabel(placeLabel);
    }
  } else {
    // Non-HTTP input: geo: URI or raw "lat, lng" pair
    coords = extractCoordsFromText(input, "direct");
    if (!coords) {
      const directPair = input.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
      if (directPair && isValidLatLng(directPair[1], directPair[2])) {
        coords = {
          lat: Number(directPair[1]),
          lng: Number(directPair[2]),
          source: "direct:pair",
        };
      }
    }
  }

  if (!coords || !isValidLatLng(coords.lat, coords.lng) || (httpUrl && !isIndiaLatLng(coords.lat, coords.lng))) {
    return jsonWithCors(
      {
        ok: false,
        error: "Could not verify exact India GPS pin from this link.",
        expandedUrl,
        placeLabel: stripPlusCodes(placeLabel || ""),
      },
      422
    );
  }

  const addrParts = await reverseGeocode(coords.lat, coords.lng, placeLabel);
  return jsonWithCors({
    ok: true,
    lat: Number(coords.lat.toFixed(6)),
    lng: Number(coords.lng.toFixed(6)),
    label: addrParts.label,
    address: addrParts.label,
    state: addrParts.state,
    city: addrParts.city,
    road_colony: addrParts.road_colony,
    placeLabel: placeLabel || undefined,
    source: coords.source,
    expandedUrl: expandedUrl || httpUrl || undefined,
  });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const raw = searchParams.get("url") ?? searchParams.get("text") ?? "";
  return handleResolve(raw);
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { url?: string; text?: string };
    return handleResolve(String(body?.url ?? body?.text ?? ""));
  } catch {
    return jsonWithCors({ ok: false, error: "Invalid JSON body." }, 400);
  }
}
