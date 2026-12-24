import "./style.css";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { Geolocation } from "@capacitor/geolocation";
import { LocalNotifications } from "@capacitor/local-notifications";
import { StatusBar, Style } from "@capacitor/status-bar";
import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import maplibregl from "maplibre-gl";
import {
  bindCustomerProofEvents,
  renderCustomerProofPaySectionHtml,
} from "./paymentProof";
import { ICONS } from "./icons";
import {
  bindCustomerParcelEvents,
  loadActiveParcelCustomer,
  loadParcelRates,
  parcelState,
  renderActiveParcelCustomerHtml,
  renderParcelFormSectionHtml,
  renderServiceSwitchHtml,
  startCustomerParcelPoll,
} from "./parcel";
import {
  checkAppUpdate as runUpdaterCheck,
  getEffectiveVersion,
  notifyUpdaterReady,
} from "./updater";
import { startNetworkGuard, verifyInternetNow } from "./networkGuard";
import { bindCustomerFoodApkEvents, custFoodApkState, refreshCustomerFoodApk, renderCustomerFoodTabHtml } from "./food";

const CONFIG = {
  SUPABASE_URL: "https://fkwncejhcahnqfmvbban.supabase.co",
  SUPABASE_KEY: "sb_publishable_ougFJF3b3r8NXwn3b53LxQ_jcjZwPpW",
  OLA_MAPS_KEY: "BUR5fftIqYf1j9squRHhoXTOpL0BKR2BJlRZFrKb",
  RESOLVE_MAP_API: "https://crwo-ride.vercel.app/api/resolve-map-link",
  GMAIL_WEBHOOK:
    "https://script.google.com/macros/s/AKfycbw26uFd59r5B3mRNv1ijWOq3DLptCBXCAWsS_r9XdYFKoASr6me0upGT-IjtTXjXoZ3/exec",
  SUPPORT_EMAIL: "crwosupport@gmail.com",
};

const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const isNative = Capacitor.isNativePlatform();

const LANGS = [
  { code: "en", label: "English" },
  { code: "hi", label: "हिन्दी" },
  { code: "or", label: "ଓଡ଼ିଆ" },
  { code: "bn", label: "বাংলা" },
  { code: "gu", label: "ગુજરાતી" },
  { code: "ta", label: "தமிழ்" },
  { code: "te", label: "తెలుగు" },
  { code: "mr", label: "मराठी" },
];

const I18N: Record<string, Record<string, string>> = {
  en: {
    book: "Book",
    history: "History",
    profile: "Profile",
    whereTo: "Where would you like to go?",
    sub: "0% Commission • Direct Cash or UPI",
    pickup: "PICKUP (GPS)",
    drop: "DROP LOCATION",
    refreshGps: "Refresh GPS",
    bookBtn: "Book",
    pickLoc: "Select Pickup & Drop",
    zeroComm: "₹0 Comm.",
    bike: "Bike",
    auto: "Auto",
    cab: "Cab",
    signIn: "Sign In",
    signUp: "Create Account",
    cancel: "Cancel Ride",
    another: "Book Another Ride",
  },
  hi: {
    book: "बुक करें",
    history: "इतिहास",
    profile: "प्रोफ़ाइल",
    whereTo: "आप कहाँ जाना चाहते हैं?",
    sub: "0% कमीशन • सीधा नकद या यूपीआई",
    pickup: "पिकअप (जीपीएस)",
    drop: "गंतव्य स्थान",
    refreshGps: "जीपीएस ताज़ा करें",
    bookBtn: "बुक करें",
    pickLoc: "पिकअप और गंतव्य चुनें",
    zeroComm: "₹0 कमीशन",
    bike: "बाइक",
    auto: "ऑटो",
    cab: "कैब",
    signIn: "लॉग इन",
    signUp: "नया खाता",
    cancel: "यात्रा रद्द करें",
    another: "नई सवारी बुक करें",
  },
};

type VehicleType = "bike" | "auto" | "cab";

interface RateCard {
  vehicle_type: VehicleType;
  base_fare: number;
  per_km_rate: number;
  min_fare: number;
}

interface PlacePoint {
  lat: number;
  lng: number;
  address: string;
  mapUrl?: string;
}

interface PlaceResult {
  label: string;
  mainText: string;
  subText: string;
  lat: number;
  lng: number;
  distanceKm: number | null;
}

const state = {
  lang: localStorage.getItem("crwo_lang") || "en",
  theme: (localStorage.getItem("crwo_theme") || "dark") as "dark" | "light",
  tab: "book" as "book" | "history" | "profile" | "food",
  authLoaded: false,
  authMode: "signin" as "signin" | "signup",
  authBusy: false,
  bookingBusy: false,
  cancelling: false,
  rideSessionSeq: 0,
  lastCompletedTimerRideId: null as string | null,
  profile: null as any,
  rateCards: {
    bike: { vehicle_type: "bike", base_fare: 15, per_km_rate: 6, min_fare: 20 },
    auto: { vehicle_type: "auto", base_fare: 25, per_km_rate: 10, min_fare: 30 },
    cab: { vehicle_type: "cab", base_fare: 45, per_km_rate: 14, min_fare: 60 },
  } as Record<VehicleType, RateCard>,
  pickup: null as PlacePoint | null,
  gpsStatus: "idle" as "idle" | "detecting" | "ready" | "error",
  gpsError: "",
  editPickup: false,
  drop: null as PlacePoint | null,
  pendingPickupMapUrl: "",
  pendingDropMapUrl: "",
  routeInfo: null as { km: number; min: number; src: string } | null,
  vehicle: "bike" as VehicleType,
  activeRide: null as any,
  assignedOwner: null as any,
  ownerStats: null as { avg: number; count: number; completed: number } | null,
  ratedRides: {} as Record<string, number>,
  chatMsgs: [] as any[],
  isFavorite: false,
  history: [] as any[],
  favs: [] as any[],
  savedAddresses: [] as any[],
  addrModalOpen: false,
  addrBusy: false,
  addrEditingId: "",
  addrDraft: {
    lat: 0,
    lng: 0,
    location_type: "Home",
    title_tag: "Self",
    recipient_name: "",
    phone: "",
    state: "",
    city: "",
    road_colony: "",
    full_address: "",
    map_url: "",
  },
  deleteAddrId: "",
  histLoaded: false,
  map: null as maplibregl.Map | null,
  pickupMarker: null as maplibregl.Marker | null,
  dropMarker: null as maplibregl.Marker | null,
  riderMarker: null as maplibregl.Marker | null,
  ridePoll: null as ReturnType<typeof setInterval> | null,
  channels: [] as RealtimeChannel[],
  lastNotifiedStatus: null as string | null,
  lastNotifiedMsgId: null as string | null,
};

function tr() {
  return I18N[state.lang] || I18N.en;
}

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function toast(msg: string) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3000);
}

function haversineKm(a1: number, o1: number, a2: number, o2: number): number {
  const R = Math.PI / 180;
  const d1 = a1 * R;
  const d2 = a2 * R;
  const dl = (o2 - o1) * R;
  const v = Math.sin(d1) * Math.sin(d2) + Math.cos(d1) * Math.cos(d2) * Math.cos(dl);
  return Number((6371 * Math.acos(Math.min(1, Math.max(-1, v))) * 1.3).toFixed(2));
}

function calcFare(km: number, v: VehicleType): number {
  const c = state.rateCards[v] || state.rateCards.bike;
  return Math.round(Math.max(Number(c.min_fare), Number(c.base_fare) + km * Number(c.per_km_rate)));
}

function gmapUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}&travelmode=driving`;
}

function fmtDate(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

// ===================== NATIVE CAPACITOR =====================
async function initNative() {
  if (!isNative) return;
  try {
    await StatusBar.setBackgroundColor({ color: state.theme === "light" ? "#ffffff" : "#020617" });
    await StatusBar.setStyle({ style: state.theme === "light" ? Style.Light : Style.Dark });
  } catch {}
  try {
    await Geolocation.requestPermissions();
  } catch {}
  try {
    await LocalNotifications.requestPermissions();
    await LocalNotifications.createChannel({
      id: "crwo_ride_alerts",
      name: "CRWO Ride Alerts",
      description: "Live ride status & rider chat alerts",
      importance: 5,
      visibility: 1,
      vibration: true,
    });
  } catch {}
  try {
    CapApp.addListener("backButton", () => {
      const al = document.getElementById("crwo-addlink-ov");
      if (al) {
        al.remove();
        return;
      }
      const ml = document.getElementById("crwo-maplink-ov");
      if (ml) {
        ml.remove();
        return;
      }
      const m = document.getElementById("modal");
      if (m && !m.classList.contains("hidden")) {
        m.classList.add("hidden");
        return;
      }
      if (state.tab !== "book") {
        state.tab = "book";
        render();
        return;
      }
      CapApp.exitApp();
    });
  } catch {}
}

async function notifyNative(title: string, body: string) {
  if (!isNative) return;
  try {
    await LocalNotifications.schedule({
      notifications: [
        {
          id: Math.floor(Date.now() % 1000000),
          title,
          body,
          channelId: "crwo_ride_alerts",
          schedule: { at: new Date(Date.now() + 100) },
        },
      ],
    });
  } catch {}
}

function applyTheme() {
  document.documentElement.classList.toggle("light", state.theme === "light");
  document.documentElement.classList.toggle("dark", state.theme !== "light");
  if (isNative) {
    StatusBar.setBackgroundColor({ color: state.theme === "light" ? "#ffffff" : "#020617" }).catch(() => {});
    StatusBar.setStyle({ style: state.theme === "light" ? Style.Light : Style.Dark }).catch(() => {});
  }
}

// ===================== OLA MAPS + OSM FALLBACK =====================
function isValidLatLng(lat: unknown, lng: unknown): boolean {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return false;
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return false;
  return !(Math.abs(la) < 0.001 && Math.abs(ln) < 0.001);
}

function isCoordLikeText(s: unknown): boolean {
  const t = String(s ?? "").trim();
  if (!t) return true;
  return /^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(t);
}

function stripPlusCodes(s: unknown): string {
  return String(s ?? "")
    .replace(/\b[2-9CFGHJMPQRVWX]{4,8}\+[2-9CFGHJMPQRVWX]{2,3}\b,?\s*/gi, "")
    .replace(/\+=[a-z0-9_-]+/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^,\s*|,\s*$/g, "")
    .trim();
}

function isIndiaLatLng(lat: unknown, lng: unknown): boolean {
  if (!isValidLatLng(lat, lng)) return false;
  const la = Number(lat);
  const ln = Number(lng);
  return la >= 6.0 && la <= 38.0 && ln >= 68.0 && ln <= 98.0;
}

function safeAddrText(s: unknown, fallback = "Pinned Location"): string {
  const t = stripPlusCodes(s);
  if (!t || isCoordLikeText(t)) return fallback;
  return t;
}

function extractFirstHttpUrl(raw: string): string | null {
  const m = String(raw || "").match(/https?:\/\/[^\s<>"')\]]+/i);
  return m ? m[0].replace(/[.,;!?]+$/, "") : null;
}

function parseSharedCoordsJs(raw: unknown): { lat: number; lng: number } | null {
  const s = String(raw || "");
  if (!s) return null;
  const decoded = (() => {
    try { return decodeURIComponent(s); } catch { return s; }
  })();
  const patterns = [
    /!3d(-?\d{1,2}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})/i,
    /[?&](?:q|ll|destination|center|query|daddr|saddr)=(?:loc:)?\s*(-?\d{1,2}\.\d{3,})\s*,\s*\+?(-?\d{1,3}\.\d{3,})/i,
    /maps\/search\/(?:[^?/]*\/)?(-?\d{1,2}\.\d{3,})\s*,\s*\+?(-?\d{1,3}\.\d{3,})/i,
    /geo:(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/i,
    /@(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/i,
    /(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/,
  ];
  for (const hay of [decoded, s]) {
    for (const rx of patterns) {
      const m = hay.match(rx);
      if (m && isValidLatLng(m[1], m[2])) {
        return { lat: Number(m[1]), lng: Number(m[2]) };
      }
    }
  }
  return null;
}

function looksLikeMapLinkOrCoords(raw: unknown): boolean {
  const s = String(raw || "").trim();
  if (!s) return false;
  if (/^-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}$/.test(s)) return true;
  if (/^geo:/i.test(s)) return true;
  if (/https?:\/\/[^\s]*(?:maps\.app\.goo\.gl|goo\.gl\/maps|goo\.gl\/|share\.google|g\.co\/|google\.[a-z.]+\/maps|maps\.google\.|openstreetmap\.org|osm\.org)/i.test(s)) {
    return true;
  }
  return false;
}

interface ResolvedMapPin {
  lat: number;
  lng: number;
  address: string;
  mapUrl?: string;
  state?: string;
  city?: string;
  road_colony?: string;
  source?: string;
}

async function resolveMapLink(rawText: string): Promise<ResolvedMapPin | null> {
  const raw = String(rawText || "").trim();
  if (!raw) return null;
  const httpUrl = extractFirstHttpUrl(raw);

  // If no HTTP URL (e.g., WhatsApp geo: URI or raw "lat, lng"), parse locally for instant response
  if (!httpUrl) {
    const local = parseSharedCoordsJs(raw);
    if (local && isValidLatLng(local.lat, local.lng)) {
      const addr = safeAddrText(await reverseAddr(local.lat, local.lng), "Pinned Location");
      return { lat: local.lat, lng: local.lng, address: addr, source: "local" };
    }
    return null;
  }

  // First check direct India coordinates already inside URL (!3d!4d, ?q=, etc.) — instant & zero wrong conversion!
  const directInUrl = parseSharedCoordsJs(httpUrl);
  if (directInUrl && isIndiaLatLng(directInUrl.lat, directInUrl.lng)) {
    const addr = safeAddrText(await reverseAddr(directInUrl.lat, directInUrl.lng), "Google Maps Link");
    return { lat: directInUrl.lat, lng: directInUrl.lng, address: addr, mapUrl: httpUrl, source: "direct-url" };
  }

  // Server-side resolver (India bounds strictly enforced — never returns London!)
  try {
    const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
    const tid = ac ? window.setTimeout(() => ac.abort(), 14000) : 0;
    try {
      const res = await fetch(CONFIG.RESOLVE_MAP_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: httpUrl }),
        signal: ac ? ac.signal : undefined,
      });
      const data = await res.json().catch(() => null);
      if (data?.ok && isIndiaLatLng(data.lat, data.lng)) {
        const lat = Number(data.lat);
        const lng = Number(data.lng);
        let address = safeAddrText(data.address || data.label || data.placeLabel, "");
        if (!address) {
          address = safeAddrText(await reverseAddr(lat, lng), "Google Maps Link");
        }
        return {
          lat,
          lng,
          address,
          mapUrl: httpUrl,
          state: data.state || "",
          city: data.city || "",
          road_colony: data.road_colony || "",
          source: data.source || "server",
        };
      }
    } finally {
      if (tid) window.clearTimeout(tid);
    }
  } catch {}

  return null;
}

async function applyResolvedMapPin(
  target: "pickup" | "drop",
  pin: ResolvedMapPin,
  openSaveAfter = false
) {
  if (!isValidLatLng(pin.lat, pin.lng)) {
    toast("Direct link saved — approximate pin ke liye area/GPS select karein.");
    return;
  }
  const addr = safeAddrText(pin.address, pin.mapUrl ? "Google Maps Link" : "Pinned Location");
  if (target === "pickup") {
    gpsRunSeq++;
    lastPickupAccuracy = null;
    state.pendingPickupMapUrl = "";
    state.pickup = { lat: pin.lat, lng: pin.lng, address: addr, mapUrl: pin.mapUrl };
    state.gpsStatus = "ready";
    state.gpsError = "";
    state.editPickup = false;
  } else {
    state.pendingDropMapUrl = "";
    state.drop = { lat: pin.lat, lng: pin.lng, address: addr, mapUrl: pin.mapUrl };
  }
  state.tab = "book";
  if (state.pickup && state.drop) await calcRoute();
  toast(pin.mapUrl ? "Direct Google Maps link attached! 🔗" : (target === "pickup" ? "Pickup pin set! 📍" : "Drop pin set! 📍"));
  if (openSaveAfter) {
    await openSaveGpsModal(pin.lat, pin.lng, addr, undefined, {
      state: pin.state,
      city: pin.city,
      road_colony: pin.road_colony,
      map_url: pin.mapUrl,
    });
  } else {
    render();
  }
}

function getSavedGpsAddresses() {
  return state.savedAddresses.filter(
    (a) => a.location_type !== "MapLink" && a.label !== "MapLink"
  );
}

function getSavedMapLinks() {
  return state.savedAddresses.filter(
    (a) => (a.location_type === "MapLink" || a.label === "MapLink") && a.map_url
  );
}

async function saveQuickMapLink(name: string, rawUrl: string): Promise<{ ok: boolean; lat?: number; lng?: number; address?: string; error?: string }> {
  const directUrl = extractFirstHttpUrl(rawUrl);
  if (!directUrl) return { ok: false, error: "Valid Google Maps link paste karein." };
  if (!state.profile?.id) return { ok: false, error: "Please sign in first." };
  const cleanName = stripPlusCodes(name) || "Google Maps Link";
  const resolved = await resolveMapLink(directUrl);
  const lat = resolved && isIndiaLatLng(resolved.lat, resolved.lng) ? Number(resolved.lat) : 0;
  const lng = resolved && isIndiaLatLng(resolved.lat, resolved.lng) ? Number(resolved.lng) : 0;
  const res = await sb.from("customer_addresses").insert({
    customer_id: state.profile.id,
    label: "MapLink",
    location_type: "MapLink",
    title_tag: "Map Link",
    recipient_name: cleanName,
    phone: state.profile.phone || "",
    state: resolved?.state || null,
    city: resolved?.city || null,
    road_colony: resolved?.road_colony || null,
    full_address: cleanName,
    map_url: directUrl,
    lat,
    lng,
  });
  if (res.error) return { ok: false, error: res.error.message };
  await loadSavedAddresses();
  return { ok: true, lat, lng, address: cleanName };
}

function openAddSavedLinkModal() {
  document.getElementById("crwo-addlink-ov")?.remove();
  const ov = document.createElement("div");
  ov.id = "crwo-addlink-ov";
  ov.className = "fixed inset-0 z-[9998] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm";
  ov.innerHTML = `<form id="addlink-form" class="w-full max-w-sm rounded-3xl border border-sky-500/40 bg-slate-900 p-5 space-y-3 text-xs shadow-2xl">
    <div class="flex items-center justify-between">
      <div>
        <p class="text-[10px] font-black uppercase text-sky-400">🔗 Saved Google Maps Link</p>
        <h3 class="text-sm font-black text-white">Add Map Link</h3>
      </div>
      <button id="al-close" type="button" class="text-xs font-bold text-slate-400">Close</button>
    </div>
    <input id="al-name" required placeholder="Name (e.g. Home Gate, Shop, Office)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white focus:border-sky-400 focus:outline-none"/>
    <textarea id="al-url" required rows="2" placeholder="https://maps.app.goo.gl/..." class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"></textarea>
    <button id="al-paste" type="button" class="w-full rounded-xl border border-slate-700 bg-slate-800 py-1.5 text-[11px] font-bold text-sky-300">📋 Paste Link from Clipboard</button>
    <p id="al-err" class="hidden rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-300"></p>
    <button id="al-save" type="submit" class="w-full rounded-xl bg-sky-500 py-3 text-sm font-black text-slate-950 disabled:opacity-50">Save Map Link</button>
  </form>`;
  document.body.appendChild(ov);
  const nameEl = ov.querySelector("#al-name") as HTMLInputElement;
  const urlEl = ov.querySelector("#al-url") as HTMLTextAreaElement;
  const errEl = ov.querySelector("#al-err") as HTMLElement;
  const saveBtn = ov.querySelector("#al-save") as HTMLButtonElement;
  ov.querySelector("#al-close")?.addEventListener("click", () => ov.remove());
  ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
  ov.querySelector("#al-paste")?.addEventListener("click", async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt?.trim()) urlEl.value = txt.trim();
      else toast("Clipboard empty hai — box mein long-press karke paste karein.");
    } catch {
      toast("Box mein long-press karke Paste karein.");
      urlEl.focus();
    }
  });
  ov.querySelector("#addlink-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl.classList.add("hidden");
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving...";
    try {
      const out = await saveQuickMapLink(nameEl.value.trim(), urlEl.value.trim());
      if (!out.ok) {
        errEl.textContent = out.error || "Could not save link.";
        errEl.classList.remove("hidden");
        return;
      }
      ov.remove();
      toast("Google Maps link saved! 🔗");
      render();
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save Map Link";
    }
  });
  setTimeout(() => nameEl.focus(), 60);
}

function openPasteMapLinkModal(defaultTarget: "pickup" | "drop" = "pickup") {
  document.getElementById("crwo-maplink-ov")?.remove();
  let target: "pickup" | "drop" = defaultTarget;
  const savedLinks = getSavedMapLinks();
  const ov = document.createElement("div");
  ov.id = "crwo-maplink-ov";
  ov.className = "fixed inset-0 z-[9998] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm overflow-y-auto";
  ov.innerHTML = `<div class="w-full max-w-sm rounded-3xl border border-sky-500/40 bg-slate-900 p-5 space-y-3 text-xs shadow-2xl my-auto">
    <div class="flex items-center justify-between">
      <div>
        <p class="text-[10px] font-black uppercase text-sky-400">🔗 Direct Map Link</p>
        <h3 class="text-sm font-black text-white">Google Maps Link</h3>
      </div>
      <button id="ml-close" type="button" class="text-xs font-bold text-slate-400">Close</button>
    </div>
    <p class="text-[11px] leading-relaxed text-slate-400">Google Maps ka share link paste karein — <span class="text-slate-200 font-semibold">direct wahi link Rider ke Nav Pickup / Drop par khulega.</span></p>
    <div class="grid grid-cols-2 gap-1.5">
      <button type="button" data-ml-target="pickup" class="rounded-xl py-2 font-black ${target === "pickup" ? "bg-emerald-500 text-slate-950" : "border border-slate-700 bg-slate-950 text-slate-300"}">Set as Pickup</button>
      <button type="button" data-ml-target="drop" class="rounded-xl py-2 font-black ${target === "drop" ? "bg-red-500 text-white" : "border border-slate-700 bg-slate-950 text-slate-300"}">Set as Drop</button>
    </div>
    <div class="space-y-1.5">
      <textarea id="ml-input" rows="2" placeholder="https://maps.app.goo.gl/..." class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"></textarea>
      <input id="ml-label" placeholder="Name (e.g. Home Gate, Shop)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"/>
      <button id="ml-paste" type="button" class="w-full rounded-xl border border-slate-700 bg-slate-800 py-1.5 text-[11px] font-bold text-sky-300">📋 Paste from Clipboard</button>
    </div>
    <label class="flex items-center gap-2 text-[11px] text-slate-300">
      <input id="ml-save-chk" type="checkbox" checked class="rounded border-slate-600 bg-slate-950"/>
      <span>Save in Saved Google Maps Links</span>
    </label>
    <p id="ml-err" class="hidden rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-300"></p>
    <button id="ml-go" type="button" class="w-full rounded-xl bg-sky-500 py-3 text-sm font-black text-slate-950 disabled:opacity-50">Save &amp; Use Link</button>
    ${savedLinks.length > 0 ? `<div class="border-t border-slate-800 pt-2.5 space-y-1.5">
      <p class="text-[10px] font-bold uppercase text-slate-400">Saved Links (${savedLinks.length})</p>
      <div class="max-h-32 overflow-y-auto space-y-1.5">
        ${savedLinks.map((lk) => `<button type="button" data-ml-saved="${esc(lk.id)}" class="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-left">
          <p class="font-bold text-white truncate">${esc(lk.recipient_name || lk.full_address || "Map Link")}</p>
          <p class="text-[10px] text-sky-400 truncate">${esc(lk.map_url)}</p>
        </button>`).join("")}
      </div>
    </div>` : ""}
  </div>`;
  document.body.appendChild(ov);

  const inp = ov.querySelector("#ml-input") as HTMLTextAreaElement;
  const lblInp = ov.querySelector("#ml-label") as HTMLInputElement;
  const errEl = ov.querySelector("#ml-err") as HTMLElement;
  const goBtn = ov.querySelector("#ml-go") as HTMLButtonElement;
  const saveChk = ov.querySelector("#ml-save-chk") as HTMLInputElement;
  const showErr = (msg: string) => {
    errEl.textContent = msg;
    errEl.classList.remove("hidden");
  };

  ov.querySelector("#ml-close")?.addEventListener("click", () => ov.remove());
  ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
  ov.querySelectorAll<HTMLButtonElement>("[data-ml-target]").forEach((btn) => {
    btn.onclick = () => {
      target = btn.dataset.mlTarget === "drop" ? "drop" : "pickup";
      ov.querySelectorAll<HTMLButtonElement>("[data-ml-target]").forEach((b) => {
        const isPick = b.dataset.mlTarget === "pickup";
        const active = b.dataset.mlTarget === target;
        b.className = active
          ? `rounded-xl py-2 font-black ${isPick ? "bg-emerald-500 text-slate-950" : "bg-red-500 text-white"}`
          : "rounded-xl py-2 font-black border border-slate-700 bg-slate-950 text-slate-300";
      });
    };
  });
  ov.querySelectorAll<HTMLButtonElement>("[data-ml-saved]").forEach((sbBtn) => {
    sbBtn.onclick = async () => {
      const lk = savedLinks.find((x) => x.id === sbBtn.dataset.mlSaved);
      if (!lk) return;
      ov.remove();
      await useSavedMapLink(target, lk);
    };
  });
  ov.querySelector("#ml-paste")?.addEventListener("click", async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt?.trim()) {
        inp.value = txt.trim();
        errEl.classList.add("hidden");
      } else {
        toast("Clipboard empty hai — box mein long-press karke paste karein.");
      }
    } catch {
      toast("Box mein long-press karke Paste karein.");
      inp.focus();
    }
  });
  goBtn.onclick = async () => {
    const val = inp.value.trim();
    const customLabel = stripPlusCodes(lblInp.value.trim());
    if (!val) {
      showErr("Pehle Google Maps share link paste karein.");
      return;
    }
    const directUrl = extractFirstHttpUrl(val);
    errEl.classList.add("hidden");
    goBtn.disabled = true;
    goBtn.textContent = "Saving link...";
    try {
      if (directUrl) {
        const resolved = await resolveMapLink(directUrl);
        const displayAddr = customLabel || resolved?.address || "Google Maps Link";
        if (saveChk.checked && state.profile?.id) {
          const latSave = resolved && isIndiaLatLng(resolved.lat, resolved.lng) ? Number(resolved.lat) : 0;
          const lngSave = resolved && isIndiaLatLng(resolved.lat, resolved.lng) ? Number(resolved.lng) : 0;
          await sb.from("customer_addresses").insert({
            customer_id: state.profile.id,
            label: "MapLink",
            location_type: "MapLink",
            title_tag: "Map Link",
            recipient_name: displayAddr,
            phone: state.profile.phone || "",
            state: resolved?.state || null,
            city: resolved?.city || null,
            road_colony: resolved?.road_colony || null,
            full_address: displayAddr,
            map_url: directUrl,
            lat: latSave,
            lng: lngSave,
          });
          await loadSavedAddresses();
        }
        ov.remove();
        if (resolved && isIndiaLatLng(resolved.lat, resolved.lng)) {
          await applyResolvedMapPin(
            target,
            {
              lat: Number(resolved.lat),
              lng: Number(resolved.lng),
              address: displayAddr,
              mapUrl: directUrl,
              state: resolved.state,
              city: resolved.city,
              road_colony: resolved.road_colony,
            },
            false
          );
          return;
        }
        // Fallback: save link directly even if short link didn't return coordinates (no blocking area popup!)
        if (target === "pickup") state.pendingPickupMapUrl = directUrl;
        else state.pendingDropMapUrl = directUrl;
        toast(saveChk.checked ? "Google Maps link Saved Links mein save ho gaya! 🔗" : "Google Maps link save ho gaya! 🔗");
        render();
        return;
      }

      // Non-HTTP input (e.g. direct lat,lng / geo:) — normal pin mode
      const pin = await resolveMapLink(val);
      if (!pin) {
        showErr("Valid Google Maps share link paste karein.");
        return;
      }
      if (customLabel) pin.address = customLabel;
      ov.remove();
      await applyResolvedMapPin(target, pin, false);
    } finally {
      goBtn.disabled = false;
      goBtn.textContent = "Save & Use Link";
    }
  };
  setTimeout(() => inp.focus(), 60);
}

async function useSavedMapLink(target: "pickup" | "drop", lk: any) {
  const url = String(lk?.map_url || "").trim();
  const label = stripPlusCodes(lk?.recipient_name || lk?.full_address || "Google Maps Link") || "Google Maps Link";
  if (!url) return;
  let lat = Number(lk.lat);
  let lng = Number(lk.lng);
  if (!isIndiaLatLng(lat, lng)) {
    toast("Loading Google Maps link...");
    const resolved = await resolveMapLink(url);
    if (resolved && isIndiaLatLng(resolved.lat, resolved.lng)) {
      lat = resolved.lat;
      lng = resolved.lng;
      // Cache resolved coordinates back on the saved link for instant reuse next time!
      if (lk.id && state.profile?.id) {
        void sb.from("customer_addresses").update({ lat, lng }).eq("id", lk.id).eq("customer_id", state.profile.id);
        lk.lat = lat;
        lk.lng = lng;
      }
    }
  }
  if (isIndiaLatLng(lat, lng)) {
    await applyResolvedMapPin(target, { lat, lng, address: label, mapUrl: url }, false);
  } else {
    if (target === "pickup") state.pendingPickupMapUrl = url;
    else state.pendingDropMapUrl = url;
    state.tab = "book";
    toast(`"${label}" link attached! 🔗`);
    render();
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<any> {
  const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
  const tid = ac ? window.setTimeout(() => ac.abort(), timeoutMs) : 0;
  try {
    const res = await fetch(url, ac ? { signal: ac.signal } : undefined);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    if (tid) window.clearTimeout(tid);
  }
}

let pendingSharedDetail: any = null;

async function reverseAddr(lat: number, lng: number): Promise<string> {
  if (!isValidLatLng(lat, lng)) return "Current Location";
  if (CONFIG.OLA_MAPS_KEY) {
    const oj = await fetchJsonWithTimeout(
      `https://api.olamaps.io/places/v1/reverse-geocode?latlng=${lat},${lng}&api_key=${encodeURIComponent(CONFIG.OLA_MAPS_KEY)}`
    );
    const oa = oj?.results?.[0]?.formatted_address;
    if (oa && !isCoordLikeText(oa)) return String(oa).trim();
  }
  const nd = await fetchJsonWithTimeout(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat}&lon=${lng}`
  );
  if (nd?.display_name && !isCoordLikeText(nd.display_name)) {
    return String(nd.display_name).split(",").slice(0, 4).join(",").trim();
  }
  const pd = await fetchJsonWithTimeout(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`);
  const p = pd?.features?.[0]?.properties;
  if (p) {
    const lbl = [p.name, p.suburb, p.city, p.state].filter(Boolean).join(", ");
    if (lbl && !isCoordLikeText(lbl)) return lbl;
  }
  const bd = await fetchJsonWithTimeout(
    `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`
  );
  if (bd) {
    const lbl = [bd.locality, bd.city, bd.principalSubdivision].filter(Boolean).join(", ");
    if (lbl && !isCoordLikeText(lbl)) return lbl;
  }
  return "Pinned Location";
}

async function reverseAddrParts(lat: number, lng: number): Promise<{ full_address: string; state: string; city: string; road_colony: string }> {
  if (!isValidLatLng(lat, lng)) {
    return { full_address: "", state: "", city: "", road_colony: "" };
  }
  const nd = await fetchJsonWithTimeout(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat}&lon=${lng}`
  );
  if (nd) {
    const ad = nd?.address || {};
    const road_colony = [ad.road, ad.neighbourhood, ad.suburb, ad.residential, ad.hamlet, ad.locality].filter(Boolean).slice(0, 2).join(", ");
    const city = String(ad.city || ad.town || ad.village || ad.county || ad.state_district || "").trim();
    const st = String(ad.state || "").trim();
    const full = nd?.display_name && !isCoordLikeText(nd.display_name)
      ? String(nd.display_name).split(",").slice(0, 5).join(",").trim()
      : [road_colony, city, st].filter(Boolean).join(", ");
    if (full || st || city || road_colony) {
      return { full_address: full || "Pinned Location", state: st, city, road_colony };
    }
  }
  const bd = await fetchJsonWithTimeout(
    `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`
  );
  if (bd) {
    const road_colony = String(bd.locality || "").trim();
    const city = String(bd.city || bd.locality || "").trim();
    const st = String(bd.principalSubdivision || "").trim();
    const full = [road_colony, city !== road_colony ? city : "", st].filter(Boolean).join(", ");
    if (full) {
      return { full_address: full, state: st, city, road_colony };
    }
  }
  const fallback = await reverseAddr(lat, lng);
  return { full_address: safeAddrText(fallback, "Pinned Location"), state: "", city: "", road_colony: "" };
}

async function loadSavedAddresses() {
  if (!state.profile?.id) return;
  const r = await sb.from("customer_addresses").select("*").eq("customer_id", state.profile.id).order("created_at", { ascending: false });
  if (r.data) {
    state.savedAddresses = r.data;
    custFoodApkState.savedAddresses = r.data;
  }
}

async function openSaveGpsModal(
  lat: number,
  lng: number,
  knownAddress?: string,
  existing?: any,
  prefill?: { state?: string; city?: string; road_colony?: string; map_url?: string }
) {
  if (!isValidLatLng(lat, lng)) {
    toast("No valid GPS location yet — tap ↻ GPS or select area!");
    return;
  }
  if (existing) {
    if (!isValidLatLng(existing.lat, existing.lng)) {
      toast("This saved address has invalid GPS — detect live GPS and save again.");
      return;
    }
    state.addrEditingId = existing.id;
    state.addrDraft = {
      lat: Number(existing.lat),
      lng: Number(existing.lng),
      location_type: existing.location_type || existing.label || "Home",
      title_tag: existing.title_tag || "Self",
      recipient_name: existing.recipient_name || state.profile?.full_name || "",
      phone: existing.phone || state.profile?.phone || "",
      state: existing.state || "",
      city: existing.city || "",
      road_colony: existing.road_colony || "",
      full_address: safeAddrText(existing.full_address, ""),
      map_url: existing.map_url || "",
    };
    state.addrModalOpen = true;
    render();
    return;
  }
  state.addrEditingId = "";
  state.addrDraft = {
    lat,
    lng,
    location_type: "Home",
    title_tag: "Self",
    recipient_name: state.profile?.full_name || "",
    phone: state.profile?.phone || "",
    state: prefill?.state || "",
    city: prefill?.city || "",
    road_colony: prefill?.road_colony || "",
    full_address: isCoordLikeText(knownAddress) ? "" : stripPlusCodes(String(knownAddress || "")),
    map_url: prefill?.map_url || "",
  };
  state.addrModalOpen = true;
  render();
  if (!state.addrDraft.state || !state.addrDraft.city || !state.addrDraft.full_address) {
    const parts = await reverseAddrParts(lat, lng);
    if (state.addrModalOpen && !state.addrEditingId && Math.abs(state.addrDraft.lat - lat) < 0.0001) {
      if (!state.addrDraft.state) state.addrDraft.state = parts.state;
      if (!state.addrDraft.city) state.addrDraft.city = parts.city;
      if (!state.addrDraft.road_colony) state.addrDraft.road_colony = parts.road_colony;
      if (!state.addrDraft.full_address || isCoordLikeText(state.addrDraft.full_address)) {
        state.addrDraft.full_address = safeAddrText(parts.full_address, "Pinned Location");
      }
      render();
    }
  }
}

async function handleSharedLocationPayload(detail: any) {
  if (!detail) return;
  if (!state.authLoaded || !state.profile) {
    pendingSharedDetail = detail;
    return;
  }
  let lat = Number(detail.lat);
  let lng = Number(detail.lng);
  let resolvedPrefill: { state?: string; city?: string; road_colony?: string } | undefined;
  let resolvedAddress = "";

  if (!isValidLatLng(lat, lng)) {
    const parsed = parseSharedCoordsJs(detail.raw);
    if (parsed) {
      lat = parsed.lat;
      lng = parsed.lng;
    }
  }
  // Server-side resolver for maps.app.goo.gl, goo.gl/maps, share.google, ?cid= & WhatsApp links
  if (!isValidLatLng(lat, lng)) {
    const rawCandidate = String(detail.raw || detail.query || "").trim();
    if (rawCandidate && (looksLikeMapLinkOrCoords(rawCandidate) || /https?:\/\//i.test(rawCandidate))) {
      toast("Converting shared Google Maps link...");
      const resolved = await resolveMapLink(rawCandidate);
      if (resolved && isValidLatLng(resolved.lat, resolved.lng)) {
        lat = resolved.lat;
        lng = resolved.lng;
        resolvedAddress = safeAddrText(resolved.address, "");
        resolvedPrefill = {
          state: resolved.state,
          city: resolved.city,
          road_colony: resolved.road_colony,
        };
      }
    }
  }
  if (!isValidLatLng(lat, lng) && detail.query && String(detail.query).trim().length >= 2 && !/^https?:\/\//i.test(String(detail.query).trim())) {
    try {
      const hits = await searchPlaces(String(detail.query).trim());
      const top = hits.find((h) => isValidLatLng(h.lat, h.lng));
      if (top) {
        lat = top.lat;
        lng = top.lng;
      }
    } catch {}
  }
  if (!isValidLatLng(lat, lng)) {
    toast("Location nahi mili — Link button ya map pin use karein.");
    state.tab = "book";
    state.editPickup = true;
    render();
    return;
  }
  const addr = safeAddrText(resolvedAddress || await reverseAddr(lat, lng), String(detail.query || "Pinned Location"));
  gpsRunSeq++;
  lastPickupAccuracy = null;
  state.pickup = { lat, lng, address: addr };
  state.gpsStatus = "ready";
  state.gpsError = "";
  state.editPickup = false;
  state.tab = "book";
  if (state.drop) await calcRoute();
  toast("Location loaded! Fill details to save address.");
  await openSaveGpsModal(lat, lng, addr, undefined, resolvedPrefill);
}

async function searchPlaces(q: string): Promise<PlaceResult[]> {
  const nearLat = state.pickup?.lat ?? null;
  const nearLng = state.pickup?.lng ?? null;
  if (CONFIG.OLA_MAPS_KEY) {
    try {
      const u =
        `https://api.olamaps.io/places/v1/autocomplete?input=${encodeURIComponent(q)}&api_key=${encodeURIComponent(CONFIG.OLA_MAPS_KEY)}` +
        (nearLat != null && nearLng != null ? `&location=${nearLat},${nearLng}` : "");
      const res = await fetch(u);
      const j = await res.json();
      const preds = (j.predictions || [])
        .slice(0, 6)
        .map((pr: any) => {
          const loc = pr.geometry?.location;
          if (!loc) return null;
          const sf = pr.structured_formatting || {};
          return {
            label: pr.description,
            mainText: sf.main_text || pr.description,
            subText: sf.secondary_text || "",
            lat: loc.lat,
            lng: loc.lng,
            distanceKm:
              typeof pr.distance_meters === "number"
                ? Number((pr.distance_meters / 1000).toFixed(1))
                : nearLat != null && nearLng != null
                  ? haversineKm(nearLat, nearLng, loc.lat, loc.lng)
                  : null,
          } as PlaceResult;
        })
        .filter(Boolean) as PlaceResult[];
      if (preds.length > 0) return preds;
    } catch {}
  }

  let out: PlaceResult[] = [];
  try {
    const r = await fetch(
      `https://photon.komoot.io/api/?limit=6&bbox=68.1,6.5,97.4,37.1&zoom=16&q=${encodeURIComponent(q)}` +
        (nearLat != null && nearLng != null ? `&lat=${nearLat}&lon=${nearLng}` : "")
    );
    const d = await r.json();
    out = (d.features || []).map((ft: any) => {
      const pr = ft.properties || {};
      const co = ft.geometry.coordinates;
      const main = pr.name || pr.street || pr.suburb || pr.city || "Place";
      const sub = [pr.suburb, pr.city, pr.state].filter(Boolean).join(", ");
      return {
        label: [main, sub].filter(Boolean).join(", "),
        mainText: main,
        subText: sub,
        lat: co[1],
        lng: co[0],
        distanceKm: nearLat != null && nearLng != null ? haversineKm(nearLat, nearLng, co[1], co[0]) : null,
      };
    });
  } catch {}

  if (out.length === 0) {
    try {
      const nr = await fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=in&limit=6&q=${encodeURIComponent(q)}`
      );
      const nd = await nr.json();
      out = (nd || []).map((it: any) => {
        const parts = String(it.display_name || "").split(",").map((s) => s.trim());
        return {
          label: parts.slice(0, 4).join(", "),
          mainText: parts[0] || q,
          subText: parts.slice(1, 4).join(", "),
          lat: Number(it.lat),
          lng: Number(it.lon),
          distanceKm:
            nearLat != null && nearLng != null ? haversineKm(nearLat, nearLng, Number(it.lat), Number(it.lon)) : null,
        };
      });
    } catch {}
  }

  if (nearLat != null) {
    out.sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
  }
  return out;
}

function earlyEndBreakdownHtml(hr: any): string {
  const bookedKm = Number(hr.distance_km || 0);
  const actualKm = Number(hr.actual_distance_km || 0);
  const finalFare = Number(hr.fare_amount || 0);
  const origFare = Number(hr.original_fare_amount || 0);
  const isEarly =
    (actualKm > 0 && bookedKm > 0 && actualKm < bookedKm - 0.2) ||
    (origFare > 0 && origFare > finalFare + 0.5);
  if (!isEarly) return "";
  const shownKm = actualKm > 0 ? actualKm : bookedKm;
  const pct = bookedKm > 0 ? Math.min(100, Math.max(5, Math.round((shownKm / bookedKm) * 100))) : 100;
  const saved = origFare > finalFare ? Math.round((origFare - finalFare) * 100) / 100 : 0;
  return `
    <div class="mt-2 rounded-2xl border border-amber-400/40 bg-gradient-to-r from-amber-500/15 via-emerald-500/15 to-sky-500/15 p-3 space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-amber-300">⚡ Early End · Fare Recalculated</span>
        ${saved > 0 ? `<span class="rounded-full bg-emerald-500/25 px-2.5 py-0.5 text-[10px] font-black text-emerald-200">Saved ₹${saved}</span>` : ""}
      </div>
      <div class="flex items-end justify-between gap-3">
        <div>
          <p class="text-[10px] font-bold uppercase text-slate-300">Final Fare Paid</p>
          <p class="font-mono text-xl font-black leading-tight text-emerald-300">₹${finalFare.toFixed(0)}${origFare > finalFare ? ` <span class="ml-1 text-xs font-semibold text-slate-400 line-through">₹${origFare.toFixed(0)}</span>` : ""}</p>
        </div>
        <div class="text-right">
          <p class="text-[10px] font-bold uppercase text-sky-300">Distance Driven</p>
          <p class="font-mono text-sm font-black text-white">${shownKm.toFixed(1)} <span class="text-[11px] font-semibold text-slate-400">/ ${bookedKm.toFixed(1)} km</span></p>
        </div>
      </div>
      <div class="space-y-1">
        <div class="h-2 w-full overflow-hidden rounded-full bg-slate-900/90">
          <div class="h-full rounded-full bg-gradient-to-r from-amber-400 via-emerald-400 to-sky-400" style="width:${pct}%"></div>
        </div>
        <p class="text-[10px] font-semibold text-slate-300">${pct}% of booked route completed</p>
      </div>
    </div>`;
}

// Converged high-accuracy GPS locator: accuracy-gated watchPosition (never lets a coarse cell jump win)
let lastPickupAccuracy: number | null = null;
let gpsRunSeq = 0;

function formatGpsBadge(): string {
  if (state.gpsStatus === "detecting") {
    return `<span class="text-[10px] font-semibold text-sky-400">Locating GPS...</span>`;
  }
  if (state.pickup?.mapUrl) {
    return `<span class="text-[10px] font-bold text-sky-300">🔗 Direct Google Maps Link attached</span>`;
  }
  if (lastPickupAccuracy == null || !state.pickup) return "";
  // Hide GPS accuracy labels from customer for a clean experience
  return "";
}

async function getInstantGpsFix(): Promise<{ lat: number; lng: number; accuracy: number } | null> {
  if (isNative) {
    try {
      const fast = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: 1800,
        maximumAge: 15000,
      });
      if (fast?.coords && isValidLatLng(fast.coords.latitude, fast.coords.longitude)) {
        return {
          lat: fast.coords.latitude,
          lng: fast.coords.longitude,
          accuracy: Number(fast.coords.accuracy || 999),
        };
      }
    } catch {}
  }
  if (!navigator.geolocation) return null;
  return new Promise((resolve) => {
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          isValidLatLng(pos.coords.latitude, pos.coords.longitude)
            ? resolve({
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                accuracy: Number(pos.coords.accuracy || 999),
              })
            : resolve(null),
        () => resolve(null),
        { enableHighAccuracy: false, timeout: 1800, maximumAge: 15000 }
      );
    } catch {
      resolve(null);
    }
  });
}

async function getFreshGpsFallbackFix(highAccuracy: boolean): Promise<{ lat: number; lng: number; accuracy: number } | null> {
  if (isNative) {
    try {
      const res = await Geolocation.getCurrentPosition({
        enableHighAccuracy: highAccuracy,
        timeout: highAccuracy ? 4500 : 3500,
        maximumAge: 0,
      });
      if (res?.coords && isValidLatLng(res.coords.latitude, res.coords.longitude)) {
        return {
          lat: res.coords.latitude,
          lng: res.coords.longitude,
          accuracy: Number(res.coords.accuracy || 999),
        };
      }
    } catch {}
  }
  if (!navigator.geolocation) return null;
  return new Promise((resolve) => {
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          isValidLatLng(pos.coords.latitude, pos.coords.longitude)
            ? resolve({
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                accuracy: Number(pos.coords.accuracy || 999),
              })
            : resolve(null),
        () => resolve(null),
        { enableHighAccuracy: highAccuracy, timeout: highAccuracy ? 4500 : 3500, maximumAge: 0 }
      );
    } catch {
      resolve(null);
    }
  });
}

async function streamConvergedGpsFix(
  maxWaitMs: number,
  isCancelled: () => boolean,
  onBetter: (fix: { lat: number; lng: number; accuracy: number }) => void
): Promise<{ lat: number; lng: number; accuracy: number } | null> {
  if (isNative) {
    return new Promise((resolve) => {
      let best: { lat: number; lng: number; accuracy: number } | null = null;
      let settled = false;
      let capWatchId: string | null = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearInterval(cancelCheck);
        if (capWatchId !== null) {
          void Geolocation.clearWatch({ id: capWatchId }).catch(() => {});
        }
        resolve(best);
      };
      const timer = window.setTimeout(finish, maxWaitMs);
      const cancelCheck = window.setInterval(() => {
        if (isCancelled()) {
          window.clearTimeout(timer);
          finish();
        }
      }, 250);
      void Geolocation.watchPosition(
        { enableHighAccuracy: true, timeout: maxWaitMs, maximumAge: 0 },
        (pos, err) => {
          if (isCancelled()) {
            window.clearTimeout(timer);
            finish();
            return;
          }
          if (err || !pos?.coords || settled) return;
          if (!isValidLatLng(pos.coords.latitude, pos.coords.longitude)) return;
          const acc = Number(pos.coords.accuracy || 999);
          const candidate = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: acc };
          if (!best || acc < best.accuracy) {
            best = candidate;
            onBetter(candidate);
          }
          if (acc <= 18) {
            window.clearTimeout(timer);
            finish();
          }
        }
      )
        .then((id) => {
          if (settled || isCancelled()) {
            void Geolocation.clearWatch({ id }).catch(() => {});
          } else {
            capWatchId = id;
          }
        })
        .catch(() => {
          window.clearTimeout(timer);
          finish();
        });
    });
  }
  if (!navigator.geolocation) return null;
  return new Promise((resolve) => {
    let best: { lat: number; lng: number; accuracy: number } | null = null;
    let settled = false;
    let watchId: number | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearInterval(cancelCheck);
      if (watchId !== null) {
        try { navigator.geolocation.clearWatch(watchId); } catch {}
      }
      resolve(best);
    };
    const timer = window.setTimeout(finish, maxWaitMs);
    const cancelCheck = window.setInterval(() => {
      if (isCancelled()) {
        window.clearTimeout(timer);
        finish();
      }
    }, 250);
    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (isCancelled()) {
            window.clearTimeout(timer);
            finish();
            return;
          }
          if (!isValidLatLng(pos.coords.latitude, pos.coords.longitude)) return;
          const acc = Number(pos.coords.accuracy || 999);
          const candidate = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: acc };
          if (!best || acc < best.accuracy) {
            best = candidate;
            onBetter(candidate);
          }
          if (acc <= 18) {
            window.clearTimeout(timer);
            finish();
          }
        },
        () => {},
        { enableHighAccuracy: true, timeout: maxWaitMs, maximumAge: 0 }
      );
    } catch {
      window.clearTimeout(timer);
      finish();
    }
  });
}

async function detectGps(forceFresh = false) {
  const mySeq = ++gpsRunSeq;
  const isCancelled = () => mySeq !== gpsRunSeq;
  const prevPickup = state.pickup ? { ...state.pickup } : null;

  if (forceFresh) {
    // Always exit manual Edit mode so Refresh GPS actually updates the pickup field!
    state.editPickup = false;
    lastPickupAccuracy = null;
    state.gpsStatus = "detecting";
    state.gpsError = "";
    render();
  } else {
    state.gpsStatus = "detecting";
    state.gpsError = "";
    renderPickupHeaderOnly();
  }

  let appliedAcc = forceFresh ? Infinity : lastPickupAccuracy ?? Infinity;
  let gotFreshFix = false;

  const applyCoords = async (lat: number, lng: number, accuracy: number, showPinFirst = false) => {
    if (isCancelled() || (!forceFresh && state.editPickup) || !isValidLatLng(lat, lng)) return;
    // Strict accuracy gate: never overwrite a sharp fix with a coarser cell-tower jump
    if (accuracy > appliedAcc && appliedAcc <= 150) return;
    appliedAcc = accuracy;
    lastPickupAccuracy = accuracy;
    gotFreshFix = true;

    const movedFar =
      !state.pickup ||
      haversineKm(state.pickup.lat, state.pickup.lng, lat, lng) > 0.04;

    if (showPinFirst) {
      // NEVER copy the old manual far pickup address when GPS moves to a new location!
      state.pickup = {
        lat,
        lng,
        address: movedFar
          ? "Resolving current address..."
          : safeAddrText(state.pickup?.address, "Current Location"),
      };
      state.gpsStatus = "ready";
      state.gpsError = "";
      render();
    }
    const addr = safeAddrText(await reverseAddr(lat, lng), "Current Location");
    if (isCancelled() || (!forceFresh && state.editPickup)) return;
    // Only apply resolved address if this fix is still the best one
    if (accuracy > appliedAcc) return;
    state.pickup = { lat, lng, address: addr };
    state.gpsStatus = "ready";
    state.gpsError = "";
    if (state.drop) await calcRoute();
    render();
  };

  try {
    if (isNative) {
      try {
        await Geolocation.requestPermissions();
      } catch {}
    }

    if (!forceFresh) {
      // Quick initial preview ONLY if reasonably accurate (<= 120m — skip wild 1km cell-tower jumps)
      const fast = await getInstantGpsFix();
      if (fast && fast.accuracy <= 120 && !isCancelled()) {
        void applyCoords(fast.lat, fast.lng, fast.accuracy, true);
      }
    }

    // Converge on real hardware satellite GPS (stops early at <= 18m accuracy)
    let best = await streamConvergedGpsFix(forceFresh ? 6500 : 6000, isCancelled, (better) => {
      if (isCancelled() || (!forceFresh && state.editPickup)) return;
      if (better.accuracy < appliedAcc) {
        void applyCoords(better.lat, better.lng, better.accuracy, forceFresh || !state.pickup || better.accuracy <= 50);
      }
    });

    if (isCancelled()) return;

    // Indoors fallback: if watchPosition gave no fix, force a fresh getCurrentPosition (high-acc then network)
    if (!best) {
      best = await getFreshGpsFallbackFix(true);
    }
    if (isCancelled()) return;
    if (!best) {
      best = await getFreshGpsFallbackFix(false);
    }
    if (isCancelled()) return;

    if (best) {
      await applyCoords(best.lat, best.lng, best.accuracy, true);
      if (forceFresh && !isCancelled()) {
        const m = Math.round(best.accuracy);
        toast(
          m <= 80
            ? `Current GPS updated! (±${m}m)`
            : `GPS refreshed (±${m}m) — khuli jagah par aur accurate lock milega.`
        );
      }
      return;
    }

    if (gotFreshFix && state.pickup) {
      state.gpsStatus = "ready";
      render();
      return;
    }

    // No fresh GPS fix at all: restore previous pickup if any, and tell the user clearly!
    if (prevPickup) {
      state.pickup = prevPickup;
      state.gpsStatus = "ready";
      state.gpsError = "";
      render();
      if (forceFresh) {
        toast("GPS signal nahi mila — Phone Location/GPS ON karke dobara Refresh dabayein.");
      }
      return;
    }

    throw new Error("GPS unavailable");
  } catch {
    if (isCancelled()) return;
    state.gpsStatus = "error";
    state.gpsError = "Enable GPS or tap Edit Pickup";
    if (forceFresh) toast("GPS unavailable — Phone Location/GPS ON karein.");
    render();
  }
}

function renderPickupHeaderOnly() {
  const el = document.getElementById("pickup-display");
  if (el && !state.editPickup) {
    el.textContent =
      state.gpsStatus === "detecting"
        ? "Detecting GPS..."
        : state.pickup?.address || state.gpsError || "Enable GPS or tap Edit Pickup";
  }
}

async function calcRoute() {
  const p = state.pickup;
  const d = state.drop;
  if (!p || !d) return;
  const fb = haversineKm(p.lat, p.lng, d.lat, d.lng);
  state.routeInfo = { km: fb, min: Math.max(3, Math.round((fb / 26) * 60)), src: "Est." };
  try {
    const r = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${p.lng},${p.lat};${d.lng},${d.lat}?overview=simplified&geometries=geojson`
    );
    const j = await r.json();
    const rt = j?.routes?.[0];
    if (rt?.distance) {
      state.routeInfo = {
        km: Number((rt.distance / 1000).toFixed(2)),
        min: Math.max(2, Math.round(rt.duration / 60)),
        src: "Road",
      };
    }
  } catch {}
}

// ===================== MAPLIBRE GL + OLA VECTOR + OSM FALLBACK =====================
function getOsmRasterStyle(): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        attribution: "© OpenStreetMap",
      },
    },
    layers: [{ id: "osm-tiles", type: "raster", source: "osm" }],
  };
}

function createPinEl(label: string, bg: string, fg: string): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:28px;height:28px;border-radius:9999px;background:${bg};color:${fg};font-weight:900;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #020617;box-shadow:0 4px 12px rgba(0,0,0,0.45);`;
  el.textContent = label;
  return el;
}

function isLocationFresh(lastLocationAt?: string | null): boolean {
  if (!lastLocationAt) return false;
  const ts = Date.parse(lastLocationAt);
  return Number.isFinite(ts) && Date.now() - ts <= 3 * 60 * 1000;
}

function updateRiderMarkerOnly() {
  if (!state.map) return;
  const own = state.assignedOwner;
  if (!own || own.current_lat == null || own.current_lng == null || !isLocationFresh(own.last_location_at)) {
    if (state.riderMarker) {
      state.riderMarker.remove();
      state.riderMarker = null;
    }
    return;
  }
  if (!state.riderMarker) {
    const el = document.createElement("div");
    el.innerHTML =
      '<div style="position:relative;display:flex;align-items:center;justify-content:center;width:36px;height:36px;"><span style="position:absolute;inset:0;border-radius:9999px;background:rgba(16,185,129,0.35);animation:crwo-ping 1.5s infinite;"></span><span style="position:relative;width:28px;height:28px;border-radius:9999px;background:#020617;border:2px solid #34d399;color:#34d399;font-size:11px;font-weight:900;display:flex;align-items:center;justify-content:center;">R</span></div>';
    state.riderMarker = new maplibregl.Marker({ element: el })
      .setLngLat([own.current_lng, own.current_lat])
      .addTo(state.map);
  } else {
    state.riderMarker.setLngLat([own.current_lng, own.current_lat]);
  }
}

function syncMapMarkersAndRoute() {
  const map = state.map;
  if (!map) return;
  const p = state.activeRide
    ? { lat: state.activeRide.pickup_lat, lng: state.activeRide.pickup_lng }
    : state.pickup;
  const d = state.activeRide
    ? { lat: state.activeRide.drop_lat, lng: state.activeRide.drop_lng }
    : state.drop;

  if (state.pickupMarker) { state.pickupMarker.remove(); state.pickupMarker = null; }
  if (state.dropMarker) { state.dropMarker.remove(); state.dropMarker = null; }

  const bounds = new maplibregl.LngLatBounds();
  if (p) {
    state.pickupMarker = new maplibregl.Marker({ element: createPinEl("P", "#10b981", "#020617") })
      .setLngLat([p.lng, p.lat])
      .addTo(map);
    bounds.extend([p.lng, p.lat]);
  }
  if (d) {
    state.dropMarker = new maplibregl.Marker({ element: createPinEl("D", "#ef4444", "#ffffff") })
      .setLngLat([d.lng, d.lat])
      .addTo(map);
    bounds.extend([d.lng, d.lat]);
  }

  const drawRoute = () => {
    try {
      const data: GeoJSON.FeatureCollection = {
        type: "FeatureCollection",
        features:
          p && d
            ? [
                {
                  type: "Feature",
                  properties: {},
                  geometry: { type: "LineString", coordinates: [[p.lng, p.lat], [d.lng, d.lat]] },
                },
              ]
            : [],
      };
      const src = map.getSource("crwo-route") as maplibregl.GeoJSONSource | undefined;
      if (src) {
        src.setData(data);
      } else if (map.isStyleLoaded()) {
        map.addSource("crwo-route", { type: "geojson", data });
        map.addLayer({
          id: "crwo-route-line",
          type: "line",
          source: "crwo-route",
          paint: { "line-color": "#10b981", "line-width": 4, "line-dasharray": [2, 2] },
        });
      }
    } catch {}
  };

  if (map.isStyleLoaded()) drawRoute();
  else map.once("load", drawRoute);

  if (p && d) {
    map.fitBounds(bounds, { padding: 42, maxZoom: 15, duration: 300 });
  } else if (p) {
    map.flyTo({ center: [p.lng, p.lat], zoom: 15, duration: 300 });
  }
  updateRiderMarkerOnly();
}

function mountMap() {
  const box = document.getElementById("free-map");
  if (!box) return;
  if (state.map) {
    try { state.map.remove(); } catch {}
    state.map = null;
    state.pickupMarker = null;
    state.dropMarker = null;
    state.riderMarker = null;
  }

  const p = state.activeRide
    ? { lat: state.activeRide.pickup_lat, lng: state.activeRide.pickup_lng }
    : state.pickup;
  const center: [number, number] = p ? [p.lng, p.lat] : [77.209, 28.6139];

  const olaStyle =
    state.theme === "light"
      ? "https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json"
      : "https://api.olamaps.io/tiles/vector/v1/styles/default-dark-standard/style.json";

  let fellBack = false;
  const map = new maplibregl.Map({
    container: box,
    style: CONFIG.OLA_MAPS_KEY ? olaStyle : getOsmRasterStyle(),
    center,
    zoom: p ? 14.5 : 11,
    attributionControl: false,
    transformRequest: (url) => {
      if (url.includes("api.olamaps.io") && CONFIG.OLA_MAPS_KEY && !url.includes("api_key=")) {
        const sep = url.includes("?") ? "&" : "?";
        return { url: `${url}${sep}api_key=${encodeURIComponent(CONFIG.OLA_MAPS_KEY)}` };
      }
      return { url };
    },
  });

  map.on("error", (ev: any) => {
    const st = ev?.error?.status;
    const isFatalStyle = !map.isStyleLoaded() && (st === 401 || st === 403 || st === 404 || st >= 500 || !st);
    if (!fellBack && isFatalStyle) {
      fellBack = true;
      try {
        map.setStyle(getOsmRasterStyle());
      } catch {}
    }
  });

  if (!state.activeRide) {
    map.on("click", async (ev) => {
      const { lat, lng } = ev.lngLat;
      toast("Setting Drop...");
      const lbl = await reverseAddr(lat, lng);
      state.drop = {
        lat,
        lng,
        address: lbl,
        mapUrl: state.pendingDropMapUrl || state.drop?.mapUrl,
      };
      state.pendingDropMapUrl = "";
      if (state.pickup) await calcRoute();
      render();
    });
  }

  state.map = map;
  syncMapMarkersAndRoute();
}

// ===================== UI RENDERERS =====================
function headerHtml(): string {
  return `
    <header class="safe-top surface-base sticky top-0 z-50 border-b border-emerald-500/15 bg-slate-950/95 backdrop-blur-lg">
      <div class="flex h-14 w-full items-center justify-between gap-2 px-3">
        <div class="flex items-center gap-2">
          <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500 text-slate-950">${ICONS.zap}</span>
          <div>
            <span class="block text-sm font-black text-white leading-tight">CRWO</span>
            <span class="block text-[10px] font-semibold text-emerald-400">0% Commission</span>
          </div>
        </div>
        <div class="flex items-center gap-1.5">
          <a href="tel:112" class="rounded-xl border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-bold text-red-400">SOS 112</a>
          <button id="btn-theme" type="button" aria-label="Toggle Theme" class="surface-card inline-flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/30 bg-slate-900 text-emerald-300">
            ${state.theme === "light" ? ICONS.moon : ICONS.sun}
          </button>
          <select id="sel-lang" aria-label="Language" class="surface-card h-8 max-w-[78px] truncate rounded-xl border border-emerald-500/30 bg-slate-900 px-2 text-[11px] font-semibold text-emerald-300 outline-none">
            ${LANGS.map((l) => `<option value="${l.code}"${state.lang === l.code ? ' selected="selected"' : ""}>${esc(l.label)}</option>`).join("")}
          </select>
          ${
            state.profile
              ? `<button id="btn-logout" type="button" aria-label="Sign Out" class="surface-card inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-400">${ICONS.logout}</button>`
              : ""
          }
        </div>
      </div>
    </header>
  `;
}

function bottomNavHtml(): string {
  if (!state.profile) return "";
  const t = tr();
  const hasRideOrParcel = Boolean(state.activeRide || parcelState.activeParcel);
  const hasFoodActive = custFoodApkState.orders.some((o) =>
    ["received", "preparing", "ready", "assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"].includes(o.status)
  );
  const tabs: { id: "book" | "history" | "profile" | "food"; icon: string; label: string; live?: boolean }[] = [
    { id: "book", icon: ICONS.nav, label: t.book, live: hasRideOrParcel },
    { id: "history", icon: ICONS.history, label: t.history },
    { id: "profile", icon: ICONS.user, label: t.profile },
    { id: "food", icon: `<span class="text-sm leading-none">🍔</span>`, label: "Food", live: hasFoodActive },
  ];
  return `
    <nav class="safe-bottom surface-base fixed bottom-0 left-0 right-0 z-50 border-t border-slate-800 bg-slate-950/95 backdrop-blur-lg">
      <div class="grid grid-cols-4 h-14">
        ${tabs
          .map((tb) => {
            const act = state.tab === tb.id;
            return `<button type="button" data-tab="${tb.id}" class="relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
              act ? "text-emerald-400" : "text-slate-400"
            }">${tb.live ? `<span class="absolute right-4 top-1.5 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-slate-950 animate-pulse"></span>` : ""}${tb.icon}<span>${esc(tb.label)}</span></button>`;
          })
          .join("")}
      </div>
    </nav>
  `;
}

function authHtml(): string {
  const t = tr();
  const m = state.authMode;
  return `
    <div class="mx-auto w-full max-w-md px-4 py-8">
      <div class="surface-card rounded-3xl border border-emerald-500/25 bg-slate-900/90 p-6 shadow-2xl space-y-5">
        <div class="text-center">
          <div class="relative mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/15">
            ${state.authBusy ? '<span class="absolute -inset-1 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent"></span>' : ""}
            ${ICONS.shield}
          </div>
          <h1 class="text-xl font-black text-white">CRWO Ride Login</h1>
          <p class="mt-1 text-xs text-slate-400">0% Commission • Direct Cash or UPI • Fair Fares</p>
        </div>
        <div class="grid grid-cols-2 rounded-xl border border-slate-800 bg-slate-950 p-1">
          <button type="button" data-amode="signin" class="rounded-lg py-2 text-xs font-bold ${m === "signin" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}">${esc(t.signIn)}</button>
          <button type="button" data-amode="signup" class="rounded-lg py-2 text-xs font-bold ${m === "signup" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}">${esc(t.signUp)}</button>
        </div>
        <form id="auth-form" class="space-y-3">
          ${
            m === "signup"
              ? '<input name="full_name" required placeholder="Full Name" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"/>' +
                '<input name="phone" type="tel" required placeholder="Mobile Number (10 digits)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"/>'
              : ""
          }
          <input name="email" type="email" required placeholder="Email Address" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"/>
          <input name="password" type="password" minlength="6" required placeholder="Password (min 6 chars)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"/>
          <p id="auth-err" class="hidden rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400"></p>
          <button type="submit" ${state.authBusy ? "disabled" : ""} class="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950">
            ${
              state.authBusy
                ? '<span class="h-4 w-4 animate-spin rounded-full border-2 border-slate-950 border-t-transparent"></span><span>Please wait...</span>'
                : m === "signin"
                  ? esc(t.signIn)
                  : esc(t.signUp)
            }
          </button>
        </form>
      </div>

      <div class="surface-card mt-5 rounded-3xl border border-emerald-500/20 bg-slate-900/75 p-4 space-y-3">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">${ICONS.shield}</span>
            <div>
              <p class="text-xs font-extrabold text-white tracking-wide">Safe &amp; Slow Ride Alert</p>
              <p class="text-[10px] text-emerald-400 font-semibold">सुरक्षित सफर • ट्रैफिक नियमों का पालन करें</p>
            </div>
          </div>
          <span class="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">CRWO Care</span>
        </div>

        <div class="grid grid-cols-2 gap-2.5 text-[11px]">
          <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950/80 p-3 space-y-1">
            <p class="font-bold text-amber-300">Slow Ride, Safe Life</p>
            <p class="text-[10px] leading-relaxed text-slate-400">धीमी और सुरक्षित रफ्तार रखें — जल्दी से ज़्यादा आपकी सुरक्षा ज़रूरी है।</p>
          </div>
          <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950/80 p-3 space-y-1">
            <p class="font-bold text-emerald-300">Helmet &amp; Seatbelt</p>
            <p class="text-[10px] leading-relaxed text-slate-400">बाइक पर हेलमेट और कैब में सीटबेल्ट ज़रूर लगाएं, हर राइड में।</p>
          </div>
          <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950/80 p-3 space-y-1">
            <p class="font-bold text-sky-300">Traffic Signal Rules</p>
            <p class="text-[10px] leading-relaxed text-slate-400">रेड लाइट न तोड़ें, रॉन्ग साइड न चलें और पैदल यात्रियों को रास्ता दें।</p>
          </div>
          <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950/80 p-3 space-y-1">
            <p class="font-bold text-pink-300">100% Fair &amp; SOS 112</p>
            <p class="text-[10px] leading-relaxed text-slate-400">₹0 कमीशन सीधा ओनर को • किसी भी इमरजेंसी में 1-Tap SOS 112।</p>
          </div>
        </div>
      </div>
    </div>
  `;
}

function activeRideHtml(): string {
  const r = state.activeRide;
  const own = state.assignedOwner;
  const t = tr();
  const steps = ["searching", "accepted", "arrived", "started", "completed"];
  const idx = steps.indexOf(r.status);
  return `
    <div class="mx-auto w-full max-w-xl px-3 py-4 space-y-4">
      <div class="surface-card rounded-3xl border border-emerald-500/25 bg-slate-900 p-4 space-y-3">
        <div class="flex items-center justify-between">
          <span class="rounded-full bg-emerald-500/15 px-3 py-1 text-[10px] font-bold uppercase text-emerald-400">${esc(r.status)}</span>
          <span class="font-mono text-lg font-black text-emerald-400">₹${esc(r.fare_amount)}</span>
        </div>
        ${
          idx < 3
            ? `<div class="flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-emerald-950/30 px-4 py-3">
                <div><p class="text-[11px] font-bold uppercase text-emerald-300">Start Ride OTP</p><p class="text-[10px] text-slate-400">Share only with assigned owner</p></div>
                <p class="font-mono text-2xl font-black tracking-[0.25em] text-emerald-400">${esc(r.otp_code)}</p>
              </div>`
            : ""
        }
        <div class="grid grid-cols-5 gap-1.5">
          ${steps
            .map(
              (s, i) =>
                `<div class="text-center"><div class="h-2 rounded-full ${i <= idx ? "bg-emerald-400" : "bg-slate-800"}"></div><p class="mt-1 text-[9px] uppercase ${i <= idx ? "text-emerald-400 font-bold" : "text-slate-500"}">${s}</p></div>`
            )
            .join("")}
        </div>
      </div>
      <div id="free-map" class="border border-emerald-500/20 bg-slate-900"></div>
      ${
        own
          ? `<div class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-4 space-y-3">
              <div class="flex items-center justify-between gap-3">
                <div class="flex min-w-0 items-center gap-3">
                  ${
                    own.avatar_url
                      ? `<img src="${esc(own.avatar_url)}" alt="${esc(own.full_name || "Captain")}" class="h-14 w-14 shrink-0 rounded-2xl border-2 border-emerald-500/40 object-cover shadow-md" />`
                      : `<div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 border-emerald-500/30 bg-emerald-500/15 text-lg font-black text-emerald-300">${esc((own.full_name || "C").trim().charAt(0).toUpperCase())}</div>`
                  }
                  <div class="min-w-0">
                    <p class="text-[10px] font-bold uppercase tracking-wider text-emerald-400">Vehicle Owner</p>
                    <h3 class="truncate text-lg font-bold leading-tight text-white">${esc(own.full_name)}</h3>
                    <p class="truncate text-xs text-slate-400">${esc(own.vehicle_type || "")} • ${esc(own.vehicle_number || "")}</p>
                  </div>
                </div>
                <div class="flex shrink-0 flex-col items-end gap-1.5">
                  <button id="btn-fav" type="button" class="whitespace-nowrap rounded-xl border border-pink-500/40 bg-pink-500/10 px-3 py-1.5 text-xs font-bold text-pink-300">${state.isFavorite ? "♥ Favorite" : "Save Owner"}</button>
                  ${
                    state.ownerStats
                      ? `<p class="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">★ ${
                          state.ownerStats.count > 0 ? `${state.ownerStats.avg.toFixed(1)} (${state.ownerStats.count})` : "New"
                        } · ${state.ownerStats.completed} Rides</p>`
                      : ""
                  }
                </div>
              </div>
              <div class="grid grid-cols-2 gap-2">
                ${own.phone ? `<a href="tel:${esc(own.phone)}" class="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2.5 text-xs font-bold text-emerald-400">${ICONS.phone} Call</a>` : ""}
                ${own.upi_id ? `<button id="btn-copy-upi" type="button" class="surface-base rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-semibold text-white truncate px-2">${esc(own.upi_id)}</button>` : ""}
              </div>
              ${
                r.status === "arrived" || r.status === "started"
                  ? `<a href="${gmapUrl(r.drop_lat, r.drop_lng)}" class="block w-full rounded-xl border border-sky-500/40 bg-sky-500/15 py-2.5 text-center text-xs font-bold text-sky-400">Navigate to Drop (Google Maps)</a>`
                  : ""
              }
              ${(() => {
                const origFare = Number(r.fare_amount || 0);
                const bookedKm = Number(r.distance_km || 0);
                let earlyFare = origFare;
                let drvKm = bookedKm;
                let isEarly = false;
                const oLat = Number(own.current_lat || 0);
                const oLng = Number(own.current_lng || 0);
                const pLat = Number(r.pickup_lat || 0);
                const pLng = Number(r.pickup_lng || 0);
                if (r.status === "started" && oLat && oLng && pLat && pLng && bookedKm > 0) {
                  drvKm = Math.round(haversineKm(pLat, pLng, oLat, oLng) * 1.25 * 10) / 10;
                  if (drvKm >= 0.3 && drvKm < bookedKm * 0.85) {
                    const minF = r.vehicle_type === "cab" ? 60 : r.vehicle_type === "auto" ? 30 : 20;
                    earlyFare = Math.min(origFare, Math.max(minF, Math.round(origFare * (drvKm / bookedKm))));
                    isEarly = earlyFare < origFare;
                  }
                }
                return renderCustomerProofPaySectionHtml({
                  table: "rides",
                  row: r,
                  owner: own,
                  origFare,
                  earlyFare,
                  drvKm,
                  bookedKm,
                  isEarly,
                  allowPay: r.status !== "completed" && r.status !== "cancelled",
                });
              })()}
            </div>`
          : ""
      }
      ${
        own && r.status !== "completed"
          ? `<div class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-4 space-y-2">
              <p class="text-xs font-bold text-white">In-App Privacy Chat</p>
              <div id="chat-box" class="max-h-36 overflow-y-auto space-y-1.5 text-xs">
                ${
                  state.chatMsgs.filter((m) => !String(m.message || "").startsWith("__CRWO_RATING__:")).length === 0
                    ? '<p class="text-slate-500">Say hello...</p>'
                    : state.chatMsgs
                        .filter((m) => !String(m.message || "").startsWith("__CRWO_RATING__:"))
                        .map((m) => {
                          const me = state.profile && m.sender_id === state.profile.id;
                          return `<div class="${me ? "text-right" : "text-left"}"><span class="inline-block rounded-xl px-3 py-1.5 ${me ? "bg-emerald-500 text-slate-950 font-semibold" : "surface-base bg-slate-950 text-white"}">${esc(m.message)}</span></div>`;
                        })
                        .join("")
                }
              </div>
              <form id="chat-form" class="flex gap-2">
                <input id="chat-inp" placeholder="Type message..." class="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"/>
                <button type="submit" class="rounded-xl bg-emerald-500 px-3.5 text-xs font-black text-slate-950">Send</button>
              </form>
            </div>`
          : ""
      }
      <div class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-4 text-xs space-y-2">
        <div class="flex justify-between"><span class="text-slate-400">Distance</span><span class="font-bold text-white">${esc(r.distance_km)} km</span></div>
        <div class="flex justify-between"><span class="text-slate-400">Company Commission</span><span class="font-bold text-emerald-400">₹0 (0%)</span></div>
        <div class="flex justify-between"><span class="text-slate-400">Payment Mode</span><span class="font-bold ${r.payment_mode === "online_paid" ? "text-sky-300" : "text-white"}">${r.payment_verified_by_rider ? "Online Paid (Verified ✓)" : r.payment_mode === "online_paid" ? "Online Proof Uploaded ✓" : "Cash / Direct UPI"}</span></div>
        ${
          r.status === "completed"
            ? `<div class="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-center space-y-2">
                <p class="text-xs font-bold text-amber-300">${state.ratedRides[r.id] ? `Thanks! You rated ${state.ratedRides[r.id]}★` : "Rate Your Owner / Rider"}</p>
                <div class="flex justify-center gap-2">
                  ${[1, 2, 3, 4, 5]
                    .map((n) => {
                      const active = (state.ratedRides[r.id] || 0) >= n;
                      return `<button type="button" data-rate-owner="${n}" class="h-9 w-9 rounded-xl border ${active ? "border-amber-400 bg-amber-400 text-slate-950" : "border-slate-700 bg-slate-950 text-slate-400"} text-base font-black">★</button>`;
                    })
                    .join("")}
                </div>
              </div>
              <button id="btn-new-ride" type="button" class="mt-2 w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950">${esc(t.another)}</button><button id="btn-q-done" type="button" class="w-full rounded-xl border border-amber-500/35 bg-amber-500/10 py-2.5 text-xs font-bold text-amber-300">Help / Raise Query</button>`
            : idx < 3
              ? `<button id="btn-cancel-ride" type="button" class="mt-2 w-full rounded-xl border border-red-500/35 bg-red-500/10 py-2.5 text-xs font-bold text-red-400">${esc(t.cancel)}</button>`
              : ""
        }
      </div>
    </div>
  `;
}

function mainTabsHtml(): string {
  const t = tr();
  if (state.tab === "food") {
    return renderCustomerFoodTabHtml(state.pickup);
  }
  if (state.tab === "history") {
    const doneCnt = state.history.filter((x) => x.status === "completed").length;
    const spent = state.history
      .filter((x) => x.status === "completed")
      .reduce((s, x) => s + Number(x.fare_amount || 0), 0);
    return `
      <div class="mx-auto w-full max-w-xl px-3 py-4 space-y-4">
        <div class="grid grid-cols-2 gap-3">
          <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-4"><p class="text-[10px] font-bold uppercase text-slate-400">Completed Rides</p><p class="mt-1 font-mono text-2xl font-black text-emerald-400">${doneCnt}</p></div>
          <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-4"><p class="text-[10px] font-bold uppercase text-slate-400">Total Spent</p><p class="mt-1 font-mono text-2xl font-black text-white">₹${spent}</p></div>
        </div>
        <div class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div class="flex items-center justify-between"><h2 class="text-sm font-bold text-white">Ride History (${state.history.length})</h2><button id="btn-hist-ref" type="button" class="text-xs font-bold text-emerald-400">Refresh</button></div>
          ${
            state.history.length === 0
              ? '<p class="py-8 text-center text-xs text-slate-500">No rides yet.</p>'
              : state.history
                  .map((hr) => {
                    const isD = hr.status === "completed";
                    return `<div class="surface-base rounded-2xl border border-slate-800 bg-slate-950 p-3.5 space-y-1.5">
                      <div class="flex items-center justify-between"><span class="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${isD ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300"}">${esc(hr.status)} · ${esc(hr.vehicle_type)}</span><span class="font-mono text-sm font-black text-emerald-400">₹${esc(hr.fare_amount)}</span></div>
                      <p class="text-xs text-slate-400 truncate">• ${esc(hr.pickup_address)}</p>
                      <p class="text-xs text-white truncate">• ${esc(hr.drop_address)}</p>
                      ${earlyEndBreakdownHtml(hr)}
                      <div class="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-800 text-[11px] text-slate-400"><span class="min-w-0 flex-1 leading-snug pr-1">${fmtDate(hr.created_at)} · Total: ${Number(hr.actual_distance_km > 0 ? hr.actual_distance_km : hr.distance_km || 0).toFixed(1)} km</span><div class="flex shrink-0 items-center gap-2"><button type="button" data-qride="${esc(hr.id)}" class="whitespace-nowrap rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 font-bold text-amber-300">Help / Query</button><button type="button" data-rebook="${esc(hr.id)}" class="whitespace-nowrap rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 font-bold text-emerald-300">Rebook</button></div></div>
                    </div>`;
                  })
                  .join("")
          }
        </div>
      </div>
    `;
  }

  if (state.tab === "profile") {
    const savedPhone =
      state.profile.phone ||
      localStorage.getItem(`crwo_saved_phone_${state.profile.id}`) ||
      "";
    const isPhoneHidden =
      localStorage.getItem(`crwo_hide_phone_${state.profile.id}`) === "1" || !state.profile.phone;
    return `
      <div class="mx-auto w-full max-w-xl px-3 py-4 space-y-4">
        <form id="prof-form" class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-5 space-y-3">
          <div class="flex items-center justify-between"><h2 class="text-base font-bold text-white">My Profile</h2><span class="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">0% Comm. Member</span></div>
          <input name="full_name" required value="${esc(state.profile.full_name)}" placeholder="Full Name" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"/>
          <input name="phone" value="${esc(savedPhone)}" placeholder="Phone" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"/>
          <label class="surface-base flex items-start gap-3 rounded-2xl border ${isPhoneHidden ? "border-emerald-500/50 bg-emerald-500/10" : "border-slate-800 bg-slate-950"} p-3 cursor-pointer">
            <input id="chk-hide-phone" name="hide_phone" type="checkbox" ${isPhoneHidden ? "checked" : ""} class="mt-0.5 h-4 w-4 accent-emerald-500 rounded"/>
            <div class="text-xs leading-snug">
              <p class="font-bold text-white">Hide Mobile Number from Riders (Privacy Mode)</p>
              <p class="mt-0.5 text-[11px] text-slate-400">ON करने पर राइडर को आपका नंबर और Call बटन नहीं दिखेगा — सिर्फ सुरक्षित इन-ऐप चैट काम करेगी।</p>
            </div>
          </label>
          <button type="submit" class="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950">Save Profile</button>
        </form>
        <div class="surface-card rounded-3xl border border-emerald-500/25 bg-slate-900 p-5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-bold text-white">📍 Saved Addresses (${getSavedGpsAddresses().length})</h3>
            <button id="btn-prof-save-cur" type="button" class="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-black text-emerald-300">+ Save GPS</button>
          </div>
          ${
            getSavedGpsAddresses().length === 0
              ? '<p class="text-xs text-slate-500">No saved addresses yet. Use "Save" on Book page or share a WhatsApp location into CRWO.</p>'
              : `<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">${getSavedGpsAddresses()
                  .map((a) => {
                    const typ = a.location_type || a.label || "Home";
                    const tag = a.title_tag || "Self";
                    return `<div class="surface-base rounded-2xl border border-slate-800 bg-slate-950 p-3 text-xs space-y-2">
                      <div class="flex flex-wrap items-center justify-between gap-1">
                        <div class="flex flex-wrap items-center gap-1">
                          <span class="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[9px] font-black uppercase text-emerald-300">${esc(typ)}</span>
                          <span class="rounded-full bg-amber-500/20 px-2 py-0.5 text-[9px] font-black text-amber-300">${esc(tag)}</span>
                        </div>
                        <span class="font-mono text-[9px] text-slate-500">🔒 ${Number(a.lat).toFixed(4)}, ${Number(a.lng).toFixed(4)}</span>
                      </div>
                      <div class="space-y-0.5">
                        <p class="font-bold text-white truncate">${esc(a.recipient_name || state.profile.full_name || "Customer")}${a.phone ? ` · ${esc(a.phone)}` : ""}</p>
                        <p class="text-[11px] text-slate-300 line-clamp-2">${esc(a.full_address || "")}</p>
                        <p class="text-[10px] text-slate-400 truncate">${[a.road_colony, a.city, a.state].filter(Boolean).map(esc).join(", ")}</p>
                      </div>
                      <div class="flex gap-1.5 pt-1">
                        <button type="button" data-useaddr="${esc(a.id)}" class="flex-1 rounded-lg bg-emerald-500/15 py-1.5 text-[10px] font-black text-emerald-300">Use Pickup</button>
                        <button type="button" data-editaddr="${esc(a.id)}" class="rounded-lg bg-sky-500/15 px-2.5 py-1.5 text-[10px] font-black text-sky-300">Edit</button>
                        <button type="button" data-deladdr="${esc(a.id)}" class="rounded-lg bg-red-500/15 px-2.5 py-1.5 text-[10px] font-black text-red-300">Delete</button>
                      </div>
                    </div>`;
                  })
                  .join("")}</div>`
          }
        </div>
        <div class="surface-card rounded-3xl border border-sky-500/25 bg-slate-900 p-5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-bold text-white">🔗 Saved Google Maps Links (${getSavedMapLinks().length})</h3>
            <button id="btn-prof-add-link" type="button" class="rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-[10px] font-black text-sky-300">+ Add Link</button>
          </div>
          ${
            getSavedMapLinks().length === 0
              ? '<p class="text-xs text-slate-500">Save your frequent Google Maps share links with a name for 1-tap Pickup/Drop.</p>'
              : `<div class="space-y-2">${getSavedMapLinks()
                  .map((lk) => `<div class="surface-base rounded-2xl border border-slate-800 bg-slate-950 p-3 text-xs space-y-1.5">
                    <p class="font-bold text-white truncate">${esc(lk.recipient_name || lk.full_address || "Map Link")}</p>
                    <a href="${esc(lk.map_url)}" target="_blank" rel="noopener" class="block text-[11px] text-sky-400 underline truncate">${esc(lk.map_url)}</a>
                    <div class="flex gap-1.5 pt-1">
                      <button type="button" data-use-link-pick="${esc(lk.id)}" class="flex-1 rounded-lg bg-emerald-500/15 py-1.5 text-[10px] font-black text-emerald-300">Use Pickup</button>
                      <button type="button" data-use-link-drop="${esc(lk.id)}" class="flex-1 rounded-lg bg-red-500/15 py-1.5 text-[10px] font-black text-red-300">Use Drop</button>
                      <button type="button" data-deladdr="${esc(lk.id)}" class="rounded-lg bg-slate-800 px-2.5 py-1.5 text-[10px] font-bold text-red-300">Delete</button>
                    </div>
                  </div>`)
                  .join("")}</div>`
          }
        </div>
        <div class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-5 space-y-2">
          <h3 class="text-sm font-bold text-white">Favorite Owners (${state.favs.length})</h3>
          ${
            state.favs.length === 0
              ? '<p class="text-xs text-slate-500">Save trusted owners after any ride.</p>'
              : state.favs
                  .map((fv) => {
                    const o = fv.profiles || {};
                    return `<div class="surface-base flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs"><div><strong class="text-white">${esc(o.full_name || "Owner")}</strong><p class="text-[11px] text-slate-400">${esc(o.vehicle_type || "")} · ${esc(o.vehicle_number || "")}</p></div><button type="button" data-delfav="${esc(fv.id)}" class="text-red-400 font-bold text-[11px]">Remove</button></div>`;
                  })
                  .join("")
          }
        </div>
      </div>
    `;
  }

  const km = state.routeInfo ? state.routeInfo.km : 0;
  const pickupText =
    state.gpsStatus === "detecting"
      ? "Detecting GPS..."
      : state.pickup && isValidLatLng(state.pickup.lat, state.pickup.lng)
        ? safeAddrText(state.pickup.address, "Current Location")
        : state.gpsError || "Enable GPS or tap Edit Pickup";

  return `
    <div class="mx-auto w-full max-w-xl px-3 py-4 space-y-3">
      ${renderServiceSwitchHtml()}
      <div><h1 class="text-xl font-black text-white">${parcelState.mode === "parcel" ? "Send a Parcel" : esc(t.whereTo)}</h1><p class="text-xs text-slate-400">${esc(t.sub)}</p></div>
      <div class="surface-card rounded-3xl border border-emerald-500/20 bg-slate-900 p-4 space-y-3">
        <div>
          <div class="mb-1 flex items-center justify-between gap-1 flex-nowrap">
            <span class="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold uppercase text-emerald-400 whitespace-nowrap">${ICONS.gps} Pickup</span>
            <div class="flex items-center gap-1 flex-nowrap shrink-0">
              <button id="btn-edit-pick" type="button" class="whitespace-nowrap rounded-md border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-[9px] font-bold text-slate-300">${state.editPickup ? "Done" : "Edit"}</button>
              <button id="btn-map-link" type="button" class="whitespace-nowrap rounded-md border border-sky-400/40 bg-sky-500/10 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">🔗 Link</button>
              <button id="btn-save-gps" type="button" class="whitespace-nowrap rounded-md border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">💾 Save</button>
              <button id="btn-gps" type="button" ${state.gpsStatus === "detecting" ? "disabled" : ""} class="whitespace-nowrap rounded-md border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400 disabled:opacity-60">${state.gpsStatus === "detecting" ? "..." : "↻ GPS"}</button>
            </div>
          </div>
          ${
            !state.editPickup
              ? `<div id="pickup-display" class="surface-base rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white truncate">${esc(pickupText)}</div>`
              : `<input id="inp-pick" value="${esc(state.pickup ? state.pickup.address : "")}" placeholder="Search pickup area or paste link..." class="w-full rounded-xl border border-emerald-500/40 bg-slate-950 px-3 py-2 text-sm text-white"/><div id="pick-res" class="mt-1 space-y-1"></div>`
          }
          ${formatGpsBadge() ? `<div class="mt-1 px-0.5">${formatGpsBadge()}</div>` : ""}
        </div>
        <div>
          <div class="flex items-center justify-between gap-1">
            <span class="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-red-400 whitespace-nowrap">${ICONS.pin} ${esc(t.drop)}</span>
            <button id="btn-drop-link" type="button" class="whitespace-nowrap rounded-md border border-sky-400/40 bg-sky-500/10 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">🔗 Link</button>
          </div>
          <input id="inp-drop" value="${esc(state.drop ? state.drop.address : "")}" placeholder="Search destination or paste Map link..." class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"/>
          ${state.drop?.mapUrl || state.pendingDropMapUrl ? `<p class="mt-1 px-0.5 text-[10px] font-bold text-sky-300">🔗 Direct Drop Link attached${state.pendingDropMapUrl && !state.drop ? " — pick area on map/search for km" : ""}</p>` : ""}
          <div id="drop-res" class="mt-1 space-y-1"></div>
        </div>
      </div>
      <div class="space-y-1">
        <span class="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-0.5 text-[10px] font-semibold text-emerald-300">${ICONS.pin} Tap anywhere on map to set Drop</span>
        <div id="free-map" class="border border-emerald-500/20 bg-slate-900"></div>
      </div>
      ${
        state.routeInfo
          ? `<div class="flex justify-between rounded-2xl border border-emerald-500/25 bg-emerald-950/25 px-4 py-2 text-xs"><strong class="text-white">${state.routeInfo.km} km · ~${state.routeInfo.min} min</strong><span class="font-semibold text-emerald-400">${state.routeInfo.src}</span></div>`
          : ""
      }
      ${
        parcelState.mode === "parcel"
          ? renderParcelFormSectionHtml(state.routeInfo ? km : null)
          : `<div class="space-y-2">
        ${(["bike", "auto", "cab"] as VehicleType[])
          .map((v) => {
            const c = state.rateCards[v];
            const act = state.vehicle === v;
            const price = state.routeInfo ? calcFare(km, v) : null;
            return `<button type="button" data-veh="${v}" class="surface-card flex w-full items-center justify-between rounded-2xl border p-3.5 text-left ${act ? "border-emerald-500 bg-emerald-500/15" : "border-slate-800 bg-slate-900"}">
              <div class="flex items-center gap-3">${ICONS[v]}<div><p class="text-sm font-bold text-white">${esc(t[v])} <span class="ml-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-400">${esc(t.zeroComm)}</span></p><p class="text-[10px] text-slate-400">₹${c.base_fare} + ₹${c.per_km_rate}/km (Min ₹${c.min_fare})</p></div></div>
              <p class="text-base font-black text-emerald-400">${price != null ? `₹${price}` : `Min ₹${c.min_fare}`}</p>
            </button>`;
          })
          .join("")}
      </div>
      <button id="btn-book" type="button" ${!state.pickup || !state.drop || !state.routeInfo || state.bookingBusy ? "disabled" : ""} class="w-full rounded-2xl bg-emerald-500 py-4 text-base font-black text-slate-950 shadow-xl disabled:opacity-50">
        ${state.bookingBusy ? "Booking..." : state.routeInfo ? `${esc(t.bookBtn)} ${esc(t[state.vehicle])} · ₹${calcFare(km, state.vehicle)}` : esc(t.pickLoc)}
      </button>`
      }
    </div>
  `;
}

function render() {
  const app = document.getElementById("app");
  if (!app) return;
  const body = !state.authLoaded
    ? '<div class="py-24 text-center text-sm text-slate-400">Loading CRWO...</div>'
    : !state.profile
      ? authHtml()
      : state.tab === "book" && parcelState.activeParcel
        ? renderActiveParcelCustomerHtml(state.profile.id)
        : state.tab === "book" && state.activeRide
          ? activeRideHtml()
          : mainTabsHtml();

  app.innerHTML = `${headerHtml()}<main class="crwo-main">${body}</main>${bottomNavHtml()}`;
  bindEvents();
  if (state.profile) {
    bindCustomerParcelEvents(sb, state.profile, state.pickup, state.drop, state.routeInfo, toast, render);
    if (state.tab === "food") {
      bindCustomerFoodApkEvents(sb, state.profile, state.pickup, toast, render);
    }
  }
  const existingAddrOv = document.getElementById("crwo-addr-modal-ov");
  existingAddrOv?.remove();
  if (state.addrModalOpen) {
    const d = state.addrDraft;
    const ov = document.createElement("div");
    ov.id = "crwo-addr-modal-ov";
    ov.className = "fixed inset-0 z-[9998] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm overflow-y-auto";
    ov.innerHTML = `<form id="save-addr-form" class="w-full max-w-sm rounded-3xl border border-emerald-500/40 bg-slate-900 p-5 space-y-2.5 text-xs shadow-2xl my-auto">
      <div class="flex items-center justify-between">
        <div>
          <p class="text-[10px] font-black uppercase text-emerald-400">📍 ${state.addrEditingId ? "Update Saved Address" : "Save GPS Address"}</p>
          <h3 class="text-sm font-black text-white">Address Details</h3>
        </div>
        <button id="addr-mod-x" type="button" class="text-xs font-bold text-slate-400">Close</button>
      </div>
      <div class="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 flex items-center justify-between">
        <span class="text-[10px] font-bold text-slate-400">🔒 Locked GPS (Non-editable)</span>
        <span class="font-mono text-[10px] font-black text-emerald-300">${Number(d.lat).toFixed(5)}, ${Number(d.lng).toFixed(5)}</span>
      </div>
      <div>
        <label class="mb-1 block text-[10px] font-bold uppercase text-slate-400">Type of Location</label>
        <div class="grid grid-cols-3 gap-1.5">
          ${["Home", "Office", "Others"].map((tp) => `<button type="button" data-addr-type="${tp}" class="rounded-xl py-2 font-black ${d.location_type === tp ? "bg-emerald-500 text-slate-950" : "border border-slate-700 bg-slate-950 text-slate-300"}">${tp}</button>`).join("")}
        </div>
      </div>
      <div>
        <label class="mb-1 block text-[10px] font-bold uppercase text-slate-400">Title (For Whom)</label>
        <select id="addr-title-tag" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-bold text-white">
          ${["Self", "Mother", "Father", "Sister", "Brother", "Friend"].map((tg) => `<option value="${tg}"${d.title_tag === tg ? " selected" : ""}>${tg}</option>`).join("")}
        </select>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="addr-name" required value="${esc(d.recipient_name)}" placeholder="Name *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
        <input id="addr-phone" required value="${esc(d.phone)}" placeholder="Phone *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="addr-state" value="${esc(d.state)}" placeholder="State" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
        <input id="addr-city" value="${esc(d.city)}" placeholder="City" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
      </div>
      <input id="addr-colony" value="${esc(d.road_colony)}" placeholder="Colony / Road / Area" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
      <textarea id="addr-full" rows="2" required placeholder="Full Address *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white">${esc(d.full_address)}</textarea>
      <button type="submit" ${state.addrBusy ? "disabled" : ""} class="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950 disabled:opacity-50">${state.addrBusy ? "Saving..." : state.addrEditingId ? "Update Address" : "Save Address"}</button>
    </form>`;
    document.body.appendChild(ov);
    document.getElementById("addr-mod-x")?.addEventListener("click", () => { state.addrModalOpen = false; render(); });
    ov.querySelectorAll<HTMLElement>("[data-addr-type]").forEach((btn) => {
      btn.onclick = () => { state.addrDraft.location_type = btn.dataset.addrType || "Home"; render(); };
    });
    document.getElementById("addr-title-tag")?.addEventListener("change", (e) => { state.addrDraft.title_tag = (e.target as HTMLSelectElement).value; });
    document.getElementById("addr-name")?.addEventListener("input", (e) => { state.addrDraft.recipient_name = (e.target as HTMLInputElement).value; });
    document.getElementById("addr-phone")?.addEventListener("input", (e) => { state.addrDraft.phone = (e.target as HTMLInputElement).value; });
    document.getElementById("addr-state")?.addEventListener("input", (e) => { state.addrDraft.state = (e.target as HTMLInputElement).value; });
    document.getElementById("addr-city")?.addEventListener("input", (e) => { state.addrDraft.city = (e.target as HTMLInputElement).value; });
    document.getElementById("addr-colony")?.addEventListener("input", (e) => { state.addrDraft.road_colony = (e.target as HTMLInputElement).value; });
    document.getElementById("addr-full")?.addEventListener("input", (e) => { state.addrDraft.full_address = (e.target as HTMLTextAreaElement).value; });
    document.getElementById("save-addr-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.profile?.id) return;
      if (!isValidLatLng(state.addrDraft.lat, state.addrDraft.lng)) {
        toast("Invalid location — tap ↻ GPS or select area!");
        return;
      }
      state.addrBusy = true;
      render();
      try {
        const payload = {
          customer_id: state.profile.id,
          label: state.addrDraft.location_type,
          location_type: state.addrDraft.location_type,
          title_tag: state.addrDraft.title_tag,
          recipient_name: state.addrDraft.recipient_name.trim(),
          phone: state.addrDraft.phone.trim(),
          state: state.addrDraft.state.trim() || null,
          city: state.addrDraft.city.trim() || null,
          road_colony: state.addrDraft.road_colony.trim() || null,
          full_address: state.addrDraft.full_address.trim(),
          lat: Number(state.addrDraft.lat),
          lng: Number(state.addrDraft.lng),
          map_url: state.addrDraft.map_url || null,
        };
        const res = state.addrEditingId
          ? await sb.from("customer_addresses").update(payload).eq("id", state.addrEditingId).eq("customer_id", state.profile.id)
          : await sb.from("customer_addresses").insert(payload);
        if (res.error) { toast(res.error.message); return; }
        state.addrModalOpen = false;
        state.addrEditingId = "";
        await loadSavedAddresses();
        toast("Address saved successfully! 📍");
      } finally {
        state.addrBusy = false;
        render();
      }
    });
  }
  const existingDelOv = document.getElementById("crwo-deladdr-ov");
  existingDelOv?.remove();
  if (state.deleteAddrId) {
    const dov = document.createElement("div");
    dov.id = "crwo-deladdr-ov";
    dov.className = "fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/85 p-5 backdrop-blur-sm";
    dov.innerHTML = `<div class="w-full max-w-xs rounded-3xl border border-red-500/45 bg-slate-900 p-5 text-center space-y-3 shadow-2xl">
      <p class="text-sm font-black text-white">Delete Address?</p>
      <p class="text-xs text-slate-300">Remove this saved GPS address permanently?</p>
      <div class="flex gap-2">
        <button id="deladdr-no" type="button" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-300">Cancel</button>
        <button id="deladdr-yes" type="button" class="flex-1 rounded-xl bg-red-500 py-2.5 text-xs font-black text-white">Delete</button>
      </div>
    </div>`;
    document.body.appendChild(dov);
    document.getElementById("deladdr-no")?.addEventListener("click", () => { state.deleteAddrId = ""; render(); });
    document.getElementById("deladdr-yes")?.addEventListener("click", async () => {
      const id = state.deleteAddrId;
      state.deleteAddrId = "";
      if (id && state.profile?.id) {
        await sb.from("customer_addresses").delete().eq("id", id).eq("customer_id", state.profile.id);
        await loadSavedAddresses();
        toast("Address deleted.");
      }
      render();
    });
  }
  if (state.profile && state.tab === "book" && !parcelState.activeParcel) {
    setTimeout(mountMap, 30);
  }
}

function bindEvents() {
  const bt = document.getElementById("btn-theme");
  if (bt) {
    bt.onclick = () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      localStorage.setItem("crwo_theme", state.theme);
      applyTheme();
      render();
    };
  }
  const sl = document.getElementById("sel-lang") as HTMLSelectElement | null;
  if (sl) {
    sl.onchange = () => {
      state.lang = sl.value;
      localStorage.setItem("crwo_lang", state.lang);
      render();
    };
  }
  const lo = document.getElementById("btn-logout");
  if (lo) {
    lo.onclick = async () => {
      await sb.auth.signOut();
      state.profile = null;
      state.activeRide = null;
      state.assignedOwner = null;
      render();
    };
  }

  document.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => {
    b.onclick = () => {
      const nextTab = b.getAttribute("data-tab") as "book" | "history" | "profile" | "food";
      if (nextTab !== "food") {
        // Minimize full-screen food live tracker whenever customer switches tab so Ride/Parcel/Profile stay freely accessible!
        const activeFo = custFoodApkState.orders.find((o) =>
          ["preparing", "ready", "assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"].includes(o.status)
        );
        if (activeFo) custFoodApkState.overlayDismissedOrderId = activeFo.id;
      }
      state.tab = nextTab;
      render();
      if (state.tab === "food" && state.profile) {
        if (!state.pickup) void detectGps(false);
        void refreshCustomerFoodApk(sb, state.profile.id).then(render);
      }
      if (state.tab !== "book" && !state.histLoaded) {
        state.histLoaded = true;
        void loadExtras().then(render);
      }
    };
  });

  document.querySelectorAll<HTMLElement>("[data-amode]").forEach((b) => {
    b.onclick = () => {
      state.authMode = b.getAttribute("data-amode") as "signin" | "signup";
      render();
    };
  });

  const af = document.getElementById("auth-form") as HTMLFormElement | null;
  if (af) af.onsubmit = handleAuth;

  const bg = document.getElementById("btn-gps");
  if (bg) bg.onclick = () => void detectGps(true);

  const bml = document.getElementById("btn-map-link");
  if (bml) bml.onclick = () => openPasteMapLinkModal("pickup");

  const bdl = document.getElementById("btn-drop-link");
  if (bdl) bdl.onclick = () => openPasteMapLinkModal("drop");

  const bsg = document.getElementById("btn-save-gps");
  if (bsg) {
    bsg.onclick = () => {
      if (!state.pickup) { toast("Detect GPS or pick a location first!"); void detectGps(true); return; }
      void openSaveGpsModal(state.pickup.lat, state.pickup.lng, state.pickup.address, undefined, { map_url: state.pickup.mapUrl });
    };
  }
  const bpal = document.getElementById("btn-prof-add-link");
  if (bpal) bpal.onclick = () => openAddSavedLinkModal();

  document.querySelectorAll<HTMLElement>("[data-use-link-pick]").forEach((b) => {
    b.onclick = () => {
      const lk = getSavedMapLinks().find((x) => x.id === b.dataset.useLinkPick);
      if (lk) void useSavedMapLink("pickup", lk);
    };
  });
  document.querySelectorAll<HTMLElement>("[data-use-link-drop]").forEach((b) => {
    b.onclick = () => {
      const lk = getSavedMapLinks().find((x) => x.id === b.dataset.useLinkDrop);
      if (lk) void useSavedMapLink("drop", lk);
    };
  });

  const bpsc = document.getElementById("btn-prof-save-cur");
  if (bpsc) {
    bpsc.onclick = () => {
      if (!state.pickup) { toast("Go to Book tab & detect GPS first!"); return; }
      void openSaveGpsModal(state.pickup.lat, state.pickup.lng, state.pickup.address, undefined, { map_url: state.pickup.mapUrl });
    };
  }
  document.querySelectorAll<HTMLElement>("[data-useaddr]").forEach((b) => {
    b.onclick = async () => {
      const a = state.savedAddresses.find((x) => x.id === b.dataset.useaddr);
      if (!a) return;
      if (!isValidLatLng(a.lat, a.lng)) {
        toast("Invalid GPS on this saved address — delete and re-save with live GPS.");
        return;
      }
      gpsRunSeq++;
      lastPickupAccuracy = null;
      state.pickup = { lat: Number(a.lat), lng: Number(a.lng), address: safeAddrText(a.full_address, "Saved Location"), mapUrl: a.map_url || undefined };
      state.gpsStatus = "ready";
      state.editPickup = false;
      state.tab = "book";
      if (state.drop) await calcRoute();
      toast(`Pickup set to ${a.location_type || a.label} (${a.title_tag || "Self"})`);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-editaddr]").forEach((b) => {
    b.onclick = () => {
      const a = state.savedAddresses.find((x) => x.id === b.dataset.editaddr);
      if (a) void openSaveGpsModal(Number(a.lat), Number(a.lng), a.full_address, a);
    };
  });
  document.querySelectorAll<HTMLElement>("[data-deladdr]").forEach((b) => {
    b.onclick = () => {
      state.deleteAddrId = b.dataset.deladdr || "";
      render();
    };
  });

  const be = document.getElementById("btn-edit-pick");
  if (be) {
    be.onclick = () => {
      state.editPickup = !state.editPickup;
      render();
    };
  }

  const ip = document.getElementById("inp-pick") as HTMLInputElement | null;
  if (ip) {
    let pt: ReturnType<typeof setTimeout>;
    const resolvePickInput = async (raw: string) => {
      const box = document.getElementById("pick-res");
      const directUrl = extractFirstHttpUrl(raw);
      if (box) {
        box.innerHTML = `<div class="rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-300">Attaching direct Google Maps link...</div>`;
      }
      const pin = await resolveMapLink(raw);
      if (pin) {
        await applyResolvedMapPin("pickup", pin, false);
      } else if (directUrl && state.pickup && isValidLatLng(state.pickup.lat, state.pickup.lng)) {
        await applyResolvedMapPin("pickup", {
          lat: state.pickup.lat,
          lng: state.pickup.lng,
          address: safeAddrText(state.pickup.address, "Google Maps Link"),
          mapUrl: directUrl,
        }, false);
      } else if (box) {
        box.innerHTML = `<div class="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">Pehle ↻ GPS dabayein ya area select karein, phir 🔗 Link se direct link attach karein.</div>`;
      }
    };
    ip.onpaste = () => {
      setTimeout(() => {
        const q = ip.value.trim();
        if (looksLikeMapLinkOrCoords(q)) {
          clearTimeout(pt);
          void resolvePickInput(q);
        }
      }, 40);
    };
    ip.oninput = () => {
      clearTimeout(pt);
      const q = ip.value.trim();
      if (q.length < 3) return;
      if (looksLikeMapLinkOrCoords(q)) {
        const box = document.getElementById("pick-res");
        if (box) {
          box.innerHTML = `<button id="btn-resolve-pick-link" type="button" class="w-full rounded-xl border border-sky-400/50 bg-sky-500/15 px-3 py-2.5 text-left text-xs font-black text-sky-300">🔗 Attach Direct Map Link as Pickup</button>`;
          document.getElementById("btn-resolve-pick-link")?.addEventListener("click", () => void resolvePickInput(q));
        }
        return;
      }
      pt = setTimeout(async () => {
        const list = await searchPlaces(q);
        const box = document.getElementById("pick-res");
        if (!box) return;
        box.innerHTML = list
          .map(
            (it) =>
              `<button type="button" data-plat="${it.lat}" data-plng="${it.lng}" data-plbl="${esc(it.label)}" class="surface-base w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-left text-xs text-white"><strong class="block truncate">${esc(it.mainText)}</strong><span class="block truncate text-[10px] text-slate-400">${esc(it.subText || it.label)}</span></button>`
          )
          .join("");
        box.querySelectorAll<HTMLElement>("[data-plat]").forEach((b) => {
          b.onclick = async () => {
            gpsRunSeq++;
            lastPickupAccuracy = null;
            state.pickup = {
              lat: Number(b.getAttribute("data-plat")),
              lng: Number(b.getAttribute("data-plng")),
              address: safeAddrText(b.getAttribute("data-plbl"), "Pickup Location"),
              mapUrl: state.pendingPickupMapUrl || undefined,
            };
            state.pendingPickupMapUrl = "";
            state.gpsStatus = "ready";
            state.editPickup = false;
            if (state.drop) await calcRoute();
            render();
          };
        });
      }, 220);
    };
  }

  const idr = document.getElementById("inp-drop") as HTMLInputElement | null;
  if (idr) {
    let dt: ReturnType<typeof setTimeout>;
    const resolveDropInput = async (raw: string) => {
      const box = document.getElementById("drop-res");
      const directUrl = extractFirstHttpUrl(raw);
      if (box) {
        box.innerHTML = `<div class="rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-300">Attaching direct Google Maps link...</div>`;
      }
      const pin = await resolveMapLink(raw);
      if (pin) {
        await applyResolvedMapPin("drop", pin, false);
      } else if (directUrl && state.drop && isValidLatLng(state.drop.lat, state.drop.lng)) {
        await applyResolvedMapPin("drop", {
          lat: state.drop.lat,
          lng: state.drop.lng,
          address: safeAddrText(state.drop.address, "Google Maps Link"),
          mapUrl: directUrl,
        }, false);
      } else if (box) {
        box.innerHTML = `<div class="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">Pehle map tap/search se approximate area select karein, phir 🔗 Link se direct link attach karein.</div>`;
      }
    };
    idr.onpaste = () => {
      setTimeout(() => {
        const q = idr.value.trim();
        if (looksLikeMapLinkOrCoords(q)) {
          clearTimeout(dt);
          void resolveDropInput(q);
        }
      }, 40);
    };
    idr.oninput = () => {
      clearTimeout(dt);
      const q = idr.value.trim();
      if (q.length < 3) return;
      if (looksLikeMapLinkOrCoords(q)) {
        const box = document.getElementById("drop-res");
        if (box) {
          box.innerHTML = `<button id="btn-resolve-drop-link" type="button" class="w-full rounded-xl border border-sky-400/50 bg-sky-500/15 px-3 py-2.5 text-left text-xs font-black text-sky-300">🔗 Attach Direct Map Link as Drop</button>`;
          document.getElementById("btn-resolve-drop-link")?.addEventListener("click", () => void resolveDropInput(q));
        }
        return;
      }
      dt = setTimeout(async () => {
        const list = await searchPlaces(q);
        const box = document.getElementById("drop-res");
        if (!box) return;
        box.innerHTML = list
          .map(
            (it) =>
              `<button type="button" data-dlat="${it.lat}" data-dlng="${it.lng}" data-dlbl="${esc(it.label)}" class="surface-base flex w-full items-start justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-left text-xs text-white"><span class="min-w-0"><strong class="block truncate">${esc(it.mainText)}</strong><span class="block truncate text-[10px] text-slate-400">${esc(it.subText || it.label)}</span></span>${it.distanceKm != null ? `<span class="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">${it.distanceKm.toFixed(1)} km</span>` : ""}</button>`
          )
          .join("");
        box.querySelectorAll<HTMLElement>("[data-dlat]").forEach((b) => {
          b.onclick = async () => {
            state.drop = {
              lat: Number(b.getAttribute("data-dlat")),
              lng: Number(b.getAttribute("data-dlng")),
              address: b.getAttribute("data-dlbl") || "",
              mapUrl: state.pendingDropMapUrl || undefined,
            };
            state.pendingDropMapUrl = "";
            if (state.pickup) await calcRoute();
            render();
          };
        });
      }, 220);
    };
  }

  document.querySelectorAll<HTMLElement>("[data-veh]").forEach((b) => {
    b.onclick = () => {
      state.vehicle = b.getAttribute("data-veh") as VehicleType;
      render();
    };
  });

  const bb = document.getElementById("btn-book");
  if (bb) bb.onclick = () => void handleBook();

  const bc = document.getElementById("btn-cancel-ride") as HTMLButtonElement | null;
  if (bc) {
    bc.onclick = () => {
      if (!state.activeRide || bc.disabled || state.cancelling) return;
      const targetId = state.activeRide.id;
      const modal = document.getElementById("modal");
      const presets = [
        "Changed my mind",
        "Rider taking too long",
        "Wrong pickup/drop location",
        "Booked another ride",
        "Price / fare issue",
      ];
      const runCancel = async (reason: string) => {
        if (state.cancelling) return;
        state.cancelling = true;
        bc.disabled = true;
        bc.textContent = "Cancelling...";
        // Tear down poll & realtime BEFORE awaiting DB update so stale callbacks never resurrect this ride
        state.rideSessionSeq += 1;
        clearRideSubscriptions();
        try {
          let res = await sb
            .from("rides")
            .update({
              status: "cancelled",
              cancel_reason: reason,
              cancelled_by: "customer",
            })
            .eq("id", targetId)
            .in("status", ["searching", "accepted", "arrived"])
            .select("*")
            .maybeSingle();
          if (res.error) {
            const em = String(res.error.message || "");
            if (em.includes("cancel_reason") || em.includes("cancelled_by") || res.error.code === "42703") {
              res = await sb
                .from("rides")
                .update({ status: "cancelled" })
                .eq("id", targetId)
                .in("status", ["searching", "accepted", "arrived"])
                .select("*")
                .maybeSingle();
            }
          }
          if (res.error) {
            bc.disabled = false;
            bc.textContent = tr().cancel;
            subscribeRide(targetId);
            toast(res.error.message);
            return;
          }
          if (!res.data) {
            const latest = await sb.from("rides").select("*").eq("id", targetId).maybeSingle();
            if (latest.data && latest.data.status !== "cancelled") {
              state.activeRide = latest.data;
              subscribeRide(targetId);
              toast(latest.data.status === "started" ? "Ride already started — cannot cancel!" : "Ride status updated.");
              render();
              return;
            }
          }
          state.activeRide = null;
          state.assignedOwner = null;
          state.ownerStats = null;
          state.chatMsgs = [];
          toast("Ride cancelled: " + reason);
          render();
          void loadExtras();
        } finally {
          state.cancelling = false;
        }
      };

      if (!modal) {
        toast("Cancel modal unavailable");
        return;
      }
      modal.classList.remove("hidden");
      modal.innerHTML = `
        <div class="w-full max-w-sm rounded-3xl border border-red-500/35 bg-slate-900 p-5 shadow-2xl space-y-3">
          <div class="flex items-center justify-between">
            <div>
              <h3 class="text-sm font-black text-white">Cancel Ride Reason</h3>
              <p class="text-[11px] text-slate-400">Select a reason to cancel instantly</p>
            </div>
            <button id="cm-close" type="button" class="text-xs font-bold text-slate-400">Close</button>
          </div>
          <div class="space-y-1.5">
            ${presets
              .map(
                (rs, i) => `
              <label class="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs text-slate-200">
                <input type="radio" name="crwo_cust_rs" value="${esc(rs)}" ${i === 0 ? "checked" : ""} class="accent-red-500" />
                <span>${esc(rs)}</span>
              </label>`
              )
              .join("")}
          </div>
          <input id="cm-other" placeholder="Other reason (optional)..." class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
          <div class="flex gap-2 pt-1">
            <button id="cm-back" type="button" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-300">Keep Ride</button>
            <button id="cm-ok" type="button" class="flex-1 rounded-xl bg-red-500 py-2.5 text-xs font-black text-white">Confirm Cancel</button>
          </div>
        </div>
      `;
      const closeModal = () => {
        modal.classList.add("hidden");
        modal.innerHTML = "";
      };
      document.getElementById("cm-close")?.addEventListener("click", closeModal);
      document.getElementById("cm-back")?.addEventListener("click", closeModal);
      document.getElementById("cm-ok")?.addEventListener("click", () => {
        const sel = modal.querySelector<HTMLInputElement>('input[name="crwo_cust_rs"]:checked');
        const oth = ((document.getElementById("cm-other") as HTMLInputElement | null)?.value || "").trim();
        const reason = oth || sel?.value || "Cancelled by customer";
        closeModal();
        void runCancel(reason);
      });
    };
  }

  const bn = document.getElementById("btn-new-ride");
  if (bn) {
    bn.onclick = () => {
      state.activeRide = null;
      state.assignedOwner = null;
      state.ownerStats = null;
      state.drop = null;
      state.routeInfo = null;
      render();
    };
  }

  document.querySelectorAll<HTMLElement>("[data-rate-owner]").forEach((b) => {
    b.onclick = async () => {
      if (!state.activeRide || !state.profile) return;
      const stars = Number(b.getAttribute("data-rate-owner") || 0);
      if (stars < 1 || stars > 5 || state.ratedRides[state.activeRide.id]) return;
      state.ratedRides[state.activeRide.id] = stars;
      await sb.from("ride_messages").insert({
        ride_id: state.activeRide.id,
        sender_id: state.profile.id,
        message: `__CRWO_RATING__:${stars}`,
      });
      toast(`Rated ${stars}★ — Thank you!`);
      render();
    };
  });

  const bcu = document.getElementById("btn-copy-upi");
  if (bcu) {
    bcu.onclick = () => {
      if (state.assignedOwner?.upi_id) {
        navigator.clipboard?.writeText(state.assignedOwner.upi_id).catch(() => {});
        toast("UPI Copied!");
      }
    };
  }

  const bfav = document.getElementById("btn-fav");
  if (bfav) {
    bfav.onclick = async () => {
      if (!state.profile || !state.assignedOwner) return;
      if (state.isFavorite) {
        await sb.from("favorite_riders").delete().eq("customer_id", state.profile.id).eq("rider_id", state.assignedOwner.id);
        state.isFavorite = false;
      } else {
        await sb.from("favorite_riders").upsert(
          { customer_id: state.profile.id, rider_id: state.assignedOwner.id },
          { onConflict: "customer_id,rider_id" }
        );
        state.isFavorite = true;
      }
      render();
    };
  }

  const cf = document.getElementById("chat-form") as HTMLFormElement | null;
  if (cf) {
    cf.onsubmit = async (e) => {
      e.preventDefault();
      const inp = document.getElementById("chat-inp") as HTMLInputElement | null;
      const txt = inp?.value.trim() || "";
      if (!txt || !state.activeRide || !state.profile) return;
      if (inp) inp.value = "";
      await sb.from("ride_messages").insert({
        ride_id: state.activeRide.id,
        sender_id: state.profile.id,
        message: txt,
      });
    };
  }

  const bhr = document.getElementById("btn-hist-ref");
  if (bhr) bhr.onclick = () => void loadExtras().then(render);

  document.querySelectorAll<HTMLElement>("[data-rebook]").forEach((b) => {
    b.onclick = async () => {
      const hr = state.history.find((x) => x.id === b.getAttribute("data-rebook"));
      if (!hr) return;
      if (!isValidLatLng(hr.pickup_lat, hr.pickup_lng) || !isValidLatLng(hr.drop_lat, hr.drop_lng)) {
        toast("Old ride GPS missing — select pickup & drop manually.");
        return;
      }
      gpsRunSeq++;
      lastPickupAccuracy = null;
      state.pickup = { lat: hr.pickup_lat, lng: hr.pickup_lng, address: safeAddrText(hr.pickup_address, "Pickup Location") };
      state.drop = { lat: hr.drop_lat, lng: hr.drop_lng, address: safeAddrText(hr.drop_address, "Drop Location") };
      state.vehicle = hr.vehicle_type;
      state.tab = "book";
      await calcRoute();
      render();
    };
  });

  document.querySelectorAll<HTMLElement>("[data-delfav]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("favorite_riders").delete().eq("id", b.getAttribute("data-delfav") || "");
      await loadExtras();
      render();
    };
  });

  const pf = document.getElementById("prof-form") as HTMLFormElement | null;
  if (pf) {
    const saveProfileData = async (fullName: string, rawPhone: string, hidePhone: boolean) => {
      if (rawPhone) {
        localStorage.setItem(`crwo_saved_phone_${state.profile.id}`, rawPhone);
      }
      localStorage.setItem(`crwo_hide_phone_${state.profile.id}`, hidePhone ? "1" : "0");
      await sb.auth.updateUser({ data: { phone: rawPhone, hide_phone: hidePhone } }).catch(() => {});
      const r = await sb
        .from("profiles")
        .update({ full_name: fullName, phone: hidePhone ? "" : rawPhone })
        .eq("id", state.profile.id)
        .select("*")
        .single();
      if (r.data) {
        state.profile = r.data;
        toast(hidePhone ? "Privacy Mode ON — Number hidden from riders!" : "Profile updated!");
        render();
      } else if (r.error) {
        toast(r.error.message);
      }
    };

    const chkHide = document.getElementById("chk-hide-phone") as HTMLInputElement | null;
    if (chkHide) {
      chkHide.onchange = () => {
        const fd = new FormData(pf);
        void saveProfileData(
          String(fd.get("full_name") || state.profile.full_name || "").trim(),
          String(fd.get("phone") || "").trim(),
          chkHide.checked
        );
      };
    }

    pf.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(pf);
      const hidePhone = (document.getElementById("chk-hide-phone") as HTMLInputElement | null)?.checked ?? false;
      await saveProfileData(String(fd.get("full_name") || "").trim(), String(fd.get("phone") || "").trim(), hidePhone);
    };
  }

  const qd = document.getElementById("btn-q-done");
  if (qd && state.activeRide) qd.onclick = () => openQueryModal(state.activeRide.id);

  document.querySelectorAll<HTMLElement>("[data-qride]").forEach((b) => {
    b.onclick = () => openQueryModal(b.getAttribute("data-qride") || "");
  });

  if (state.profile && state.activeRide && state.tab === "book" && !parcelState.activeParcel) {
    bindCustomerProofEvents(
      sb,
      state.profile.id,
      "rides",
      state.activeRide,
      (upd) => {
        state.activeRide = upd;
      },
      toast,
      render
    );
  }
}

function openQueryModal(rideId: string) {
  const m = document.getElementById("modal");
  if (!m) return;
  m.innerHTML = `
    <div class="surface-card w-full max-w-md rounded-3xl border border-emerald-500/30 bg-slate-900 p-5 space-y-3">
      <div class="flex items-center justify-between"><h3 class="text-sm font-bold text-white">Help &amp; Support</h3><button id="mq-x" type="button" class="text-xs text-slate-400">Close</button></div>
      <form id="mq-form" class="space-y-2.5">
        <input name="email" type="email" required placeholder="Your Gmail (for Admin reply)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"/>
        <textarea name="message" rows="3" required placeholder="Describe your ride issue..." class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"></textarea>
        <button type="submit" class="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950">Send to CRWO Support</button>
      </form>
    </div>
  `;
  m.classList.remove("hidden");
  const closeBtn = document.getElementById("mq-x");
  if (closeBtn) closeBtn.onclick = () => m.classList.add("hidden");
  const mqForm = document.getElementById("mq-form") as HTMLFormElement | null;
  if (mqForm) {
    mqForm.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(mqForm);
      const em = String(fd.get("email")).trim();
      const ms = String(fd.get("message")).trim();
      await sb.from("support_messages").insert({
        user_id: state.profile.id,
        ride_id: rideId || null,
        sender_role: "customer",
        name: state.profile.full_name,
        email: em,
        topic: `Ride Help (${rideId.slice(0, 8)})`,
        message: ms,
        status: "open",
      });
      fetch(CONFIG.GMAIL_WEBHOOK, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          target: "contact",
          to: CONFIG.SUPPORT_EMAIL,
          name: state.profile.full_name,
          email: em,
          topic: "Ride Help",
          message: ms,
        }),
      }).catch(() => {});
      m.classList.add("hidden");
      toast("Query sent!");
    };
  }
}

async function handleAuth(e: Event) {
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  const fd = new FormData(form);
  const err = document.getElementById("auth-err");
  if (err) err.classList.add("hidden");
  state.authBusy = true;
  render();
  try {
    const em = String(fd.get("email")).trim();
    const pw = String(fd.get("password"));
    if (state.authMode === "signin") {
      const si = await sb.auth.signInWithPassword({ email: em, password: pw });
      if (si.error) throw si.error;
      const pr = await sb.from("profiles").select("*").eq("id", si.data.user.id).maybeSingle();
      state.profile =
        pr.data ||
        (
          await sb
            .from("profiles")
            .insert({ id: si.data.user.id, role: "customer", full_name: em.split("@")[0], phone: "", is_verified: true, is_online: false })
            .select("*")
            .single()
        ).data;
    } else {
      const su = await sb.auth.signUp({ email: em, password: pw });
      if (su.error) throw su.error;
      if (!su.data.user) throw new Error("Account creation failed.");
      const up = await sb
        .from("profiles")
        .upsert(
          {
            id: su.data.user.id,
            role: "customer",
            full_name: String(fd.get("full_name")).trim(),
            phone: String(fd.get("phone")).trim(),
            is_verified: true,
            is_online: false,
          },
          { onConflict: "id" }
        )
        .select("*")
        .single();
      state.profile = up.data;
    }
    state.authBusy = false;
    await onLoggedIn();
    render();
  } catch (ex: any) {
    state.authBusy = false;
    render();
    const e2 = document.getElementById("auth-err");
    if (e2) {
      e2.textContent = ex?.message || "Auth error";
      e2.classList.remove("hidden");
    }
  }
}

function clearRideSubscriptions() {
  if (state.ridePoll) {
    clearInterval(state.ridePoll);
    state.ridePoll = null;
  }
  while (state.channels.length) {
    const ch = state.channels.pop();
    if (ch) {
      try {
        void sb.removeChannel(ch);
      } catch {}
    }
  }
}

let lastCustVerOkAt = 0;

async function handleBook() {
  if (!state.profile || !state.pickup || !state.drop || !state.routeInfo || state.bookingBusy) return;
  state.bookingBusy = true;
  const bb = document.getElementById("btn-book") as HTMLButtonElement | null;
  if (bb) {
    bb.disabled = true;
    bb.textContent = "Booking...";
  }
  try {
    // Only re-verify version RPC once every 5 minutes so Book feels instantaneous
    if (Date.now() - lastCustVerOkAt > 5 * 60 * 1000) {
      try {
        let realNativeVer = APP_VERSION;
        if (isNative) {
          try {
            const info = await CapApp.getInfo();
            if (info?.version) realNativeVer = info.version;
          } catch {}
        }
        const effVer = getEffectiveVersion("customer", realNativeVer);
        const vchk = await sb.rpc("is_app_version_allowed", { p_app_key: "customer", p_version: effVer });
        if (vchk.data === false) {
          await checkAppUpdate();
          toast("Please update app to latest version to book.");
          return;
        }
        lastCustVerOkAt = Date.now();
      } catch {}
    }
    // Shared slot lock: 1 active Ride OR 1 active Parcel (Food/Grocery can run simultaneously!)
    const [exRide, exParcel] = await Promise.all([
      sb
        .from("rides")
        .select("*")
        .eq("customer_id", state.profile.id)
        .in("status", ["searching", "accepted", "arrived", "started"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      sb
        .from("parcel_orders")
        .select("*")
        .eq("customer_id", state.profile.id)
        .in("status", ["searching", "accepted", "arrived_pickup", "picked_up", "started", "reached_drop"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    if (exRide.data) {
      state.activeRide = exRide.data;
      state.lastNotifiedStatus = exRide.data.status;
      subscribeRide(exRide.data.id);
      toast("You already have an active ride. Complete or cancel it first.");
      render();
      return;
    }
    if (exParcel.data) {
      parcelState.activeParcel = exParcel.data;
      startCustomerParcelPoll(sb, state.profile.id, render);
      toast("You already have an active parcel. Complete or cancel it before booking a ride.");
      render();
      return;
    }
    const fare = calcFare(state.routeInfo.km, state.vehicle);
    const otp = String(Math.floor(1000 + Math.random() * 9000));
    const r = await sb
      .from("rides")
      .insert({
        customer_id: state.profile.id,
        vehicle_type: state.vehicle,
        pickup_address: state.pickup.address,
        pickup_lat: state.pickup.lat,
        pickup_lng: state.pickup.lng,
        pickup_map_url: state.pickup.mapUrl || null,
        drop_address: state.drop.address,
        drop_lat: state.drop.lat,
        drop_lng: state.drop.lng,
        drop_map_url: state.drop.mapUrl || null,
        distance_km: state.routeInfo.km,
        fare_amount: fare,
        company_commission: 0,
        otp_code: otp,
        status: "searching",
      })
      .select("*")
      .single();
    if (r.error) {
      if (r.error.code === "23505") {
        const dup = await sb
          .from("rides")
          .select("*")
          .eq("customer_id", state.profile.id)
          .in("status", ["searching", "accepted", "arrived", "started"])
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (dup.data) {
          state.activeRide = dup.data;
          state.lastNotifiedStatus = dup.data.status;
          subscribeRide(dup.data.id);
          render();
          return;
        }
      }
      toast(r.error.message);
      render();
      return;
    }
    state.activeRide = r.data;
    state.lastNotifiedStatus = "searching";
    subscribeRide(r.data.id);
    render();
  } finally {
    state.bookingBusy = false;
    const btnNow = document.getElementById("btn-book") as HTMLButtonElement | null;
    if (btnNow && btnNow.textContent === "Booking...") {
      render();
    }
  }
}

function subscribeRide(rideId: string) {
  clearRideSubscriptions();
  const mySeq = ++state.rideSessionSeq;
  const ch = sb
    .channel(`apk-ride-${rideId}-${mySeq}`)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rides", filter: `id=eq.${rideId}` }, (pl) => {
      if (mySeq !== state.rideSessionSeq) return;
      void handleRideUpdate(pl.new, mySeq);
    })
    .subscribe();
  state.channels.push(ch);

  state.ridePoll = setInterval(async () => {
    if (mySeq !== state.rideSessionSeq || !state.activeRide || state.activeRide.id !== rideId) {
      if (state.ridePoll) {
        clearInterval(state.ridePoll);
        state.ridePoll = null;
      }
      return;
    }
    const rr = await sb.from("rides").select("*").eq("id", rideId).maybeSingle();
    if (mySeq !== state.rideSessionSeq) return;
    if (rr.data) await handleRideUpdate(rr.data, mySeq);
  }, 25000);
}

async function handleRideUpdate(latest: any, seq?: number) {
  if (seq !== undefined && seq !== state.rideSessionSeq) return;
  if (latest.status === "cancelled") {
    state.rideSessionSeq += 1;
    clearRideSubscriptions();
    state.activeRide = null;
    state.assignedOwner = null;
    state.ownerStats = null;
    state.chatMsgs = [];
    void notifyNative("Ride Cancelled", "This ride was cancelled.");
    toast("Ride was cancelled.");
    render();
    void loadExtras();
    return;
  }
  const prev = state.activeRide?.status ?? null;
  const prevRow = state.activeRide;
  state.activeRide = latest;
  if (latest.status !== prev && latest.status !== state.lastNotifiedStatus) {
    state.lastNotifiedStatus = latest.status;
    const titles: Record<string, string> = {
      accepted: "Owner Accepted Your Ride!",
      arrived: "Owner Arrived at Pickup!",
      started: "Ride Started!",
      completed: "Ride Completed!",
    };
    if (titles[latest.status]) {
      void notifyNative(titles[latest.status], `Fare: ₹${latest.fare_amount} (0% Commission)`);
    }
  }
  if (latest.rider_id) {
    const o = await sb.from("profiles").select("id, full_name, phone, vehicle_type, vehicle_number, upi_id, avatar_url, current_lat, current_lng, is_online, is_verified, last_location_at").eq("id", latest.rider_id).maybeSingle();
    if (o.data) {
      state.assignedOwner = o.data;
      updateRiderMarkerOnly();
    }
    if (!state.ownerStats) {
      const cr = await sb.from("rides").select("id").eq("rider_id", latest.rider_id).eq("status", "completed").limit(200);
      const ids = (cr.data || []).map((x: any) => x.id);
      let avg = 0;
      let cnt = 0;
      if (ids.length > 0) {
        const rm = await sb
          .from("ride_messages")
          .select("message")
          .in("ride_id", ids.slice(0, 100))
          .neq("sender_id", latest.rider_id)
          .like("message", "__CRWO_RATING__:%");
        const vals = (rm.data || [])
          .map((x: any) => Number(String(x.message).split(":")[1]))
          .filter((n: number) => n >= 1 && n <= 5);
        cnt = vals.length;
        avg = cnt > 0 ? vals.reduce((a: number, b: number) => a + b, 0) / cnt : 0;
      }
      state.ownerStats = { avg, count: cnt, completed: ids.length };
    }
    const ms = await sb.from("ride_messages").select("*").eq("ride_id", latest.id).order("created_at", { ascending: true });
    if (ms.data && ms.data.length !== state.chatMsgs.length) {
      const lastM = ms.data[ms.data.length - 1];
      if (lastM && lastM.id !== state.lastNotifiedMsgId && state.profile && lastM.sender_id !== state.profile.id) {
        state.lastNotifiedMsgId = lastM.id;
        void notifyNative("New Message from Rider", lastM.message);
      }
      state.chatMsgs = ms.data;
      if (latest.status === prev) {
        render();
        return;
      }
    }
  }
  if (latest.status === "completed") {
    clearRideSubscriptions();
    if (state.lastCompletedTimerRideId !== latest.id) {
      state.lastCompletedTimerRideId = latest.id;
      setTimeout(() => {
        if (state.activeRide && state.activeRide.id === latest.id && state.activeRide.status === "completed") {
          state.activeRide = null;
          state.assignedOwner = null;
          state.ownerStats = null;
          state.drop = null;
          state.routeInfo = null;
          render();
        }
      }, 6000);
    }
  }
  const payChanged =
    latest.payment_mode !== prevRow?.payment_mode ||
    latest.payment_utr !== prevRow?.payment_utr ||
    latest.payment_proof_path !== prevRow?.payment_proof_path ||
    Boolean(latest.payment_verified_by_rider) !== Boolean(prevRow?.payment_verified_by_rider);
  if (latest.status !== prev || payChanged) render();
}

async function loadExtras() {
  if (!state.profile) return;
  const [r, pr, f] = await Promise.all([
    sb
      .from("rides")
      .select("*")
      .eq("customer_id", state.profile.id)
      .in("status", ["completed", "cancelled"])
      .order("created_at", { ascending: false })
      .limit(40),
    sb
      .from("parcel_orders")
      .select("*")
      .eq("customer_id", state.profile.id)
      .in("status", ["delivered", "cancelled"])
      .order("created_at", { ascending: false })
      .limit(40),
    sb
      .from("favorite_riders")
      .select("id, rider_id, profiles:rider_id(id, full_name, vehicle_type, vehicle_number)")
      .eq("customer_id", state.profile.id),
  ]);
  const pHist = (pr.data || []).map((x: any) => ({
    ...x,
    vehicle_type: "PARCEL",
    status: x.status === "delivered" ? "completed" : x.status,
  }));
  state.history = [...(r.data || []), ...pHist].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  state.favs = f.data || [];
}

async function onLoggedIn() {
  if (!state.profile?.id) return;
  const uid = state.profile.id;
  // Render home UI immediately for instant login feel, then hydrate all data in parallel
  render();
  sb.channel(`cust-food-orders-${uid}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "commerce_orders",
        filter: `customer_id=eq.${uid}`,
      },
      async () => {
        await refreshCustomerFoodApk(sb, uid);
        render();
      }
    )
    .subscribe();

  void loadSavedAddresses().then(render);
  const [, , rc, act] = await Promise.all([
    loadParcelRates(sb),
    loadActiveParcelCustomer(sb, uid),
    sb.from("rate_cards").select("*"),
    sb
      .from("rides")
      .select("*")
      .eq("customer_id", uid)
      .in("status", ["searching", "accepted", "arrived", "started"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (parcelState.activeParcel) startCustomerParcelPoll(sb, uid, render);
  (rc.data || []).forEach((x: any) => {
    state.rateCards[x.vehicle_type as VehicleType] = x;
  });
  if (act.data) {
    state.activeRide = act.data;
    state.lastNotifiedStatus = act.data.status;
    subscribeRide(act.data.id);
    if (act.data.rider_id) {
      void sb
        .from("profiles")
        .select("id, full_name, phone, vehicle_type, vehicle_number, upi_id, avatar_url, current_lat, current_lng, is_online, is_verified, last_location_at")
        .eq("id", act.data.rider_id)
        .maybeSingle()
        .then((o) => {
          if (o.data) {
            state.assignedOwner = o.data;
            render();
          }
        });
    }
  } else if (!state.pickup) {
    void detectGps();
  }
  render();
}

const APP_VERSION = (import.meta as any).env?.VITE_APP_VERSION || "1.0.39";
const VERSION_MANIFEST_URL =
  "https://raw.githubusercontent.com/undercoverking360-svg/CRWO-RIDE/main/docs/version.json";

const UPDATER_OPTS = {
  sb,
  appKey: "customer" as const,
  appLabel: "CRWO User",
  nativeVersion: APP_VERSION,
  fallbackManifestUrl: VERSION_MANIFEST_URL,
  accentClass: "emerald" as const,
};

async function checkAppUpdate() {
  await runUpdaterCheck(UPDATER_OPTS);
}

async function boot() {
  notifyUpdaterReady();
  applyTheme();
  startNetworkGuard({
    probeUrl: `${CONFIG.SUPABASE_URL}/auth/v1/health`,
    accentClass: "emerald",
    appLabel: "CRWO User",
    onOnline: () => {
      void checkAppUpdate();
    },
  });
  await initNative();
  void checkAppUpdate();
  if (isNative) {
    CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) {
        void verifyInternetNow();
        void checkAppUpdate();
      }
    });
  }
  render();
  try {
    const s = await sb.auth.getSession();
    if (s.data?.session?.user) {
      const pr = await sb.from("profiles").select("*").eq("id", s.data.session.user.id).maybeSingle();
      state.profile = pr.data;
    }
  } catch {}
  state.authLoaded = true;
  if (state.profile) await onLoggedIn();
  window.addEventListener("crwo-shared-location", (ev: any) => {
    void handleSharedLocationPayload(ev?.detail);
  });
  try {
    const bridge = (window as unknown as { CrwoSharedLocation?: { consume?: () => string } }).CrwoSharedLocation;
    const raw = bridge?.consume?.();
    if (raw) {
      const parsed = JSON.parse(raw);
      void handleSharedLocationPayload(parsed);
    }
  } catch {}
  if (pendingSharedDetail && state.profile) {
    const saved = pendingSharedDetail;
    pendingSharedDetail = null;
    void handleSharedLocationPayload(saved);
  }
  render();
}

void boot();