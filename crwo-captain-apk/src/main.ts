import { startLiveHelpWidget } from "./liveHelpWidget";
import { CRWO_LANGS, initCrwoAutoTranslator, setCrwoLanguage } from "./autoTranslator";
import "./style.css";
import { createClient, type RealtimeChannel, type User } from "@supabase/supabase-js";
import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";
import { LocalNotifications } from "@capacitor/local-notifications";
import { App as CapApp } from "@capacitor/app";
import { StatusBar, Style } from "@capacitor/status-bar";
import QRCode from "qrcode";
import { ICONS } from "./icons";
import {
  checkAppUpdate as runUpdaterCheck,
  getEffectiveVersion,
  notifyUpdaterReady,
} from "./updater";
import {
  bindCaptainProofViewerEvents,
  ensureCaptainProofSignedUrl,
  renderCaptainOnlineProofBox,
} from "./paymentProofViewer";
import { startNetworkGuard, verifyInternetNow } from "./networkGuard";
import {
  playOnlineTapTone,
  startFoodSirenRingtone,
  startIncomingBellRingtone,
  startKiranaRingtone,
  startParcelRingtone,
  stopIncomingBellRingtone,
  unlockRingtoneAudio,
} from "./ringtone";
import {
  bindRiderFoodEvents,
  refreshRiderFood,
  renderRiderFoodFloatingWalletHtml,
  renderRiderFoodSectionHtml,
  riderFoodState,
  stopFloatingCashRealtime,
  syncFloatingCashRealtime,
} from "./food";

import {
  bindBillingTabEvents,
  getBillingGate,
  startBillingRealtimeSync,
  loadCaptainPaymentHistory,
  renderBillingTabHtml,
} from "./billingTabs";
import { generateIdCardPdfBlob } from "./idCardPdf";
import { clearFcmToken, registerFcmPush } from "./fcmPush";
import {
  bindRiderParcelEvents,
  dismissParcelOverlay,
  getActiveParcelOverlayId,
  maxParcelWaveKm,
  refreshRiderParcels,
  renderRiderParcelSectionHtml,
  riderParcelState,
  showParcelOverlay,
} from "./parcel";

type VehicleType = "bike" | "auto" | "cab";
type TabId = "home" | "wallet" | "history" | "profile" | "idcard" | "support" | "payments";

const CONFIG = {
  SUPABASE_URL: "https://fkwncejhcahnqfmvbban.supabase.co",
  SUPABASE_KEY: "sb_publishable_ougFJF3b3r8NXwn3b53LxQ_jcjZwPpW",
  GMAIL_WEBHOOK:
    "https://script.google.com/macros/s/AKfycbw26uFd59r5B3mRNv1ijWOq3DLptCBXCAWsS_r9XdYFKoASr6me0upGT-IjtTXjXoZ3/exec",
  SUPPORT_EMAIL: "crwosupport@gmail.com",
};

const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});
try { startLiveHelpWidget({ sb, appRole: "rider" }); } catch {}

const isNative = Capacitor.isNativePlatform();
let notifIdSeq = 200;

interface State {
  theme: "dark" | "light";
  lang: "en" | "hi";
  tab: TabId;
  authMode: "signin" | "signup";
  authBusy: boolean;
  user: User | null;
  profile: any | null;
  kyc: any | null;
  gps: { lat: number; lng: number } | null;
  gpsStatus: string;
  soundEnabled: boolean;
  togglingOnline: boolean;
  incomingRides: any[];
  rejectedIds: string[];
  rungIds: Set<string>;
  cancelling: boolean;
  completing: boolean;
  activeRide: any | null;
  customerProfile: any | null;
  messages: any[];
  history: any[];
  qrDataUrl: string | null;
  showCollectQr: boolean;
  otpInput: string;
  kycSubmitting: boolean;
  kycError: string | null;
  walletRange: "daily" | "weekly" | "monthly" | "yearly";
  historyFilter: "all" | "bike" | "parcel" | "kirana" | "food";
  docsUploading: boolean;
  avatarUploading: boolean;
  riderStats: { avg: number; count: number; completed: number } | null;
  ridesCh: RealtimeChannel | null;
  chatCh: RealtimeChannel | null;
  gpsTimer: number | null;
  pollTimer: number | null;
}

const state: State = {
  theme: (localStorage.getItem("crwo_theme") as "dark" | "light") || "dark",
  lang: (localStorage.getItem("crwo_lang") as "en" | "hi") || "en",
  tab: "home",
  authMode: "signin",
  authBusy: false,
  user: null,
  profile: null,
  kyc: null,
  gps: null,
  gpsStatus: "Ready",
  soundEnabled: true,
  togglingOnline: false,
  incomingRides: [],
  rejectedIds: (() => {
    try {
      const arr = JSON.parse(localStorage.getItem("crwo_rejected_ids") || "[]");
      return Array.isArray(arr) ? arr.slice(-200) : [];
    } catch {
      return [];
    }
  })(),
  rungIds: new Set<string>(),
  cancelling: false,
  completing: false,
  activeRide: null,
  customerProfile: null,
  messages: [],
  history: [],
  qrDataUrl: null,
  showCollectQr: false,
  otpInput: "",
  kycSubmitting: false,
  kycError: null,
  walletRange: "daily",
  historyFilter: "all",
  docsUploading: false,
  avatarUploading: false,
  riderStats: null,
  ridesCh: null,
  chatCh: null,
  gpsTimer: null,
  pollTimer: null,
};

const TR = {
  en: {
    signIn: "Sign In",
    signUp: "Rider Sign Up",
    online: "ONLINE",
    offline: "OFFLINE",
    home: "Home",
    wallet: "Wallet",
    history: "History",
    profile: "Profile",
    waiting: "Waiting for nearby ride requests...",
    accept: "Accept Ride",
    reject: "Reject",
  },
  hi: {
    signIn: "लॉग इन",
    signUp: "राइडर साइन अप",
    online: "ऑनलाइन",
    offline: "ऑफलाइन",
    home: "होम",
    wallet: "वॉलेट",
    history: "इतिहास",
    profile: "प्रोफ़ाइल",
    waiting: "आस-पास की नई राइड का इंतज़ार...",
    accept: "राइड स्वीकार करें",
    reject: "अस्वीकार",
  },
};

function tr() {
  return TR[state.lang] || TR.en;
}

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toast(msg: string) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  window.setTimeout(() => el.classList.add("hidden"), 2800);
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function navUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
}

function renderChatMessageHtml(raw: unknown): string {
  const text = String(raw ?? "");
  const rx = /https?:\/\/[^\s<>"')\]]*(?:google\.[a-z.]+\/maps|maps\.google\.|maps\.app\.goo\.gl|goo\.gl\/maps|share\.google)[^\s<>"')\]]*/gi;
  const m = text.match(rx);
  if (!m) return esc(text);
  const url = m[0].replace(/[.,;!?]+$/, "");
  const cleanText = text.replace(url, "").trim();
  return `${cleanText ? `<span class="block">${esc(cleanText)}</span>` : ""}<a href="${esc(url)}" target="_blank" rel="noopener" class="mt-1 inline-flex items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1 text-[10px] font-black text-slate-950 no-underline">🧭 Open in Google Maps</a>`;
}

function applyTheme() {
  document.documentElement.classList.toggle("light", state.theme === "light");
  document.documentElement.classList.toggle("dark", state.theme !== "light");
  if (isNative) {
    StatusBar.setBackgroundColor({ color: state.theme === "light" ? "#ffffff" : "#020617" }).catch(() => {});
    StatusBar.setStyle({ style: state.theme === "light" ? Style.Light : Style.Dark }).catch(() => {});
  }
}

async function initNative(): Promise<void> {
  if (!isNative) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
    applyTheme();
    await LocalNotifications.requestPermissions().catch(() => {});
    await LocalNotifications.createChannel({
      id: "crwo_rider_alerts",
      name: "CRWO Ride Requests",
      description: "High priority incoming ride & chat alerts",
      importance: 5,
      visibility: 1,
      sound: "default",
      vibration: true,
    }).catch(() => {});
    await LocalNotifications.createChannel({
      id: "crwo_ride_ring",
      name: "CRWO Incoming Rides",
      description: "High-priority alerts for nearby ride and parcel requests",
      importance: 5,
      visibility: 1,
      sound: "default",
      vibration: true,
    }).catch(() => {});
    await LocalNotifications.addListener("localNotificationActionPerformed", (action) => {
      const extra = (action?.notification?.extra || {}) as Record<string, string>;
      if (extra.type === "incoming_parcel" || extra.type === "incoming_ride") {
        state.tab = "home";
        void loadIncomingRides().then(render);
      }
    }).catch(() => {});
    await Geolocation.requestPermissions().catch(() => {});
    window.addEventListener("crwo-incoming-order", () => {
      state.tab = "home";
      void loadIncomingRides().then(render);
    });
    CapApp.addListener("backButton", () => {
      const m = document.getElementById("modal");
      if (m && !m.classList.contains("hidden")) {
        m.classList.add("hidden");
        return;
      }
      if (state.tab !== "home") {
        state.tab = "home";
        render();
        return;
      }
      void CapApp.minimizeApp();
    });
  } catch {}
}

function tryBringAppToFront(): void {
  try {
    const w = window as unknown as { CrwoNative?: { bringToFront?: () => void } };
    w.CrwoNative?.bringToFront?.();
  } catch {}
}

async function notifyNative(
  title: string,
  body: string,
  channelId = "crwo_rider_alerts",
  extra?: Record<string, string>
): Promise<void> {
  if (!isNative) return;
  try {
    await LocalNotifications.schedule({
      notifications: [
        {
          id: ++notifIdSeq,
          title,
          body,
          channelId,
          smallIcon: "ic_launcher_foreground",
          extra,
          schedule: { at: new Date(Date.now() + 80) },
        },
      ],
    });
  } catch {}
}

function isValidLatLng(lat: unknown, lng: unknown): boolean {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return false;
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return false;
  return !(Math.abs(la) < 0.001 && Math.abs(ln) < 0.001);
}

async function getFastGps(): Promise<{ lat: number; lng: number } | null> {
  const tryWeb = (highAcc: boolean, timeout: number): Promise<{ lat: number; lng: number } | null> =>
    new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (p) =>
          isValidLatLng(p.coords.latitude, p.coords.longitude)
            ? resolve({ lat: p.coords.latitude, lng: p.coords.longitude })
            : resolve(null),
        () => resolve(null),
        { enableHighAccuracy: highAcc, timeout, maximumAge: highAcc ? 0 : 30000 }
      );
    });

  if (isNative) {
    // Fast cached/network fix first (<0.5s), then high-accuracy fallback
    try {
      const p = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 2000, maximumAge: 30000 });
      if (isValidLatLng(p.coords.latitude, p.coords.longitude)) {
        return { lat: p.coords.latitude, lng: p.coords.longitude };
      }
    } catch {}
    try {
      const p2 = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 4000, maximumAge: 15000 });
      if (isValidLatLng(p2.coords.latitude, p2.coords.longitude)) {
        return { lat: p2.coords.latitude, lng: p2.coords.longitude };
      }
    } catch {}
  }
  return (await tryWeb(false, 2000)) || (await tryWeb(true, 4000));
}

let lastGpsWrite: { lat: number; lng: number; at: number } | null = null;
const GPS_MIN_MOVE_KM = 0.1; // 100 meters
const GPS_MAX_IDLE_MS = 60_000; // 60 seconds

async function pushGpsToProfile(force = false): Promise<void> {
  if (!state.profile) return;
  const pos = await getFastGps();
  if (!pos) {
    state.gpsStatus = "GPS Unavailable";
    return;
  }
  state.gps = pos;
  state.gpsStatus = `${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)}`;
  if (!state.profile.is_online && !state.activeRide) return;
  const now = Date.now();
  const movedKm = lastGpsWrite
    ? haversineKm(lastGpsWrite.lat, lastGpsWrite.lng, pos.lat, pos.lng)
    : Infinity;
  const elapsedMs = lastGpsWrite ? now - lastGpsWrite.at : Infinity;
  if (!force && movedKm < GPS_MIN_MOVE_KM && elapsedMs < GPS_MAX_IDLE_MS) {
    return;
  }
  lastGpsWrite = { lat: pos.lat, lng: pos.lng, at: now };
  await sb
    .from("profiles")
    .update({
      current_lat: pos.lat,
      current_lng: pos.lng,
      last_location_at: new Date(now).toISOString(),
    })
    .eq("id", state.profile.id);
}

async function compressImage(file: File, maxW = 1000, quality = 0.65): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("Invalid image"));
      img.src = url;
    });
    const scale = img.width > maxW ? maxW / img.width : 1;
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), "image/jpeg", quality));
    return blob || file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function cleanupOldIdCardPdfs(userId: string) {
  try {
    const listed = await sb.storage.from("id-cards").list(userId, { limit: 20 });
    if (listed.error || !listed.data?.length) return;
    const oneHourMs = 60 * 60 * 1000;
    const now = Date.now();
    const stalePaths = listed.data
      .filter((f) => {
        const ts = Date.parse(f.updated_at || f.created_at || "");
        return Number.isFinite(ts) && now - ts > oneHourMs;
      })
      .map((f) => `${userId}/${f.name}`);
    if (stalePaths.length > 0) {
      await sb.storage.from("id-cards").remove(stalePaths);
    }
  } catch {
    // Non-blocking cleanup
  }
}

async function uploadKycFile(riderId: string, name: string, file: File): Promise<string> {
  const compressed = await compressImage(file);
  const path = `${riderId}/${name}_${Date.now()}.jpg`;
  const up = await sb.storage.from("kyc-docs").upload(path, compressed, {
    contentType: "image/jpeg",
    upsert: true,
  });
  if (up.error) throw new Error(up.error.message);
  return path;
}

function computeLiveFare(ride: any, curLat?: number | null, curLng?: number | null) {
  const origFare = Number(ride?.fare_amount || 0);
  const bookedKm = Number(ride?.distance_km || 0);
  const lat1 = Number(ride?.pickup_lat || 0);
  const lng1 = Number(ride?.pickup_lng || 0);
  const lat2 = Number(curLat || 0);
  const lng2 = Number(curLng || 0);
  if (ride?.status !== "started" || !lat1 || !lng1 || !lat2 || !lng2 || bookedKm <= 0) {
    return { fare: origFare, origFare, drvKm: bookedKm, bookedKm, isEarly: false };
  }
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  const drvKm = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.25 * 10) / 10;
  if (drvKm >= 0.3 && drvKm < bookedKm * 0.85) {
    const minF = ride.vehicle_type === "cab" ? 60 : ride.vehicle_type === "auto" ? 30 : 20;
    const calc = Math.min(origFare, Math.max(minF, Math.round(origFare * (drvKm / bookedKm))));
    return { fare: calc, origFare, drvKm, bookedKm, isEarly: calc < origFare };
  }
  return { fare: origFare, origFare, drvKm, bookedKm, isEarly: false };
}

async function fetchQrForRide(ride: any, overrideFare?: number): Promise<void> {
  const upi = state.profile?.upi_id;
  if (!upi || !ride) {
    state.qrDataUrl = null;
    return;
  }
  const name = encodeURIComponent(state.profile?.full_name || "CRWO Captain");
  const amt = Number(overrideFare ?? ride.fare_amount ?? 0).toFixed(2);
  const uri = `upi://pay?pa=${encodeURIComponent(upi)}&pn=${name}&am=${amt}&cu=INR&tn=${encodeURIComponent("CRWO Ride Fare")}`;
  try {
    state.qrDataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
  } catch {
    state.qrDataUrl = null;
  }
}

// ===================== RENDER =====================
function headerHtml(): string {
  return `
    <header class="surface-base safe-top sticky top-0 z-40 border-b border-emerald-500/20 bg-slate-950/95 backdrop-blur-md">
      <div class="mx-auto flex max-w-xl items-center justify-between gap-2 px-3 py-2.5">
        <div class="flex items-center gap-2 min-w-0">
          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/30">${ICONS.bolt}</div>
          <div class="min-w-0 leading-tight">
            <span class="block text-sm font-black tracking-tight text-white">CRWO Rider</span>
            <span class="block text-[9px] font-bold text-emerald-400">0% Commission</span>
          </div>
        </div>
        <div class="flex items-center gap-1.5">
          <a href="tel:112" class="rounded-xl border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-bold text-red-400">SOS 112</a>
          <button id="btn-sound" type="button" aria-label="Toggle Ringtone" class="surface-card inline-flex h-8 w-8 items-center justify-center rounded-xl border ${
            state.soundEnabled ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300" : "border-slate-800 bg-slate-900 text-slate-500"
          }">${state.soundEnabled ? ICONS.bell : ICONS.bellOff}</button>
          <button id="btn-theme" type="button" aria-label="Toggle Theme" class="surface-card inline-flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/30 bg-slate-900 text-emerald-300">
            ${state.theme === "light" ? ICONS.moon : ICONS.sun}
          </button>
          <select id="sel-lang" data-no-translate="1" aria-label="Language" class="surface-card h-8 max-w-[78px] truncate rounded-xl border border-emerald-500/30 bg-slate-900 px-1.5 text-[10px] font-semibold text-emerald-300 outline-none">
            ${CRWO_LANGS.map((l) => `<option value="${l.code}"${state.lang === l.code ? " selected" : ""}>${l.label}</option>`).join("")}
          </select>
          ${
            state.user
              ? `<button id="btn-logout" type="button" aria-label="Sign Out" class="surface-card inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-400">${ICONS.logout}</button>`
              : ""
          }
        </div>
      </div>
    </header>
  `;
}

function bottomNavHtml(): string {
  if (!state.user || !state.profile) return "";
  const t = tr();
  const tabs: { id: TabId; label: string; icon: string }[] = [
    { id: "home", label: t.home, icon: ICONS.home },
    { id: "wallet", label: t.wallet, icon: ICONS.wallet },
    { id: "history", label: t.history, icon: ICONS.history },
    { id: "profile", label: t.profile, icon: ICONS.user },
    { id: "idcard", label: "ID Card", icon: ICONS.shield },
    { id: "support", label: "Support", icon: ICONS.shield },
    { id: "payments", label: "Payments", icon: ICONS.wallet },
  ];
  return `
    <nav class="surface-base safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-emerald-500/20 bg-slate-950/95 backdrop-blur-md">
      <div class="mx-auto grid h-16 max-w-xl grid-cols-7">
        ${tabs
          .map((tb) => {
            const act = state.tab === tb.id;
            return `<button type="button" data-tab="${tb.id}" class="flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${
              act ? "text-emerald-400" : "text-slate-400"
            }">${tb.icon}<span>${esc(tb.label)}</span></button>`;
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
    <div class="mx-auto w-full max-w-md px-4 py-6">
      <div class="surface-card rounded-3xl border border-emerald-500/25 bg-slate-900/90 p-5 shadow-2xl space-y-4">
        <div class="text-center">
          <div class="relative mx-auto mb-2.5 flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
            ${state.authBusy ? '<span class="absolute -inset-1 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent"></span>' : ""}
            ${ICONS.bolt}
          </div>
          <h1 class="text-xl font-black text-white">CRWO Rider Portal</h1>
          <p class="mt-1 text-xs text-slate-400">100% Fare to Owner • ₹0 Commission • Direct Cash/UPI</p>
        </div>
        <div class="grid grid-cols-2 rounded-xl border border-slate-800 bg-slate-950 p-1">
          <button type="button" data-amode="signin" class="rounded-lg py-2 text-xs font-bold ${m === "signin" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}">${esc(t.signIn)}</button>
          <button type="button" data-amode="signup" class="rounded-lg py-2 text-xs font-bold ${m === "signup" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}">${esc(t.signUp)}</button>
        </div>
        <form id="auth-form" class="space-y-2.5">
          ${
            m === "signup"
              ? `
                <input name="full_name" required placeholder="Full Name" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"/>
                <input name="phone" type="tel" required placeholder="Mobile Number (10 digits)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"/>
                <div class="grid grid-cols-2 gap-2">
                  <select name="vehicle_type" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
                    <option value="bike">Bike</option>
                    <option value="auto">Auto</option>
                    <option value="cab">Cab</option>
                  </select>
                  <input name="vehicle_number" required placeholder="UP63BK4372" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white uppercase"/>
                </div>
                <input name="upi_id" required placeholder="Your UPI ID (e.g. name@ybl)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"/>
                <input name="address" required placeholder="Full Address (House/Street/Area)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"/>
                <div class="grid grid-cols-3 gap-2">
                  <input name="city" required placeholder="City" class="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2.5 text-xs text-white"/>
                  <input name="state" required placeholder="State" class="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2.5 text-xs text-white"/>
                  <input name="pincode" required maxlength="6" placeholder="6-digit PIN" class="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2.5 text-xs font-mono text-white"/>
                </div>
              `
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

      <div class="surface-card mt-4 rounded-3xl border border-emerald-500/20 bg-slate-900/75 p-4 space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">${ICONS.shield}</span>
            <div>
              <p class="text-xs font-extrabold text-white">Safe &amp; Slow Ride • Captain Care</p>
              <p class="text-[10px] text-emerald-400 font-semibold">Safe Rides • 100% Earnings Are Yours</p>
            </div>
          </div>
          <span class="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">₹0 Comm.</span>
        </div>
        <div class="grid grid-cols-2 gap-2 text-[10px]">
          <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950/80 p-2.5">
            <p class="font-bold text-amber-300">Drive Slow &amp; Safe</p>
            <p class="mt-0.5 text-slate-400">Drive safely and steadily — always follow traffic signals.</p>
          </div>
          <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950/80 p-2.5">
            <p class="font-bold text-emerald-300">Helmet &amp; Direct Pay</p>
            <p class="mt-0.5 text-slate-400">Wear a helmet and collect 100% fare directly via Cash or UPI.</p>
          </div>
          <div class="rounded-2xl border border-amber-500/40 bg-gradient-to-br from-amber-950/50 to-orange-950/30 p-2.5">
            <p class="font-bold text-amber-300">📦 Parcel Orders</p>
            <p class="mt-0.5 text-amber-100/80">Bike, Auto, Cab, Van, Truck, Hyva &amp; Container — Earn extra with secure OTP-verified parcel deliveries!</p>
          </div>
          <div class="rounded-2xl border border-sky-500/40 bg-gradient-to-br from-sky-950/50 to-emerald-950/30 p-2.5">
            <p class="font-bold text-sky-300">🍔 Food &amp; 🛒 Grocery</p>
            <p class="mt-0.5 text-sky-100/80">Deliver nearby restaurant & Kirana orders to earn more every day!</p>
          </div>
        </div>
      </div>
    </div>
  `;
}

function kycFormHtml(): string {
  const k = state.kyc;
  const rej = k?.kyc_status === "rejected" ? k.rejection_reason : null;
  return `
    <div class="mx-auto max-w-xl px-3 py-4 space-y-4">
      <div class="surface-card rounded-3xl border border-amber-500/30 bg-slate-900 p-4 space-y-3">
        <h2 class="text-base font-black text-white">Captain KYC Verification</h2>
        <p class="text-xs text-slate-400">Upload mandatory documents (images are automatically compressed). DL, Insurance &amp; PUC can be updated within 12 months.</p>
        ${rej ? `<div class="rounded-xl border border-red-500/40 bg-red-500/15 p-3 text-xs text-red-300"><b>Rejected:</b> ${esc(rej)}</div>` : ""}
        <form id="kyc-form" class="space-y-3 text-xs">
          <div class="grid grid-cols-2 gap-2">
            <input name="full_name" value="${esc(state.profile?.full_name || "")}" required placeholder="Full Name *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
            <input name="father_name" required placeholder="Father's Name *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <input name="dob" type="date" required class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
            <input name="aadhaar_number" required placeholder="Aadhaar Number *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <label class="surface-base rounded-xl border border-slate-700 bg-slate-950 p-2 text-slate-300">Aadhaar Front *<input name="aadhaar_front" type="file" accept="image/*" required class="mt-1 w-full text-[10px]"/></label>
            <label class="surface-base rounded-xl border border-slate-700 bg-slate-950 p-2 text-slate-300">Aadhaar Back *<input name="aadhaar_back" type="file" accept="image/*" required class="mt-1 w-full text-[10px]"/></label>
          </div>
          <input name="pan_number" required placeholder="PAN Number *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white uppercase"/>
          <div class="grid grid-cols-2 gap-2">
            <label class="surface-base rounded-xl border border-slate-700 bg-slate-950 p-2 text-slate-300">PAN Front *<input name="pan_front" type="file" accept="image/*" required class="mt-1 w-full text-[10px]"/></label>
            <label class="surface-base rounded-xl border border-slate-700 bg-slate-950 p-2 text-slate-300">PAN Back *<input name="pan_back" type="file" accept="image/*" required class="mt-1 w-full text-[10px]"/></label>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <label class="surface-base rounded-xl border border-slate-700 bg-slate-950 p-2 text-slate-300">RC Front *<input name="rc_front" type="file" accept="image/*" required class="mt-1 w-full text-[10px]"/></label>
            <label class="surface-base rounded-xl border border-slate-700 bg-slate-950 p-2 text-slate-300">RC Back *<input name="rc_back" type="file" accept="image/*" required class="mt-1 w-full text-[10px]"/></label>
          </div>
          <p class="pt-1 text-[11px] font-bold text-amber-300">Optional (12 Month Window)</p>
          <div class="grid grid-cols-2 gap-2">
            <input name="dl_number" placeholder="DL Number (Optional)" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
            <label class="surface-base rounded-xl border border-slate-700 bg-slate-950 p-2 text-slate-300">DL Photo<input name="dl_photo" type="file" accept="image/*" class="mt-1 w-full text-[10px]"/></label>
          </div>
          ${state.kycError ? `<p class="text-xs text-red-400">${esc(state.kycError)}</p>` : ""}
          <button type="submit" ${state.kycSubmitting ? "disabled" : ""} class="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950">
            ${state.kycSubmitting ? "Compressing & Uploading..." : "Submit KYC for Approval"}
          </button>
        </form>
      </div>
    </div>
  `;
}

function activeRideHtml(): string {
  const r = state.activeRide;
  const cust = state.customerProfile;
  const st = String(r.status || "accepted").toLowerCase();
  const pickKm =
    state.gps && r.pickup_lat && r.pickup_lng
      ? haversineKm(state.gps.lat, state.gps.lng, Number(r.pickup_lat), Number(r.pickup_lng)).toFixed(2)
      : null;

  return `
    <div class="space-y-3">
      <div class="surface-card rounded-3xl border border-emerald-500/35 bg-slate-900 p-4 space-y-3">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <span class="rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-black uppercase text-emerald-300">${esc(st)}</span>
            ${String(r.service_type || "").toLowerCase() === "parcel" ? `<span class="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-black uppercase text-amber-300">📦 PARCEL</span>` : ""}
          </div>
          <span class="text-lg font-black text-emerald-400">₹${esc(r.fare_amount)} <span class="text-[10px] text-slate-400">(0% Comm)</span></span>
        </div>

        <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950 p-3 space-y-1.5 text-xs">
          <p class="text-emerald-300 font-bold">Pickup ${pickKm ? `(${pickKm} km away)` : ""}</p>
          <p class="text-white">${esc(r.pickup_address)}</p>
          <p class="pt-1 text-red-300 font-bold">Drop (${Number(r.distance_km || 0).toFixed(2)} km trip)</p>
          <p class="text-white">${esc(r.drop_address)}</p>
        </div>

        <div class="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-950 p-3">
          <div>
            <p class="text-sm font-bold text-white">${esc(cust?.full_name || "Customer")}</p>
            <p class="text-[11px] text-slate-400">${cust?.phone && String(cust.phone).trim() ? esc(cust.phone) : "Number Hidden (Privacy Mode)"}</p>
          </div>
          ${
            cust?.phone && String(cust.phone).trim()
              ? `<a href="tel:${esc(cust.phone)}" class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-black text-slate-950">${ICONS.phone} Call</a>`
              : `<span class="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[10px] font-bold text-slate-400">Chat Only</span>`
          }
        </div>

        <div class="grid grid-cols-2 gap-2">
          <a href="${navUrl(Number(r.pickup_lat), Number(r.pickup_lng))}" target="_blank" rel="noopener" class="flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 py-2.5 text-xs font-bold text-sky-300">${ICONS.nav} Nav Pickup</a>
          <a href="${navUrl(Number(r.drop_lat), Number(r.drop_lng))}" target="_blank" rel="noopener" class="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2.5 text-xs font-bold text-emerald-300">${ICONS.nav} Nav Drop</a>
        </div>

        ${
          st === "accepted"
            ? `<button id="btn-arrived" type="button" class="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950">Reached Pickup</button>`
            : ""
        }

        ${
          st === "arrived"
            ? `
              <div class="flex gap-2">
                <input id="inp-otp" maxlength="4" inputmode="numeric" value="${esc(state.otpInput)}" placeholder="4-Digit OTP" class="w-36 rounded-xl border border-emerald-500/40 bg-slate-950 px-3 py-2.5 text-center text-base font-black tracking-widest text-white"/>
                <button id="btn-start-ride" type="button" class="flex-1 rounded-xl bg-emerald-500 py-2.5 text-sm font-black text-slate-950">Verify &amp; Start</button>
              </div>
            `
            : ""
        }

        ${(() => {
          const live = computeLiveFare(
            r,
            state.gps?.lat ?? state.profile?.current_lat,
            state.gps?.lng ?? state.profile?.current_lng
          );
          const useEarly = Boolean((state as any).useEarlyQr) && live.isEarly;
          const activeFare = useEarly ? live.fare : live.origFare;
          const btnHtml =
            st === "started"
              ? `<button id="btn-show-qr" type="button" class="w-full rounded-xl bg-amber-400 py-3 text-sm font-black text-slate-950">Reached Drop • Collect ₹${activeFare}</button>`
              : "";
          const qrHtml =
            state.showCollectQr && st === "started"
              ? `
                <div class="surface-base rounded-2xl border border-emerald-500/35 bg-slate-950 p-4 text-center space-y-3">
                  <p class="text-xs font-bold text-emerald-300">Customer UPI Scan / Cash Collect</p>
                  ${
                    live.isEarly
                      ? `<button id="btn-toggle-early-qr" type="button" class="w-full rounded-xl border ${
                          useEarly
                            ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                            : "border-amber-400/40 bg-gradient-to-r from-amber-500/15 via-emerald-500/15 to-sky-500/15 text-amber-200"
                        } px-3 py-2 text-[11px] font-bold">
                          ${
                            useEarly
                              ? `✓ Early Drop QR Active: ₹${live.fare} (${live.drvKm} / ${live.bookedKm} km) • Tap for Booked ₹${live.origFare}`
                              : `⚡ Early Drop? Use ₹${live.fare} for ${live.drvKm} / ${live.bookedKm} km`
                          }
                        </button>`
                      : ""
                  }
                  ${
                    state.qrDataUrl
                      ? `<img src="${state.qrDataUrl}" alt="UPI QR" class="mx-auto h-44 w-44 rounded-2xl bg-white p-2"/>`
                      : `<p class="text-xs text-slate-400">UPI ID: ${esc(state.profile?.upi_id || "Not set")}</p>`
                  }
                  <p class="text-sm font-black text-white">Collect ₹${activeFare} (${esc(state.profile?.upi_id || "Cash")})</p>
                  <button id="btn-complete-ride" type="button" class="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950">Collect Cash / Payment Received</button>
                </div>
              `
              : "";
          return renderCaptainOnlineProofBox(r, "rides") + btnHtml + qrHtml;
        })()}

        ${
          st === "accepted" || st === "arrived"
            ? `<button id="btn-cap-cancel-ride" type="button" class="w-full rounded-xl border border-red-500/35 bg-red-500/10 py-2.5 text-xs font-bold text-red-300">Cancel Ride</button>`
            : ""
        }

        <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950 p-3 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <p class="text-[11px] font-bold text-slate-400">IN-APP PRIVACY CHAT</p>
            <button id="btn-cap-share-loc" type="button" class="whitespace-nowrap rounded-lg border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-black text-sky-300">📍 Share Location</button>
          </div>
          <div id="chat-box" class="max-h-32 overflow-y-auto space-y-1 text-xs">
            ${
              state.messages.filter((m) => !String(m.message || "").startsWith("__CRWO_RATING__:")).length
                ? state.messages
                    .filter((m) => !String(m.message || "").startsWith("__CRWO_RATING__:"))
                    .map((m) => {
                      const me = m.sender_id === state.profile?.id;
                      return `<div class="${me ? "text-right" : "text-left"}"><span class="inline-block max-w-[85%] break-words rounded-xl px-3 py-1.5 text-left ${
                        me ? "bg-emerald-500 text-slate-950 font-semibold" : "bg-slate-800 text-slate-100"
                      }">${renderChatMessageHtml(m.message)}</span></div>`;
                    })
                    .join("")
                : `<p class="text-slate-500">No messages yet.</p>`
            }
          </div>
          <form id="chat-form" class="flex gap-2">
            <input id="chat-inp" placeholder="Message customer..." class="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"/>
            <button type="submit" class="rounded-xl bg-emerald-500 px-3 py-2 text-xs font-black text-slate-950">Send</button>
          </form>
        </div>
      </div>
    </div>
  `;
}

function homeHtml(): string {
  const p = state.profile;
  if (!p) return "";
  if (!state.kyc || state.kyc.kyc_status === "rejected") return kycFormHtml();
  if (state.kyc.kyc_status === "pending" && !p.is_verified) {
    return `
      <div class="mx-auto max-w-xl px-3 py-6">
        <div class="surface-card rounded-3xl border border-amber-500/35 bg-slate-900 p-6 text-center space-y-3">
          <p class="text-2xl">⏳</p>
          <h2 class="text-base font-black text-white">KYC Verification Pending</h2>
          <p class="text-xs text-slate-400">Your KYC verification is under admin review. Once approved, you can go online and accept orders.</p>
          <button id="btn-refresh-kyc" type="button" class="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-300">Check Status</button>
        </div>
      </div>
    `;
  }

  const t = tr();
  const maxWaveKm = (createdAt: string) => {
    const s = (Date.now() - new Date(createdAt).getTime()) / 1000;
    return !Number.isFinite(s) || s < 15 ? 1.5 : s < 30 ? 3.0 : 5.0;
  };
  const visibleIncoming = state.incomingRides.filter((r) => {
    if (state.rejectedIds.includes(r.id)) return false;
    const st = String(r.service_type || "ride").toLowerCase();
    if (st === "parcel" && p.mode_parcel === false) return false;
    if (st === "food" && p.mode_food === false) return false;
    if (st === "grocery" && p.mode_grocery === false) return false;
    if ((st === "ride" || !r.service_type) && p.mode_ride === false) return false;
    if (state.gps && r.pickup_lat && r.pickup_lng) {
      return haversineKm(state.gps.lat, state.gps.lng, Number(r.pickup_lat), Number(r.pickup_lng)) <= maxWaveKm(r.created_at);
    }
    return true;
  });

  const gate = getBillingGate(p);

  return `
    <div class="mx-auto max-w-xl px-3 py-3 space-y-3">
      ${
        gate.blocked
          ? `<div class="rounded-2xl border border-red-500/45 bg-red-950/35 p-3.5 text-xs text-red-200 space-y-2">
              <p class="font-semibold">${
                gate.blockedDue
                  ? `⚠️ Maintenance Wallet exceeds the ₹99 limit (₹${gate.due.toFixed(2)}). Pay at least ₹${Math.max(1, Math.ceil(gate.due - 98))} to bring it down to ₹98 or ₹0 to go online.`
                  : "⚠️ Your ₹99 Monthly Subscription is inactive. Pay ₹99 in the Support tab or switch to the 2% Plan to go online."
              }</p>
              <button id="btn-apk-go-sup" type="button" class="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-black text-slate-950">Go to Support &amp; Clear Now</button>
            </div>`
          : ""
      }
      <div class="surface-card rounded-3xl border border-emerald-500/25 bg-slate-900 p-4 flex items-center justify-between gap-3">
        <div>
          <p class="text-base font-black text-white">${esc(p.full_name)} ${p.is_verified ? "✓" : ""}</p>
          <p class="text-[11px] text-slate-400 uppercase">${esc(p.vehicle_type)} • ${esc(p.vehicle_number || "")}</p>
          ${
            state.riderStats
              ? `<p class="mt-1 inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-300">★ ${
                  state.riderStats.count > 0 ? `${state.riderStats.avg.toFixed(1)} (${state.riderStats.count})` : "New"
                } • ${state.riderStats.completed} Rides</p>`
              : ""
          }
          <p class="mt-0.5 flex items-center gap-1 text-[10px] text-emerald-400">${ICONS.gps} ${esc(state.gpsStatus)}</p>
        </div>
        <button id="btn-online" type="button" ${state.togglingOnline || state.activeRide || riderParcelState.active || riderFoodState.active || riderFoodState.outgoingTransfer ? "disabled" : ""} title="${state.activeRide || riderParcelState.active || riderFoodState.active || riderFoodState.outgoingTransfer ? "Complete your active order/transfer before going offline" : ""}" class="rounded-2xl px-4 py-2.5 text-xs font-black shadow-lg ${
          state.activeRide || riderParcelState.active || riderFoodState.active || riderFoodState.outgoingTransfer
            ? "cursor-not-allowed border border-amber-500/40 bg-amber-500/15 text-amber-300 opacity-70"
            : p.is_online
              ? "bg-emerald-500 text-slate-950"
              : "border border-slate-700 bg-slate-950 text-slate-300"
        }">${riderFoodState.outgoingTransfer ? "● Transferring" : riderFoodState.active ? "● On Food" : riderParcelState.active ? "● On Parcel" : state.activeRide ? "● On Ride" : p.is_online ? `● ${esc(t.online)}` : esc(t.offline)}</button>
      </div>

      ${
        riderFoodState.active || riderFoodState.outgoingTransfer
          ? renderRiderFoodSectionHtml(p, state.gps)
          : riderParcelState.active
          ? renderRiderParcelSectionHtml(p, state.gps)
          : state.activeRide
          ? activeRideHtml()
          : (() => {
              const parcelCardsHtml = renderRiderParcelSectionHtml(p, state.gps);
              const foodCardsHtml = renderRiderFoodSectionHtml(p, state.gps);
              const hasParcelCards = parcelCardsHtml.trim().length > 0;
              const hasFoodCards = foodCardsHtml.trim().length > 0;
              return `
            <div class="space-y-2.5">
              <div class="flex items-center justify-between px-1">
                <h2 class="text-xs font-extrabold uppercase tracking-wider text-slate-400">Incoming Rides (${visibleIncoming.length})</h2>
                <button id="btn-ref-rides" type="button" class="text-xs font-bold text-emerald-400">Refresh</button>
              </div>
              ${
                !p.is_online
                  ? `<div class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-6 text-center text-xs text-slate-400">Go <b>ONLINE</b> to receive instant ride, parcel &amp; food alerts.</div>`
                  : visibleIncoming.length === 0 && !hasParcelCards && !hasFoodCards
                    ? `<div class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-6 text-center text-xs text-slate-400">${esc(t.waiting)}</div>`
                    : visibleIncoming
                        .map((r) => {
                          const pKm =
                            state.gps && r.pickup_lat && r.pickup_lng
                              ? haversineKm(state.gps.lat, state.gps.lng, Number(r.pickup_lat), Number(r.pickup_lng)).toFixed(2)
                              : null;
                          return `
                            <div class="surface-card rounded-3xl border border-emerald-500/35 bg-slate-900 p-4 space-y-3 shadow-xl">
                              <div class="flex items-center justify-between gap-2">
                                <div class="flex items-center gap-2">
                                  <span class="text-xl font-black text-emerald-400">₹${esc(r.fare_amount)}</span>
                                  ${
                                    String(r.service_type || "").toLowerCase() === "parcel"
                                      ? `<span class="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-black uppercase text-amber-300">📦 PARCEL</span>`
                                      : `<span class="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-300">${String(r.vehicle_type || p.vehicle_type || "bike").toLowerCase() === "cab" ? "🚗 CAB" : String(r.vehicle_type || p.vehicle_type || "bike").toLowerCase() === "auto" ? "🛺 AUTO" : "🏍️ BIKE"}</span>`
                                  }
                                </div>
                                <div class="flex flex-wrap justify-end gap-1.5 text-[10px] font-bold">
                                  ${pKm ? `<span class="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-sky-300">Pickup: ${pKm} km</span>` : ""}
                                  <span class="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-emerald-300">Trip: ${Number(r.distance_km || 0).toFixed(2)} km</span>
                                </div>
                              </div>
                              <div class="space-y-1 text-xs">
                                <p class="text-emerald-300 font-semibold">● ${esc(r.pickup_address)}</p>
                                <p class="text-red-300 font-semibold">● ${esc(r.drop_address)}</p>
                              </div>
                              <div class="grid grid-cols-3 gap-2">
                                <button type="button" data-rej="${esc(r.id)}" class="rounded-xl border border-red-500/35 bg-red-500/10 py-2.5 text-xs font-bold text-red-300">${esc(t.reject)}</button>
                                <button type="button" data-acc="${esc(r.id)}" class="col-span-2 rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950">${esc(t.accept)}</button>
                              </div>
                            </div>
                          `;
                        })
                        .join("")
              }
              ${foodCardsHtml}
              ${parcelCardsHtml}
            </div>
          `;
            })()
      }
    </div>
  `;
}

function walletHtml(): string {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfWeek = startOfDay - ((now.getDay() + 6) % 7) * 86400000;
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const startOfYear = new Date(now.getFullYear(), 0, 1).getTime();

  const completed = state.history.filter((r) => r.status === "completed");
  const sumSince = (ts: number) =>
    completed
      .filter((r) => new Date(r.completed_at || r.created_at).getTime() >= ts)
      .reduce((acc, r) => ({ amt: acc.amt + Number(r.fare_amount || 0), cnt: acc.cnt + 1 }), { amt: 0, cnt: 0 });

  const today = sumSince(startOfDay);
  const week = sumSince(startOfWeek);
  const month = sumSince(startOfMonth);
  const year = sumSince(startOfYear);

  type Bucket = { label: string; amt: number; cnt: number };
  const buckets: Bucket[] = [];
  const wr = state.walletRange;

  if (wr === "daily") {
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const s = d.getTime();
      const e = s + 86400000;
      const items = completed.filter((r) => {
        const t = new Date(r.completed_at || r.created_at).getTime();
        return t >= s && t < e;
      });
      buckets.push({
        label: i === 0 ? "Today" : d.toLocaleDateString("en-IN", { weekday: "short" }),
        amt: items.reduce((a, r) => a + Number(r.fare_amount || 0), 0),
        cnt: items.length,
      });
    }
  } else if (wr === "weekly") {
    for (let i = 3; i >= 0; i--) {
      const s = startOfWeek - i * 7 * 86400000;
      const e = s + 7 * 86400000;
      const items = completed.filter((r) => {
        const t = new Date(r.completed_at || r.created_at).getTime();
        return t >= s && t < e;
      });
      buckets.push({
        label: i === 0 ? "This Wk" : `W-${i}`,
        amt: items.reduce((a, r) => a + Number(r.fare_amount || 0), 0),
        cnt: items.length,
      });
    }
  } else if (wr === "monthly") {
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const s = d.getTime();
      const e = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
      const items = completed.filter((r) => {
        const t = new Date(r.completed_at || r.created_at).getTime();
        return t >= s && t < e;
      });
      buckets.push({
        label: d.toLocaleDateString("en-IN", { month: "short" }),
        amt: items.reduce((a, r) => a + Number(r.fare_amount || 0), 0),
        cnt: items.length,
      });
    }
  } else {
    for (let i = 2; i >= 0; i--) {
      const yr = now.getFullYear() - i;
      const s = new Date(yr, 0, 1).getTime();
      const e = new Date(yr + 1, 0, 1).getTime();
      const items = completed.filter((r) => {
        const t = new Date(r.completed_at || r.created_at).getTime();
        return t >= s && t < e;
      });
      buckets.push({
        label: String(yr),
        amt: items.reduce((a, r) => a + Number(r.fare_amount || 0), 0),
        cnt: items.length,
      });
    }
  }

  const maxAmt = Math.max(100, ...buckets.map((b) => b.amt));
  const rangeTotal = buckets.reduce((a, b) => a + b.amt, 0);
  const rangeRides = buckets.reduce((a, b) => a + b.cnt, 0);

  return `
    <div class="mx-auto max-w-xl px-3 py-4 space-y-3">
      <div class="surface-card rounded-3xl border border-emerald-500/30 bg-slate-900 p-5 text-center space-y-1">
        <p class="text-[11px] font-bold uppercase tracking-wider text-emerald-400">Today's Earnings (Resets Daily)</p>
        <p class="text-3xl font-black text-white">₹${today.amt}</p>
        <p class="text-xs text-slate-400">${today.cnt} Rides • ₹0 Commission Paid</p>
      </div>

      <div class="grid grid-cols-3 gap-2 text-center">
        <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-3">
          <p class="text-[10px] text-slate-400 font-bold">This Week</p>
          <p class="mt-1 text-base font-black text-amber-300">₹${week.amt}</p>
          <p class="text-[10px] text-slate-500">${week.cnt} rides</p>
        </div>
        <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-3">
          <p class="text-[10px] text-slate-400 font-bold">This Month</p>
          <p class="mt-1 text-base font-black text-emerald-400">₹${month.amt}</p>
          <p class="text-[10px] text-slate-500">${month.cnt} rides</p>
        </div>
        <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-3">
          <p class="text-[10px] text-slate-400 font-bold">This Year</p>
          <p class="mt-1 text-base font-black text-sky-400">₹${year.amt}</p>
          <p class="text-[10px] text-slate-500">${year.cnt} rides</p>
        </div>
      </div>

      <div class="surface-card rounded-3xl border border-emerald-500/25 bg-slate-900 p-4 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h3 class="text-xs font-extrabold uppercase tracking-wider text-white">Earnings Statistics</h3>
            <p class="text-[10px] text-slate-400">₹${rangeTotal} across ${rangeRides} rides</p>
          </div>
          <div class="flex rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-[10px] font-bold">
            ${(["daily", "weekly", "monthly", "yearly"] as const)
              .map(
                (r) =>
                  `<button type="button" data-wrange="${r}" class="rounded-lg px-2 py-1 capitalize ${
                    wr === r ? "bg-emerald-500 text-slate-950" : "text-slate-400"
                  }">${r}</button>`
              )
              .join("")}
          </div>
        </div>

        <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950 p-3">
          <div class="grid gap-2 items-end h-36" style="grid-template-columns: repeat(${buckets.length}, minmax(0, 1fr));">
            ${buckets
              .map((b) => {
                const pct = b.amt > 0 ? Math.max(12, Math.round((b.amt / maxAmt) * 100)) : 4;
                return `
                  <div class="flex flex-col items-center justify-end h-full gap-1">
                    <span class="text-[9px] font-bold text-emerald-300 truncate">${b.amt > 0 ? `₹${b.amt}` : ""}</span>
                    <div class="w-full max-w-[30px] rounded-t-lg ${
                      b.amt > 0 ? "bg-gradient-to-t from-emerald-600 to-emerald-400" : "bg-slate-800"
                    }" style="height: ${pct}%;"></div>
                    <span class="text-[9px] font-semibold text-slate-400 truncate">${esc(b.label)}</span>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>
      </div>

      ${renderRiderFoodFloatingWalletHtml()}
    </div>
  `;
}

function historyHtml(): string {
  const catOf = (r: any): "bike" | "parcel" | "kirana" | "food" => {
    const vt = String(r.history_cat || "").toLowerCase();
    if (vt === "food" || vt === "kirana" || vt === "parcel" || vt === "bike") return vt as any;
    const rawVt = String(r.vehicle_type || "").toUpperCase();
    const st = String(r.service_type || "").toLowerCase();
    if (rawVt === "KIRANA" || st === "grocery") return "kirana";
    if (rawVt === "FOOD" || st === "food") return "food";
    if (rawVt === "PARCEL" || st === "parcel") return "parcel";
    return "bike";
  };
  const counts = { all: state.history.length, bike: 0, parcel: 0, kirana: 0, food: 0 };
  state.history.forEach((r) => { counts[catOf(r)] += 1; });
  const hf = state.historyFilter || "all";
  const shown = hf === "all" ? state.history : state.history.filter((r) => catOf(r) === hf);

  const earlyBox = (r: any): string => {
    const bookedKm = Number(r.distance_km || 0);
    const actualKm = Number(r.actual_distance_km || 0);
    const finalFare = Number(r.fare_amount || 0);
    const origFare = Number(r.original_fare_amount || 0);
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
            <p class="text-[10px] font-bold uppercase text-slate-300">Final Fare Earned</p>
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
  };

  const gridBtns: Array<{ id: "bike" | "parcel" | "kirana" | "food"; icon: string; lbl: string; actCls: string }> = [
    { id: "bike", icon: "🏍️", lbl: "Bike", actCls: "bg-emerald-500 text-slate-950 border-emerald-400 shadow-lg shadow-emerald-500/25" },
    { id: "parcel", icon: "📦", lbl: "Parcel", actCls: "bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-400/25" },
    { id: "kirana", icon: "🛒", lbl: "Kirana", actCls: "bg-red-600 text-white border-red-400 shadow-lg shadow-red-600/30" },
    { id: "food", icon: "🍔", lbl: "Food", actCls: "bg-orange-500 text-white border-orange-400 shadow-lg shadow-orange-500/30" },
  ];

  const badgeMeta = (cat: "bike" | "parcel" | "kirana" | "food", r: any) => {
    if (cat === "kirana") return { txt: "🛒 KIRANA", cls: "bg-red-600/20 text-red-300 border-red-500/45" };
    if (cat === "food") return { txt: "🍔 FOOD", cls: "bg-orange-500/20 text-orange-300 border-orange-500/45" };
    if (cat === "parcel") return { txt: "📦 PARCEL", cls: "bg-amber-500/20 text-amber-300 border-amber-500/45" };
    return { txt: `🏍️ ${String(r.vehicle_type || "BIKE").toUpperCase()}`, cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35" };
  };

  return `
    <div class="mx-auto max-w-xl px-3 py-4 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <h2 class="text-sm font-black text-white">History (${shown.length})</h2>
          ${hf !== "all" ? `<button type="button" data-hfilt="all" class="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[10px] font-bold text-slate-300">Show All (${counts.all})</button>` : ""}
        </div>
        <button id="btn-hist-ref" type="button" class="text-xs font-bold text-emerald-400">Refresh</button>
      </div>

      <!-- 4-Grid Service Filter Buttons: Bike | Parcel | Kirana | Food -->
      <div class="grid grid-cols-4 gap-2">
        ${gridBtns
          .map((g) => {
            const active = hf === g.id;
            return `<button type="button" data-hfilt="${g.id}" class="flex flex-col items-center justify-center rounded-2xl border py-2.5 px-1 transition ${
              active ? g.actCls : "border-slate-800 bg-slate-900 text-slate-200 hover:border-slate-700"
            }">
              <span class="text-lg leading-none">${g.icon}</span>
              <span class="mt-1 text-[11px] font-black leading-tight">${g.lbl}</span>
              <span class="mt-0.5 font-mono text-[9.5px] font-bold ${active ? "opacity-90" : "text-slate-400"}">${counts[g.id]}</span>
            </button>`;
          })
          .join("")}
      </div>

      ${
        shown.length === 0
          ? `<div class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">No ${hf === "all" ? "" : hf.toUpperCase() + " "}orders yet.</div>`
          : shown
              .map((r) => {
                const cat = catOf(r);
                const bm = badgeMeta(cat, r);
                const isCanc = r.status === "cancelled";
                return `
                  <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-2">
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="rounded-full border px-2 py-0.5 text-[10px] font-black uppercase ${bm.cls}">${bm.txt}</span>
                        <span class="rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          isCanc
                            ? "bg-red-500/15 text-red-300 border-red-500/35"
                            : "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                        }">${esc(r.status)}</span>
                        ${r.order_code ? `<span class="font-mono text-[10px] font-black text-slate-300">${esc(r.order_code)}</span>` : ""}
                      </div>
                      <span class="shrink-0 font-mono text-sm font-black text-emerald-400">₹${esc(r.fare_amount)}</span>
                    </div>
                    <p class="text-xs text-slate-300 truncate">● ${esc(r.pickup_address)}</p>
                    <p class="text-xs text-slate-400 truncate">→ ${esc(r.drop_address)}</p>
                    ${earlyBox(r)}
                    <div class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-400">
                      <span class="min-w-0 flex-1 leading-snug pr-1">${new Date(r.created_at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} · Total: ${Number(r.actual_distance_km > 0 ? r.actual_distance_km : r.distance_km || 0).toFixed(1)} km</span>
                      <button type="button" data-qride="${esc(r.id)}" class="shrink-0 whitespace-nowrap rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-[11px] font-bold text-amber-300">Help / Raise Query</button>
                    </div>
                  </div>`;
              })
              .join("")
      }
    </div>
  `;
}

function profileHtml(): string {
  const p = state.profile || {};
  const k = state.kyc || {};
  const dueStr = k.optional_docs_due_at
    ? new Date(k.optional_docs_due_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : "12 Months";
  const hasDl = Boolean(k.dl_doc_path);
  const hasIns = Boolean(k.insurance_doc_path);
  const hasPuc = Boolean(k.puc_doc_path);
  const pendingCount = [!hasDl, !hasIns, !hasPuc].filter(Boolean).length;
  return `
    <div class="mx-auto max-w-xl px-3 py-4 space-y-4 overflow-x-hidden">
      <div class="surface-card rounded-3xl border border-emerald-500/35 bg-slate-900 p-5 flex items-center gap-4">
        ${
          p.avatar_url
            ? `<img src="${esc(p.avatar_url)}" alt="Captain Photo" class="h-16 w-16 shrink-0 rounded-2xl object-cover ring-2 ring-emerald-400/60" />`
            : `<div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-emerald-500 text-slate-950 font-black text-xl">CR</div>`
        }
        <div class="min-w-0 flex-1 space-y-1.5">
          <h3 class="text-sm font-black text-white">Profile Photo (ID Card &amp; Rides)</h3>
          ${
            p.avatar_url
              ? `<p class="text-[11px] text-slate-400 leading-snug">Shown to customers when you accept a ride and on your CRWO Official Captain ID Card.</p>`
              : `<p class="text-[11px] text-slate-400 leading-snug">Upload your photo to show to customers when you accept a ride &amp; on your ID Card.</p>
                 <label class="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-black text-slate-950 ${state.avatarUploading ? "opacity-60 pointer-events-none" : ""}">
                   <span>${state.avatarUploading ? "Uploading..." : "Upload Photo"}</span>
                   <input id="inp-avatar-file" type="file" accept="image/*" class="hidden" ${state.avatarUploading ? "disabled" : ""} />
                 </label>`
          }
        </div>
      </div>

      <form id="prof-form" class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-5 space-y-3">
        <h2 class="text-base font-black text-white">Captain Profile</h2>
        <input name="full_name" value="${esc(p.full_name || "")}" required placeholder="Full Name" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"/>
        <input name="phone" value="${esc(p.phone || "")}" required placeholder="Mobile Number" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"/>
        <div class="grid grid-cols-2 gap-2">
          <select name="vehicle_type" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
            <option value="bike"${p.vehicle_type === "bike" ? " selected" : ""}>Bike</option>
            <option value="auto"${p.vehicle_type === "auto" ? " selected" : ""}>Auto</option>
            <option value="cab"${p.vehicle_type === "cab" ? " selected" : ""}>Cab</option>
          </select>
          <input name="vehicle_number" value="${esc(p.vehicle_number || "")}" required placeholder="Vehicle Number" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white uppercase"/>
        </div>
        <input name="upi_id" value="${esc(p.upi_id || "")}" required placeholder="UPI ID (for QR payments)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"/>
        <button type="submit" class="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950">Save Profile</button>
      </form>

      <div class="surface-card rounded-3xl border border-emerald-500/35 bg-slate-900 p-5 space-y-3">
        <div>
          <h3 class="text-sm font-black text-white">❤️ The Work You Love</h3>
          <p class="text-[10px] text-slate-400">Only order types turned ON here will appear on your Home Radar.</p>
        </div>
        <div class="space-y-2 text-xs">
          ${[
            { k: "mode_ride", lbl: `🏍️ ${(p.vehicle_type || "Bike").toUpperCase()} Ride Only`, on: p.mode_ride !== false, onBg: "bg-emerald-500", onBorder: "border-emerald-500/45" },
            { k: "mode_food", lbl: "🍔 Food Only", on: Boolean(p.mode_food), onBg: "bg-orange-500", onBorder: "border-orange-500/45" },
            { k: "mode_parcel", lbl: "📦 Parcel Only", on: Boolean(p.mode_parcel), onBg: "bg-amber-400", onBorder: "border-amber-400/45" },
            { k: "mode_grocery", lbl: "🛒 Kirana / Grocery Only", on: Boolean(p.mode_grocery), onBg: "bg-red-600", onBorder: "border-red-500/45" },
          ]
            .map(
              (m) => `
            <div class="flex items-center justify-between rounded-2xl border ${m.on ? m.onBorder : "border-slate-800"} bg-slate-950 px-3.5 py-3">
              <span class="font-bold text-white">${m.lbl}</span>
              <button type="button" data-wmode-btn="${m.k}" data-wmode-val="${m.on ? "1" : "0"}" aria-pressed="${m.on ? "true" : "false"}" class="inline-flex items-center gap-2 rounded-full border ${m.on ? m.onBorder + " bg-slate-900" : "border-slate-700 bg-slate-900"} px-2 py-1">
                <span class="text-[10px] font-black uppercase ${m.on ? "text-emerald-400" : "text-slate-400"}">${m.on ? "ON" : "OFF"}</span>
                <span class="relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition-colors ${m.on ? m.onBg : "bg-slate-700"}">
                  <span class="inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${m.on ? "translate-x-5" : "translate-x-0.5"}"></span>
                </span>
              </button>
            </div>`
            )
            .join("")}
        </div>
      </div>

      <form id="pending-docs-form" class="surface-card rounded-3xl border ${pendingCount > 0 ? "border-amber-500/35" : "border-emerald-500/30"} bg-slate-900 p-5 space-y-3 text-xs">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-black text-white">Incomplete / Optional Documents</h3>
            <p class="text-[10px] text-slate-400">Due within 12 months (${esc(dueStr)})</p>
          </div>
          <span class="rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
            pendingCount > 0 ? "bg-amber-500/15 text-amber-300" : "bg-emerald-500/15 text-emerald-300"
          }">${pendingCount > 0 ? `${pendingCount} Pending` : "All Complete ✓"}</span>
        </div>

        <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950 p-3 space-y-2">
          <div class="flex items-center justify-between">
            <span class="font-bold text-white">Driving License (DL)</span>
            <span class="text-[10px] font-bold ${hasDl ? "text-emerald-400" : "text-amber-300"}">${hasDl ? "Uploaded ✓" : "Pending"}</span>
          </div>
          <input name="dl_number" value="${esc(k.dl_number || "")}" placeholder="DL Number" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white uppercase"/>
          <input name="dl_photo" type="file" accept="image/*" class="w-full text-[11px] text-slate-300"/>
        </div>

        <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950 p-3 space-y-2">
          <div class="flex items-center justify-between">
            <span class="font-bold text-white">Vehicle Insurance</span>
            <span class="text-[10px] font-bold ${hasIns ? "text-emerald-400" : "text-amber-300"}">${hasIns ? "Uploaded ✓" : "Pending"}</span>
          </div>
          <input name="insurance_number" value="${esc(k.insurance_number || "")}" placeholder="Insurance Policy Number" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white uppercase"/>
          <input name="insurance_photo" type="file" accept="image/*" class="w-full text-[11px] text-slate-300"/>
        </div>

        <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950 p-3 space-y-2">
          <div class="flex items-center justify-between">
            <span class="font-bold text-white">Pollution Certificate (PUC)</span>
            <span class="text-[10px] font-bold ${hasPuc ? "text-emerald-400" : "text-amber-300"}">${hasPuc ? "Uploaded ✓" : "Pending"}</span>
          </div>
          <input name="puc_number" value="${esc(k.puc_number || "")}" placeholder="PUC Certificate Number" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white uppercase"/>
          <input name="puc_photo" type="file" accept="image/*" class="w-full text-[11px] text-slate-300"/>
        </div>

        <button type="submit" ${state.docsUploading ? "disabled" : ""} class="w-full rounded-xl bg-amber-400 py-2.5 text-xs font-black text-slate-950">
          ${state.docsUploading ? "Compressing & Uploading..." : "Upload / Update Pending Docs"}
        </button>
      </form>

      <button id="btn-prof-support" type="button" class="w-full rounded-2xl border border-amber-500/35 bg-amber-500/10 py-3 text-xs font-bold text-amber-300">Contact CRWO Support (${esc(CONFIG.SUPPORT_EMAIL)})</button>
    </div>
  `;
}

function idCardHtml(): string {
  const p = state.profile || {};
  const kyc = state.kyc;
  const isAct = Boolean(p.is_verified);
  const kycDone = kyc?.kyc_status === "approved";
  const fullAddr = [p.address, p.city, p.state].filter(Boolean).join(", ");
  const dlNo = kyc?.dl_number || "Pending";
  return `
    <div class="mx-auto w-full max-w-md px-4 pb-24 pt-4 space-y-4">
      <div class="relative overflow-hidden rounded-3xl border border-emerald-500/40 bg-gradient-to-br from-slate-900 via-slate-950 to-emerald-950/60 p-5 shadow-2xl space-y-4">
        <div class="flex items-center justify-between border-b border-emerald-500/20 pb-3">
          <div class="flex items-center gap-2.5">
            ${
              p.avatar_url
                ? `<img src="${esc(p.avatar_url)}" alt="Captain Photo" class="h-11 w-11 shrink-0 rounded-xl object-cover ring-2 ring-emerald-400/60" />`
                : `<div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 font-black text-base">CR</div>`
            }
            <div>
              <p class="text-[10px] font-black tracking-widest uppercase text-emerald-400">CRWO OFFICIAL CAPTAIN</p>
              <h2 class="text-base font-black tracking-wide text-white">ID CARD</h2>
            </div>
          </div>
          <span class="rounded-full border px-2.5 py-1 text-[10px] font-black uppercase ${
            isAct ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300" : "border-red-500/40 bg-red-500/15 text-red-300"
          }">${isAct ? "ACTIVE" : "BLOCKED / INACTIVE"}</span>
        </div>
        <div class="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 flex items-center justify-between">
          <span class="text-[11px] font-bold uppercase text-emerald-200">CRWO ID NO</span>
          <span class="font-mono text-sm font-black tracking-wider text-emerald-300">${esc(p.crwo_id || "PENDING PIN")}</span>
        </div>
        <div class="grid grid-cols-2 gap-2.5 text-xs">
          <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
            <p class="text-[10px] uppercase text-slate-400">Name</p>
            <p class="mt-0.5 font-bold text-white">${esc(p.full_name || "—")}</p>
          </div>
          <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
            <p class="text-[10px] uppercase text-slate-400">Phone No</p>
            <p class="mt-0.5 font-mono font-bold text-white">${esc(p.phone || "—")}</p>
          </div>
          <div class="col-span-2 rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
            <p class="text-[10px] uppercase text-slate-400">Address</p>
            <p class="mt-0.5 font-semibold text-slate-200">${esc(fullAddr || "Not set — update below")}</p>
          </div>
          <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
            <p class="text-[10px] uppercase text-slate-400">PIN Code</p>
            <p class="mt-0.5 font-mono font-bold text-white">${esc(p.pincode || "—")}</p>
          </div>
          <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
            <p class="text-[10px] uppercase text-slate-400">DL No</p>
            <p class="mt-0.5 font-mono font-bold text-white">${esc(dlNo)}</p>
          </div>
          <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
            <p class="text-[10px] uppercase text-slate-400">KYC Status</p>
            <p class="mt-0.5 font-black ${kycDone ? "text-emerald-400" : "text-amber-300"}">${kycDone ? "VERIFIED" : "PENDING"}</p>
          </div>
          <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
            <p class="text-[10px] uppercase text-slate-400">Vehicle</p>
            <p class="mt-0.5 font-bold uppercase text-white">${esc((p.vehicle_type || "—") + " · " + (p.vehicle_number || "—"))}</p>
          </div>
        </div>
        <div class="flex items-end justify-between border-t border-emerald-500/20 pt-3">
          <button id="btn-apk-id-print" type="button" class="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-bold text-emerald-300">Save / Print</button>
          <div class="text-right">
            <p class="text-[9px] italic text-slate-400">Authorized &amp; Verified</p>
            <p class="text-[11px] font-black tracking-wide text-emerald-400">Digitally Signed by CRWO</p>
          </div>
        </div>
      </div>
      <form id="idcard-addr-form" class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-4 space-y-2.5">
        <h3 class="text-xs font-bold text-white">${p.crwo_id ? "Update Address &amp; PIN" : "Generate Your CRWO ID Card (Enter PIN &amp; Address)"}</h3>
        <input name="address" value="${esc(p.address || "")}" placeholder="Full Address" required class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"/>
        <div class="grid grid-cols-3 gap-2">
          <input name="city" value="${esc(p.city || "")}" placeholder="City" required class="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"/>
          <input name="state" value="${esc(p.state || "")}" placeholder="State" required class="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"/>
          <input name="pincode" value="${esc(p.pincode || "")}" placeholder="6-digit PIN" maxlength="6" required class="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs font-mono text-white"/>
        </div>
        <button type="submit" class="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950">Save &amp; Update ID</button>
      </form>
    </div>
  `;
}

function render() {
  applyTheme();
  const root = document.getElementById("app");
  if (!root) return;
  let body = "";
  if (!state.user) body = authHtml();
  else if (state.tab === "idcard") body = idCardHtml();
  else if (state.tab === "support" || state.tab === "payments")
    body = renderBillingTabHtml(state.tab, state.profile, state.history);
  else if (state.tab === "wallet") body = walletHtml();
  else if (state.tab === "history") body = historyHtml();
  else if (state.tab === "profile") body = profileHtml();
  else body = homeHtml();

  root.innerHTML = `${headerHtml()}<main class="crwo-main">${body}</main>${bottomNavHtml()}`;
  bindEvents();
  try { (window as any).__crwoSyncPrivCard?.(); } catch {}
}

// ===================== ACTIONS & REALTIME =====================
async function openIdCardPdfModal() {
  const m = document.getElementById("modal");
  if (!m) return;
  const p = state.profile || {};
  const kyc = state.kyc;
  const isAct = Boolean(p.is_verified);
  const kycDone = kyc?.kyc_status === "approved";
  const fullAddr = [p.address, p.city, p.state].filter(Boolean).join(", ");
  const dlNo = kyc?.dl_number || "Pending";

  if (!p.id) {
    toast("Please sign in again to generate ID Card PDF.");
    return;
  }

  m.classList.remove("hidden");
  m.innerHTML = `
    <div class="surface-card w-full max-w-sm rounded-3xl border border-emerald-500/40 bg-slate-900 p-5 text-center space-y-2 shadow-2xl">
      <p class="text-sm font-black text-white">Preparing ID Card PDF...</p>
      <p class="text-xs text-slate-400">Creating your printable PDF and secure download link.</p>
    </div>
  `;

  try {
    const { pdfBlob, filename, previewDataUrl } = await generateIdCardPdfBlob({
      crwoId: p.crwo_id || "PENDING PIN",
      fullName: p.full_name || "—",
      phone: p.phone || "—",
      address: fullAddr || "Not set",
      pincode: p.pincode || "—",
      dlNo,
      kycStatus: kycDone ? "VERIFIED" : "PENDING",
      vehicle: `${p.vehicle_type || "—"} · ${p.vehicle_number || "—"}`,
      isActive: isAct,
      avatarUrl: p.avatar_url || null,
    });

    const storagePath = `${p.id}/${filename}`;
    const up = await sb.storage.from("id-cards").upload(storagePath, pdfBlob, {
      contentType: "application/pdf",
      upsert: true,
      cacheControl: "60",
    });
    if (up.error) throw up.error;

    const pub = sb.storage.from("id-cards").getPublicUrl(storagePath);
    const cacheBust = Date.now();
    const viewPdfUrl = `${pub.data.publicUrl}?v=${cacheBust}`;
    const downloadPdfUrl = `${pub.data.publicUrl}?download=${encodeURIComponent(filename)}&v=${cacheBust}`;

    m.innerHTML = `
      <div class="surface-card w-full max-w-sm rounded-3xl border border-emerald-500/40 bg-slate-900 p-4 space-y-3 shadow-2xl">
        <div class="flex items-center justify-between">
          <div class="min-w-0 pr-2">
            <h3 class="text-sm font-black text-white">CRWO ID Card PDF Ready</h3>
            <p class="text-[10px] text-slate-400 truncate">${esc(filename)}</p>
          </div>
          <button id="mid-x" type="button" class="shrink-0 rounded-lg border border-slate-700 px-2.5 py-1 text-xs font-bold text-slate-300">Close</button>
        </div>
        <div class="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950">
          <img src="${previewDataUrl}" alt="ID Card Preview" class="w-full h-auto block" />
        </div>
        <div class="grid grid-cols-2 gap-2">
          <a id="mid-dl" href="${esc(downloadPdfUrl)}" target="_blank" rel="noopener noreferrer" class="flex items-center justify-center rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950">Download PDF</a>
          <a id="mid-print" href="${esc(viewPdfUrl)}" target="_blank" rel="noopener noreferrer" class="flex items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2.5 text-xs font-black text-emerald-300">Open / Print PDF</a>
        </div>
        <p class="text-[10px] text-center text-slate-400">Opens in your phone browser/PDF viewer to save or print. Auto-cleans from storage after 1 hour.</p>
      </div>
    `;
    document.getElementById("mid-x")?.addEventListener("click", () => m.classList.add("hidden"));
  } catch (err: any) {
    m.classList.add("hidden");
    toast(err?.message || "Failed to generate ID Card PDF");
  }
}

function openQueryModal(rideId?: string) {
  const m = document.getElementById("modal");
  if (!m) return;
  m.classList.remove("hidden");
  m.innerHTML = `
    <div class="surface-card w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900 p-5 space-y-3">
      <div class="flex items-center justify-between"><h3 class="text-sm font-bold text-white">Help &amp; Support</h3><button id="mq-x" type="button" class="text-xs text-slate-400">Close</button></div>
      <form id="mq-form" class="space-y-2.5">
        <input name="topic" value="${rideId ? `Captain Query (Ride ${esc(rideId.slice(0, 8))})` : "Captain Support"}" required class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"/>
        <textarea name="message" rows="4" required placeholder="Describe your issue..." class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"></textarea>
        <button type="submit" class="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950">Send to Support</button>
      </form>
    </div>
  `;
  document.getElementById("mq-x")?.addEventListener("click", () => m.classList.add("hidden"));
  document.getElementById("mq-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target as HTMLFormElement);
    const topic = String(fd.get("topic") || "Support");
    const msg = String(fd.get("message") || "");
    await sb.from("support_messages").insert({
      user_id: state.profile?.id ?? null,
      sender_role: "rider",
      name: state.profile?.full_name || "CRWO Captain",
      email: state.user?.email || CONFIG.SUPPORT_EMAIL,
      topic,
      message: msg,
    });
    fetch(CONFIG.GMAIL_WEBHOOK, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({
        type: "support",
        name: state.profile?.full_name || "CRWO Captain",
        email: state.user?.email || CONFIG.SUPPORT_EMAIL,
        topic,
        message: msg,
      }),
    }).catch(() => {});
    m.classList.add("hidden");
    toast("Support query sent!");
  });
}

async function loadIncomingRides() {
  if (state.profile) {
    await Promise.all([
      refreshRiderParcels(sb, state.profile),
      refreshRiderFood(sb, state.profile),
    ]);
    if (
      state.profile.is_online &&
      (state.profile.mode_food || state.profile.mode_grocery) &&
      !state.activeRide &&
      !riderParcelState.active &&
      !riderFoodState.active &&
      !riderFoodState.outgoingTransfer
    ) {
      const fList = riderFoodState.incoming.filter((o) => {
        if (riderFoodState.rejectedIds.includes(o.id)) return false;
        if (o.order_type === "grocery") return Boolean(state.profile.mode_grocery);
        return Boolean(state.profile.mode_food);
      });
      const newF = fList.filter((o) => !riderFoodState.rungIds.has(o.id));
      if (newF.length > 0) {
        const ff = newF[0];
        const isGroc = ff.order_type === "grocery";
        newF.forEach((o) => riderFoodState.rungIds.add(o.id));
        state.tab = "home";
        if (state.soundEnabled) { if (isGroc) startKiranaRingtone(20000); else startFoodSirenRingtone(18000); }
        tryBringAppToFront();
        void notifyNative(
          isGroc ? "🛒 NEW KIRANA ORDER!" : "🚨 URGENT HOT FOOD ORDER!",
          `Earn ₹${Number(ff.delivery_fee || 0) + Number(ff.pickup_fee || 0)} • ${ff.pickup_address}`,
          "crwo_ride_ring",
          { type: "incoming_ride", ride_id: String(ff.id), service_type: isGroc ? "grocery" : "food" }
        );
      }
    }
    const p = state.profile;
    const cLat = state.gps ? state.gps.lat : p.current_lat;
    const cLng = state.gps ? state.gps.lng : p.current_lng;
    if (
      p.is_online &&
      p.mode_parcel !== false &&
      !state.activeRide &&
      !riderParcelState.active &&
      !riderFoodState.active &&
      !riderFoodState.outgoingTransfer &&
      cLat != null &&
      cLng != null
    ) {
      const pWave = riderParcelState.incoming.filter((pc) => {
        if (riderParcelState.rejectedIds.includes(pc.id)) return false;
        return haversineKm(cLat, cLng, Number(pc.pickup_lat), Number(pc.pickup_lng)) <= maxParcelWaveKm(pc.created_at);
      });
      const curOvId = getActiveParcelOverlayId();
      const curOvSrc = document.getElementById("crwo-parcel-overlay")?.getAttribute("data-parcel-source");
      if (curOvId && curOvSrc === "parcel_orders" && !pWave.some((pc) => String(pc.id) === curOvId)) {
        dismissParcelOverlay();
      }
      dismissParcelOverlay();
      const newP = pWave.filter((pc) => !riderParcelState.rungIds.has(pc.id));
      if (newP.length > 0) {
        const fp = newP[0];
        newP.forEach((pc) => riderParcelState.rungIds.add(pc.id));
        state.tab = "home";
        if (state.soundEnabled) startParcelRingtone(20000);
        tryBringAppToFront();
        void notifyNative(
          "📦 New CRWO Parcel Request!",
          `Fare: ₹${fp.fare_amount} • ${fp.goods_description} (${fp.weight_kg} kg) • ${fp.pickup_address}`,
          "crwo_ride_ring",
          { type: "incoming_parcel", ride_id: String(fp.id) }
        );
      }
    } else if (
      document.getElementById("crwo-parcel-overlay")?.getAttribute("data-parcel-source") === "parcel_orders"
    ) {
      dismissParcelOverlay();
    }
  }
  if (!state.profile?.vehicle_type || !state.profile?.is_online || state.activeRide || riderParcelState.active || riderFoodState.active || riderFoodState.outgoingTransfer) {
    state.incomingRides = [];
    return;
  }
  const p = state.profile;
  // Phase 1 Security: use safe RPC so pre-accept searching rides never expose
  // customer phone, OTP, or exact street address to all riders.
  let rows: any[] | null = null;
  const rpcRes = await sb.rpc("get_searching_rides_safe", {
    p_vehicle_type: p.vehicle_type,
  });
  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    rows = rpcRes.data;
  } else {
    const res = await sb
      .from("rides")
      .select("id, vehicle_type, service_type, distance_km, fare_amount, pickup_lat, pickup_lng, pickup_address, drop_address, status, created_at")
      .eq("status", "searching")
      .eq("vehicle_type", p.vehicle_type)
      .order("created_at", { ascending: false })
      .limit(15);
    if (res.data) rows = res.data;
  }
  if (rows) {
    const allowed = rows.filter((r) => {
      if (state.rejectedIds.includes(r.id)) return false;
      const st = String(r.service_type || "ride").toLowerCase();
      if (st === "parcel" && p.mode_parcel === false) return false;
      if (st === "food" && p.mode_food === false) return false;
      if (st === "grocery" && p.mode_grocery === false) return false;
      if ((st === "ride" || !r.service_type) && p.mode_ride === false) return false;
      return true;
    });
    const waveVis = allowed.filter((r) => {
      if (!state.gps || !r.pickup_lat || !r.pickup_lng) return false;
      const s = (Date.now() - new Date(r.created_at).getTime()) / 1000;
      const maxK = !Number.isFinite(s) || s < 15 ? 1.5 : s < 30 ? 3.0 : 5.0;
      return haversineKm(state.gps.lat, state.gps.lng, Number(r.pickup_lat), Number(r.pickup_lng)) <= maxK;
    });
    state.incomingRides = waveVis;
    const rideParcels = waveVis.filter((x) => String(x.service_type || "").toLowerCase() === "parcel");
    const curOvIdR = getActiveParcelOverlayId();
    const curOvSrcR = document.getElementById("crwo-parcel-overlay")?.getAttribute("data-parcel-source");
    if (curOvIdR && curOvSrcR === "rides" && !rideParcels.some((x) => String(x.id) === curOvIdR)) {
      dismissParcelOverlay();
    }
    dismissParcelOverlay();
    void rideParcels;
    const newUnrung = waveVis.filter((x) => !state.rungIds.has(x.id));
    if (newUnrung.length > 0 && !state.activeRide) {
      newUnrung.forEach((x) => state.rungIds.add(x.id));
      const first = newUnrung[0];
      const isParcelRide = String(first.service_type || "").toLowerCase() === "parcel";
      if (state.soundEnabled) {
        if (isParcelRide) startParcelRingtone(20000);
        else startIncomingBellRingtone(15000);
      }
      if (isParcelRide) {
        state.tab = "home";
        tryBringAppToFront();
      }
      void notifyNative(
        isParcelRide ? "📦 New CRWO Parcel Request!" : "New CRWO Ride Request!",
        `Fare: ₹${first.fare_amount} • ${first.pickup_address}`,
        "crwo_ride_ring",
        { type: isParcelRide ? "incoming_parcel" : "incoming_ride", ride_id: String(first.id) }
      );
    }
  }
}

async function loadHistory() {
  if (!state.profile) return;
  const [r, pr, fr] = await Promise.all([
    sb
      .from("rides")
      .select("*")
      .eq("rider_id", state.profile.id)
      .in("status", ["completed", "cancelled"])
      .order("created_at", { ascending: false })
      .limit(100),
    sb
      .from("parcel_orders")
      .select("*")
      .eq("rider_id", state.profile.id)
      .in("status", ["delivered", "cancelled"])
      .order("created_at", { ascending: false })
      .limit(100),
    sb
      .from("commerce_orders")
      .select("*")
      .in("order_type", ["food", "grocery"])
      .eq("rider_id", state.profile.id)
      .in("status", ["delivered", "completed", "cancelled"])
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  const rHist = (r.data || []).map((x: any) => ({
    ...x,
    history_cat: String(x.service_type || "").toLowerCase() === "parcel" ? "parcel" : "bike",
  }));
  const pHist = (pr.data || []).map((x: any) => ({
    ...x,
    vehicle_type: "PARCEL",
    history_cat: "parcel",
    status: x.status === "delivered" ? "completed" : x.status,
  }));
  const fHist = (fr.data || []).map((x: any) => {
    const isG = x.order_type === "grocery";
    return {
      ...x,
      vehicle_type: isG ? "KIRANA" : "FOOD",
      history_cat: isG ? "kirana" : "food",
      fare_amount: Number(x.delivery_fee || 0) + Number(x.pickup_fee || 0),
      status: x.status === "delivered" || x.status === "completed" ? "completed" : x.status,
    };
  });
  state.history = [...rHist, ...pHist, ...fHist].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  const compIds = state.history.filter((x) => x.status === "completed").map((x) => x.id);
  let avg = 0;
  let cnt = 0;
  if (compIds.length > 0) {
    const rm = await sb
      .from("ride_messages")
      .select("message")
      .in("ride_id", compIds.slice(0, 100))
      .neq("sender_id", state.profile.id)
      .like("message", "__CRWO_RATING__:%");
    const vals = (rm.data || [])
      .map((x: any) => Number(String(x.message).split(":")[1]))
      .filter((n: number) => n >= 1 && n <= 5);
    cnt = vals.length;
    avg = cnt > 0 ? vals.reduce((a: number, b: number) => a + b, 0) / cnt : 0;
  }
  state.riderStats = { avg, count: cnt, completed: compIds.length };
}

function openBillingLimitPopup(gate: ReturnType<typeof getBillingGate>) {
  const m = document.getElementById("modal");
  if (!m) return;
  m.classList.remove("hidden");
  m.innerHTML = `
    <div class="surface-card w-full max-w-sm rounded-3xl border border-red-500/45 bg-slate-900 p-5 text-center space-y-3">
      <p class="text-2xl">⚠️</p>
      <h3 class="text-base font-black text-white">Account Temporarily Offline</h3>
      <p class="text-xs text-slate-300 leading-relaxed">${
        gate.blockedDue
          ? `Your Maintenance Wallet has exceeded the ₹99 limit (₹${gate.due.toFixed(2)}). Clear at least ₹${Math.max(1, Math.ceil(gate.due - 98))} to go online.`
          : "Your ₹99 Monthly Subscription is inactive. Please pay in the Support tab to go online."
      }</p>
      <div class="flex gap-2 pt-1">
        <button id="bl-later" type="button" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-300">Later</button>
        <button id="bl-pay" type="button" class="flex-1 rounded-xl bg-amber-400 py-2.5 text-xs font-black text-slate-950">Pay &amp; Go Online</button>
      </div>
    </div>
  `;
  document.getElementById("bl-later")?.addEventListener("click", () => m.classList.add("hidden"));
  document.getElementById("bl-pay")?.addEventListener("click", () => {
    m.classList.add("hidden");
    state.tab = "support";
    render();
  });
}

function openRateCustomerModal(rideId: string) {
  const m = document.getElementById("modal");
  if (!m || !state.profile) return;
  m.classList.remove("hidden");
  m.innerHTML = `
    <div class="surface-card w-full max-w-sm rounded-3xl border border-amber-500/35 bg-slate-900 p-5 text-center space-y-4">
      <h3 class="text-base font-black text-white">Rate Customer</h3>
      <p class="text-xs text-slate-400">How was your experience with the passenger?</p>
      <div class="flex justify-center gap-2">
        ${[1, 2, 3, 4, 5]
          .map(
            (n) =>
              `<button type="button" data-rate-cust="${n}" class="h-11 w-11 rounded-2xl border border-amber-400/40 bg-amber-500/10 text-xl font-black text-amber-300">★</button>`
          )
          .join("")}
      </div>
      <button id="rc-skip" type="button" class="text-xs font-semibold text-slate-400">Skip</button>
    </div>
  `;
  document.getElementById("rc-skip")?.addEventListener("click", () => m.classList.add("hidden"));
  m.querySelectorAll<HTMLElement>("[data-rate-cust]").forEach((btn) => {
    btn.onclick = async () => {
      const stars = Number(btn.dataset.rateCust || 5);
      await sb.from("ride_messages").insert({
        ride_id: rideId,
        sender_id: state.profile.id,
        message: `__CRWO_RATING__:${stars}`,
      });
      m.classList.add("hidden");
      toast(`Customer rated ${stars}★!`);
    };
  });
}

function appendCaptainChatBubble(msg: any) {
  if (!msg || String(msg.message || "").startsWith("__CRWO_RATING__:")) return;
  const box = document.getElementById("chat-box");
  if (!box) return;
  if (box.querySelector("p.text-slate-500")) box.innerHTML = "";
  const me = msg.sender_id === state.profile?.id;
  const div = document.createElement("div");
  div.className = me ? "text-right" : "text-left";
  div.innerHTML = `<span class="inline-block max-w-[85%] break-words rounded-xl px-3 py-1.5 text-left ${
    me ? "bg-emerald-500 text-slate-950 font-semibold" : "bg-slate-800 text-slate-100"
  }">${renderChatMessageHtml(msg.message)}</span>`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function subscribeChat(rideId: string) {
  if (state.chatCh) sb.removeChannel(state.chatCh);
  state.chatCh = sb
    .channel(`cap-chat-${rideId}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "ride_messages", filter: `ride_id=eq.${rideId}` },
      (payload) => {
        const msg = payload.new as any;
        if (!msg?.id || state.messages.some((m) => m.id === msg.id)) return;
        const dupIdx = state.messages.findIndex(
          (m) => String(m.id).startsWith("tmp-") && m.sender_id === msg.sender_id && m.message === msg.message
        );
        if (dupIdx >= 0) {
          state.messages[dupIdx] = msg;
          return;
        }
        state.messages.push(msg);
        if (msg.sender_id !== state.profile?.id) {
          void notifyNative("Customer Message", msg.message);
        }
        appendCaptainChatBubble(msg);
      }
    )
    .subscribe();
}

async function syncActiveRide(ride: any) {
  state.activeRide = ride;
  if (!ride) {
    state.customerProfile = null;
    state.messages = [];
    state.showCollectQr = false;
    state.qrDataUrl = null;
    if (state.chatCh) {
      sb.removeChannel(state.chatCh);
      state.chatCh = null;
    }
    return;
  }
  if (ride.customer_id && (!state.customerProfile || state.customerProfile.id !== ride.customer_id)) {
    const c = await sb.from("profiles").select("id, full_name, phone").eq("id", ride.customer_id).maybeSingle();
    state.customerProfile = c.data;
  }
  if (ride.payment_proof_path) {
    ensureCaptainProofSignedUrl(sb, ride.payment_proof_path, render);
  }
  const m = await sb.from("ride_messages").select("*").eq("ride_id", ride.id).order("created_at", { ascending: true });
  state.messages = m.data || [];
  subscribeChat(ride.id);
}

async function handleCaptainActiveRideUpdate(latest: any) {
  if (!latest || !state.activeRide || latest.id !== state.activeRide.id) return;
  if (latest.status === "cancelled") {
    await syncActiveRide(null);
    await loadHistory();
    void notifyNative("Ride Cancelled", "Customer cancelled the ride.");
    toast("Customer cancelled the ride.");
    render();
    return;
  }
  if (latest.status === "completed") {
    await syncActiveRide(null);
    await loadHistory();
    render();
    return;
  }
  const prevRow = state.activeRide;
  const proofArrived = Boolean(latest.payment_proof_path && latest.payment_proof_path !== prevRow?.payment_proof_path);
  const changed =
    latest.status !== prevRow?.status ||
    latest.payment_mode !== prevRow?.payment_mode ||
    latest.payment_utr !== prevRow?.payment_utr ||
    latest.payment_proof_path !== prevRow?.payment_proof_path ||
    Boolean(latest.payment_verified_by_rider) !== Boolean(prevRow?.payment_verified_by_rider);
  if (changed) {
    state.activeRide = latest;
    if (latest.payment_proof_path) {
      ensureCaptainProofSignedUrl(sb, latest.payment_proof_path, render);
    }
    if (proofArrived) {
      toast("Customer uploaded online payment screenshot!");
    }
    render();
  }
}

function syncRidesRealtime() {
  if (state.ridesCh) {
    sb.removeChannel(state.ridesCh);
    state.ridesCh = null;
  }
  const p = state.profile;
  if (!p?.vehicle_type || (!p.is_online && !state.activeRide)) return;
  const vt = p.vehicle_type;
  state.ridesCh = sb
    .channel(`cap-rides-rt-${vt}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "rides",
        filter: `vehicle_type=eq.${vt}`,
      },
      async (payload) => {
        const row = (payload.new || payload.old) as any;
        if (state.activeRide && row && row.id === state.activeRide.id) {
          await handleCaptainActiveRideUpdate(payload.new as any);
          return;
        }
        if (!state.profile?.is_online || state.activeRide) return;
        await loadIncomingRides();
        render();
      }
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "parcel_orders",
      },
      async () => {
        if (!state.profile?.is_online && !riderParcelState.active) return;
        await loadIncomingRides();
        render();
      }
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "commerce_orders",
      },
      async () => {
        if (!state.profile?.is_online && !riderFoodState.active && !riderFoodState.outgoingTransfer) return;
        await loadIncomingRides();
        render();
      }
    )
    .subscribe();
}

async function onLoggedIn() {
  if (!state.user) return;
  const [p, k] = await Promise.all([
    sb.from("profiles").select("*").eq("id", state.user.id).maybeSingle(),
    sb.from("rider_kyc").select("*").eq("rider_id", state.user.id).maybeSingle(),
  ]);
  state.profile = p.data;
  state.kyc = k.data;

  if (state.profile) {
    // Render dashboard immediately after profile/kyc without waiting for active ride & chat fetches
    render();
    void cleanupOldIdCardPdfs(state.profile.id);
    void registerFcmPush(sb, state.profile.id, (_rideId, _serviceType) => {
      state.tab = "home";
      void loadIncomingRides().then(render);
    });
    const act = await sb
      .from("rides")
      .select("*")
      .eq("rider_id", state.profile.id)
      .in("status", ["accepted", "arrived", "started"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (act.data) {
      state.activeRide = act.data;
      render();
      void syncActiveRide(act.data).then(render);
    }
    // Run heavy fetches in background so login opens in <1 second
    void loadHistory().then(render);
    void pushGpsToProfile(true).then(() => {
      if (state.profile?.is_online) void loadIncomingRides().then(render);
    });
    if (state.profile.is_online) void loadIncomingRides().then(render);
  }

  syncRidesRealtime();

  if (state.user) {
    startBillingRealtimeSync(
      sb,
      state.user.id,
      async () => {
        if (!state.user) return;
        const p2 = await sb.from("profiles").select("*").eq("id", state.user.id).maybeSingle();
        if (p2.data) state.profile = p2.data;
        await loadCaptainPaymentHistory(sb, state.user.id);
      },
      render
    );
    if (state.profile) {
      syncFloatingCashRealtime(sb, state.profile, toast, render);
    }
  }

  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = window.setInterval(async () => {
    if (state.activeRide) {
      const rr = await sb.from("rides").select("*").eq("id", state.activeRide.id).maybeSingle();
      if (rr.data) await handleCaptainActiveRideUpdate(rr.data);
      else {
        await syncActiveRide(null);
        await loadHistory();
        render();
      }
      return;
    }
    if (state.profile?.is_online || riderParcelState.active) {
      const prevTab = state.tab;
      await loadIncomingRides();
      if (state.tab !== "profile" || prevTab !== state.tab) render();
    }
  }, 25000);

  if (state.gpsTimer) clearInterval(state.gpsTimer);
  state.gpsTimer = window.setInterval(() => {
    if (state.profile?.is_online || state.activeRide) void pushGpsToProfile();
  }, 15000);
}

function bindEvents() {
  document.getElementById("btn-theme")?.addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    localStorage.setItem("crwo_theme", state.theme);
    render();
  });

  document.getElementById("btn-sound")?.addEventListener("click", () => {
    state.soundEnabled = !state.soundEnabled;
    unlockRingtoneAudio();
    if (state.soundEnabled) playOnlineTapTone();
    else stopIncomingBellRingtone();
    render();
  });

  document.getElementById("sel-lang")?.addEventListener("change", (e) => {
    state.lang = (e.target as HTMLSelectElement).value as any;
    setCrwoLanguage(state.lang);
    render();
  });

  document.getElementById("btn-logout")?.addEventListener("click", async () => {
    stopIncomingBellRingtone();
    stopFloatingCashRealtime(sb);
    await clearFcmToken(sb, state.profile?.id);
    await sb.auth.signOut();
    state.user = null;
    state.profile = null;
    state.activeRide = null;
    render();
  });

  document.querySelectorAll<HTMLElement>("[data-tab]").forEach((el) => {
    el.onclick = () => {
      state.tab = (el.dataset.tab as TabId) || "home";
      render();
      if (state.tab === "wallet" && state.profile) {
        void refreshRiderFood(sb, state.profile).then(render);
      }
      if (state.tab === "history" && state.profile) {
        void loadHistory().then(render);
      }
      if ((state.tab === "support" || state.tab === "payments") && state.profile) {
        void Promise.all([
          loadCaptainPaymentHistory(sb, state.profile.id),
          loadHistory(),
        ]).then(render);
      }
    };
  });

  document.getElementById("btn-apk-id-print")?.addEventListener("click", () => {
    void openIdCardPdfModal();
  });

  document.getElementById("inp-avatar-file")?.addEventListener("change", async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !state.profile || state.avatarUploading) return;
    if (state.profile.avatar_url) {
      toast("Profile photo is locked (one-time upload). Contact CRWO Support to update.");
      input.value = "";
      return;
    }
    state.avatarUploading = true;
    render();
    try {
      const compressed = await compressImage(file, 400, 0.62);
      const path = `${state.profile.id}/avatar.jpg`;
      const upFile = await sb.storage.from("avatars").upload(path, compressed, {
        contentType: "image/jpeg",
        upsert: false,
      });
      if (upFile.error) throw upFile.error;
      const pub = sb.storage.from("avatars").getPublicUrl(path);
      const avatarUrl = `${pub.data.publicUrl}?t=${Date.now()}`;
      const upProf = await sb
        .from("profiles")
        .update({ avatar_url: avatarUrl })
        .eq("id", state.profile.id)
        .is("avatar_url", null)
        .select("*")
        .maybeSingle();
      if (upProf.error) throw upProf.error;
      if (!upProf.data) {
        toast("Profile photo is already locked.");
        return;
      }
      state.profile = upProf.data;
      toast("Profile photo locked! Visible to customers & on your ID Card.");
    } catch (err: any) {
      toast(err?.message || "Profile photo upload failed");
    } finally {
      state.avatarUploading = false;
      render();
    }
  });

  document.getElementById("idcard-addr-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.profile) return;
    const fd = new FormData(e.target as HTMLFormElement);
    const pin = String(fd.get("pincode") || "").replace(/\D/g, "").slice(0, 6);
    if (pin.length !== 6) {
      toast("Enter valid 6-digit PIN code.");
      return;
    }
    const up = await sb
      .from("profiles")
      .update({
        address: String(fd.get("address") || "").trim(),
        city: String(fd.get("city") || "").trim(),
        state: String(fd.get("state") || "").trim(),
        pincode: pin,
      })
      .eq("id", state.profile.id)
      .select("*")
      .single();
    if (up.error) {
      toast(up.error.message);
      return;
    }
    if (up.data) {
      state.profile = up.data;
      toast("CRWO ID Card updated!");
      render();
    }
  });

  document.getElementById("btn-apk-go-sup")?.addEventListener("click", () => {
    state.tab = "support";
    render();
  });

  if (state.profile && state.tab === "home") {
    bindRiderParcelEvents(sb, state.profile, toast, render, stopIncomingBellRingtone);
    if (state.activeRide) {
      bindCaptainProofViewerEvents(
        sb,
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
  if (state.profile && (state.tab === "home" || state.tab === "wallet")) {
    bindRiderFoodEvents(sb, state.profile, state.gps, toast, render, stopIncomingBellRingtone);
  }
  if (state.profile && (state.tab === "support" || state.tab === "payments")) {
    bindBillingTabEvents(
      sb,
      state.profile,
      async () => {
        const pr = await sb.from("profiles").select("*").eq("id", state.profile.id).maybeSingle();
        if (pr.data) state.profile = pr.data;
        await loadCaptainPaymentHistory(sb, state.profile.id);
      },
      toast,
      render
    );
  }

  document.querySelectorAll<HTMLElement>("[data-amode]").forEach((el) => {
    el.onclick = () => {
      state.authMode = (el.dataset.amode as "signin" | "signup") || "signin";
      render();
    };
  });

  document.getElementById("auth-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    unlockRingtoneAudio();
    const fd = new FormData(e.target as HTMLFormElement);
    const email = String(fd.get("email") || "").trim();
    const password = String(fd.get("password") || "");
    state.authBusy = true;
    render();
    try {
      if (state.authMode === "signin") {
        const res = await sb.auth.signInWithPassword({ email, password });
        if (res.error) throw res.error;
        state.user = res.data.user;
      } else {
        const pin = String(fd.get("pincode") || "").replace(/\D/g, "").slice(0, 6);
        if (pin.length !== 6) throw new Error("Please enter a valid 6-digit PIN code.");
        const res = await sb.auth.signUp({ email, password });
        if (res.error) throw res.error;
        if (!res.data.user) throw new Error("Sign up failed");
        state.user = res.data.user;
        await sb.from("profiles").upsert({
          id: res.data.user.id,
          role: "rider",
          full_name: String(fd.get("full_name") || "").trim(),
          phone: String(fd.get("phone") || "").trim(),
          vehicle_type: String(fd.get("vehicle_type") || "bike") as VehicleType,
          vehicle_number: String(fd.get("vehicle_number") || "").trim().toUpperCase(),
          upi_id: String(fd.get("upi_id") || "").trim(),
          address: String(fd.get("address") || "").trim(),
          city: String(fd.get("city") || "").trim(),
          state: String(fd.get("state") || "").trim(),
          pincode: pin,
          is_verified: false,
          is_online: false,
        });
      }
      await onLoggedIn();
    } catch (err: any) {
      const errEl = document.getElementById("auth-err");
      if (errEl) {
        errEl.textContent = err?.message || "Authentication failed";
        errEl.classList.remove("hidden");
      }
    } finally {
      state.authBusy = false;
      render();
    }
  });

  document.getElementById("kyc-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user) return;
    state.kycSubmitting = true;
    state.kycError = null;
    render();
    try {
      const form = e.target as HTMLFormElement;
      const fd = new FormData(form);
      const getFile = (n: string) => (form.elements.namedItem(n) as HTMLInputElement | null)?.files?.[0] || null;
      const af = getFile("aadhaar_front");
      const ab = getFile("aadhaar_back");
      const pf = getFile("pan_front");
      const pb = getFile("pan_back");
      const rf = getFile("rc_front");
      const rb = getFile("rc_back");
      if (!af || !ab || !pf || !pb || !rf || !rb) throw new Error("Please upload all compulsory Front & Back photos.");

      const id = state.user.id;
      const [aadhaarPath, panPath, rcPath] = await Promise.all([
        uploadKycFile(id, "aadhaar_front", af),
        uploadKycFile(id, "pan_front", pf),
        uploadKycFile(id, "rc_front", rf),
      ]);
      await Promise.all([
        uploadKycFile(id, "aadhaar_back", ab),
        uploadKycFile(id, "pan_back", pb),
        uploadKycFile(id, "rc_back", rb),
      ]);
      const dlFile = getFile("dl_photo");
      const dlPath = dlFile ? await uploadKycFile(id, "dl_photo", dlFile) : null;

      const up = await sb
        .from("rider_kyc")
        .upsert({
          rider_id: id,
          full_name: String(fd.get("full_name") || ""),
          father_name: String(fd.get("father_name") || ""),
          dob: String(fd.get("dob") || ""),
          aadhaar_number: String(fd.get("aadhaar_number") || ""),
          aadhaar_doc_path: aadhaarPath,
          pan_number: String(fd.get("pan_number") || "").toUpperCase(),
          pan_doc_path: panPath,
          rc_number: state.profile?.vehicle_number || "RC-UPLOADED",
          rc_doc_path: rcPath,
          dl_number: String(fd.get("dl_number") || "") || null,
          dl_doc_path: dlPath,
          kyc_status: "pending",
          submitted_at: new Date().toISOString(),
        })
        .select("*")
        .single();
      if (up.error) throw up.error;
      state.kyc = up.data;
      toast("KYC submitted for approval!");
    } catch (err: any) {
      state.kycError = err?.message || "KYC upload failed";
    } finally {
      state.kycSubmitting = false;
      render();
    }
  });

  document.getElementById("btn-refresh-kyc")?.addEventListener("click", async () => {
    await onLoggedIn();
    render();
  });

  document.getElementById("btn-online")?.addEventListener("click", async () => {
    if (!state.profile || state.togglingOnline) return;
    unlockRingtoneAudio();
    const next = !state.profile.is_online;
    if (!next && (state.activeRide || riderParcelState.active)) {
      toast("Complete or cancel your active Ride/Parcel before going offline.");
      return;
    }
    const gate = getBillingGate(state.profile);
    if (next && gate.blocked) {
      toast(
        gate.blockedDue
          ? `Maintenance Wallet is above ₹99 (₹${gate.due.toFixed(2)}). Please clear it in the Support tab.`
          : "Please activate the ₹99 Monthly Subscription or select the 2% plan."
      );
      openBillingLimitPopup(gate);
      return;
    }
    state.togglingOnline = true;
    // Instant toggle using cached GPS (if available), then silently refresh GPS in background
    const cachedPos = next ? state.gps : null;
    const up = await sb
      .from("profiles")
      .update({
        is_online: next,
        ...(cachedPos
          ? { current_lat: cachedPos.lat, current_lng: cachedPos.lng, last_location_at: new Date().toISOString() }
          : {}),
      })
      .eq("id", state.profile.id)
      .select("*")
      .single();
    if (up.data) state.profile = up.data;
    state.togglingOnline = false;
    if (next) {
      if (state.soundEnabled) playOnlineTapTone();
      syncRidesRealtime();
      render();
      void pushGpsToProfile(true).then(() => loadIncomingRides().then(render));
    } else {
      stopIncomingBellRingtone();
      state.incomingRides = [];
      syncRidesRealtime();
      render();
    }
  });

  document.getElementById("btn-ref-rides")?.addEventListener("click", async () => {
    await loadIncomingRides();
    render();
  });

  document.querySelectorAll<HTMLElement>("[data-rej]").forEach((el) => {
    el.onclick = () => {
      stopIncomingBellRingtone();
      const id = el.dataset.rej;
      if (id && !state.rejectedIds.includes(id)) {
        state.rejectedIds.push(id);
        if (state.rejectedIds.length > 200) state.rejectedIds = state.rejectedIds.slice(-200);
        try {
          localStorage.setItem("crwo_rejected_ids", JSON.stringify(state.rejectedIds));
        } catch {}
      }
      state.incomingRides = state.incomingRides.filter((r) => r.id !== id);
      render();
    };
  });

  document.querySelectorAll<HTMLElement>("[data-acc]").forEach((el) => {
    el.onclick = async () => {
      const btn = el as HTMLButtonElement;
      if (!state.profile || !el.dataset.acc || btn.disabled) return;
      btn.disabled = true;
      const prevTxt = btn.textContent || "Accept";
      btn.textContent = "Accepting...";
      stopIncomingBellRingtone();
      try {
        // Check version RPC at most once every 5 minutes so Accept is instant
        if (Date.now() - lastRiderVerOkAt > 5 * 60 * 1000) {
          try {
            let realNativeVer = APP_VERSION;
            if (isNative) {
              try {
                const info = await CapApp.getInfo();
                if (info?.version) realNativeVer = info.version;
              } catch {}
            }
            const effVer = getEffectiveVersion("rider", realNativeVer);
            const vchk = await sb.rpc("is_app_version_allowed", { p_app_key: "rider", p_version: effVer });
            if (vchk.data === false) {
              await checkAppUpdate();
              return;
            }
            lastRiderVerOkAt = Date.now();
          } catch {}
        }
        const res = await sb
          .from("rides")
          .update({
            rider_id: state.profile.id,
            status: "accepted",
            accepted_at: new Date().toISOString(),
          })
          .eq("id", el.dataset.acc)
          .eq("status", "searching")
          .select("*")
          .maybeSingle();
        if (res.error || !res.data) {
          toast("Ride already taken or unavailable.");
          await loadIncomingRides();
          render();
          return;
        }
        // Transition to active ride screen immediately; load customer profile + chat in background
        state.activeRide = res.data;
        state.incomingRides = [];
        render();
        void syncActiveRide(res.data).then(render);
      } finally {
        btn.disabled = false;
        btn.textContent = prevTxt;
      }
    };
  });

  document.getElementById("btn-arrived")?.addEventListener("click", async () => {
    if (!state.activeRide) return;
    const res = await sb
      .from("rides")
      .update({ status: "arrived" })
      .eq("id", state.activeRide.id)
      .select("*")
      .single();
    if (res.data) state.activeRide = res.data;
    render();
  });

  document.getElementById("btn-cap-cancel-ride")?.addEventListener("click", () => {
    if (!state.activeRide || state.cancelling) return;
    const targetId = state.activeRide.id;
    const modal = document.getElementById("modal");
    const presets = [
      "Customer not reachable",
      "Vehicle / Tyre issue",
      "Pickup too far",
      "Wrong pickup pin",
      "Personal emergency",
    ];
    const runCancel = async (reason: string) => {
      if (state.cancelling) return;
      state.cancelling = true;
      try {
        let res = await sb
          .from("rides")
          .update({ status: "cancelled", cancel_reason: reason, cancelled_by: "rider" })
          .eq("id", targetId)
          .in("status", ["accepted", "arrived"])
          .select("*")
          .maybeSingle();
        if (res.error) {
          const em = String(res.error.message || "");
          if (em.includes("cancel_reason") || em.includes("cancelled_by") || res.error.code === "42703") {
            res = await sb
              .from("rides")
              .update({ status: "cancelled" })
              .eq("id", targetId)
              .in("status", ["accepted", "arrived"])
              .select("*")
              .maybeSingle();
          }
        }
        if (res.error) {
          toast(res.error.message);
          return;
        }
        await syncActiveRide(null);
        await loadHistory();
        toast("Ride cancelled: " + reason);
        render();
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
              <input type="radio" name="crwo_cap_rs" value="${esc(rs)}" ${i === 0 ? "checked" : ""} class="accent-red-500" />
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
      const sel = modal.querySelector<HTMLInputElement>('input[name="crwo_cap_rs"]:checked');
      const oth = ((document.getElementById("cm-other") as HTMLInputElement | null)?.value || "").trim();
      const reason = oth || sel?.value || "Cancelled by rider";
      closeModal();
      void runCancel(reason);
    });
  });

  document.getElementById("inp-otp")?.addEventListener("input", (e) => {
    state.otpInput = (e.target as HTMLInputElement).value;
  });

  document.getElementById("btn-start-ride")?.addEventListener("click", async () => {
    if (!state.activeRide) return;
    if (state.otpInput.trim() !== String(state.activeRide.otp_code)) {
      toast("Invalid 4-digit OTP!");
      return;
    }
    const res = await sb
      .from("rides")
      .update({ status: "started", started_at: new Date().toISOString() })
      .eq("id", state.activeRide.id)
      .select("*")
      .single();
    if (res.data) {
      state.activeRide = res.data;
      state.otpInput = "";
    }
    render();
  });

  document.getElementById("btn-show-qr")?.addEventListener("click", async () => {
    if (!state.activeRide) return;
    (state as any).useEarlyQr = false;
    state.showCollectQr = true;
    await fetchQrForRide(state.activeRide, Number(state.activeRide.fare_amount || 0));
    render();
    // Refresh GPS in background without delaying QR load
    void getFastGps().then((fresh) => {
      if (fresh) {
        state.gps = fresh;
        render();
      }
    });
  });

  document.getElementById("btn-toggle-early-qr")?.addEventListener("click", async () => {
    if (!state.activeRide) return;
    const live = computeLiveFare(
      state.activeRide,
      state.gps?.lat ?? state.profile?.current_lat,
      state.gps?.lng ?? state.profile?.current_lng
    );
    const next = !(state as any).useEarlyQr && live.isEarly;
    (state as any).useEarlyQr = next;
    await fetchQrForRide(state.activeRide, next ? live.fare : live.origFare);
    render();
  });

  document.getElementById("btn-complete-ride")?.addEventListener("click", async () => {
    if (!state.activeRide || state.completing) return;
    state.completing = true;
    try {
      const r = state.activeRide;
      const bookedKm = Number(r.distance_km || 0);
      const origFare = Number(r.fare_amount || 0);
      let finalFare = origFare;
      let actualKm = bookedKm;
      const lat1 = Number(r.pickup_lat || 0), lng1 = Number(r.pickup_lng || 0);
      const lat2 = Number(state.gps?.lat ?? state.profile?.current_lat ?? 0);
      const lng2 = Number(state.gps?.lng ?? state.profile?.current_lng ?? 0);
      const startedMs = r.started_at ? Date.parse(r.started_at) : NaN;
      const elapsedSec = Number.isFinite(startedMs) ? Math.max(0, Math.floor((Date.now() - startedMs) / 1000)) : 0;
      const totalTimeStr =
        elapsedSec >= 3600
          ? `${Math.floor(elapsedSec / 3600)}h ${Math.floor((elapsedSec % 3600) / 60)}m`
          : `${Math.floor(elapsedSec / 60)}m ${elapsedSec % 60}s`;

      const showDecisionModal = (html: string): Promise<string> =>
        new Promise((resolve) => {
          const m = document.getElementById("modal");
          if (!m) return resolve("cancel_modal");
          m.classList.remove("hidden");
          m.innerHTML = html;
          const finish = (choice: string) => {
            m.classList.add("hidden");
            resolve(choice);
          };
          m.querySelectorAll<HTMLElement>("[data-rend]").forEach((btn) => {
            btn.onclick = () => finish(btn.dataset.rend || "cancel_modal");
          });
        });

      if (lat1 && lng1 && lat2 && lng2 && bookedKm > 0) {
        const R = 6371, dLat = (lat2 - lat1) * Math.PI / 180, dLng = (lng2 - lng1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
        const rawKm = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.25;
        const drvKm = Math.round(rawKm * 100) / 100;

        // Case 1: Rider moved less than 100 meters (0.1 km) -> ₹0 Free Cancel
        if (drvKm < 0.1) {
          const choice = await showDecisionModal(`
            <div class="w-full max-w-sm rounded-3xl border border-amber-400/50 bg-gradient-to-br from-slate-900 via-slate-950 to-red-950/60 p-5 shadow-2xl space-y-4">
              <div class="flex items-center justify-between">
                <span class="rounded-full bg-red-500/20 px-3 py-1 text-[10px] font-black uppercase text-red-300">No Movement (&lt;100m)</span>
                <span class="text-xs font-bold text-amber-300">⏱ ${esc(totalTimeStr)}</span>
              </div>
              <div class="text-center space-y-1">
                <p class="text-xs font-semibold text-slate-300">No movement detected (under 100 meters)</p>
                <p class="text-4xl font-black text-emerald-400">₹0</p>
                <p class="text-[11px] text-slate-400">Free Cancellation • Driven: ${Math.round(drvKm * 1000)}m / ${bookedKm} km</p>
              </div>
              <div class="grid grid-cols-2 gap-2 text-xs">
                <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5 text-center">
                  <p class="text-[10px] uppercase text-slate-400">Total Time</p>
                  <p class="mt-0.5 font-black text-sky-300">${esc(totalTimeStr)}</p>
                </div>
                <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5 text-center">
                  <p class="text-[10px] uppercase text-slate-400">Booked Fare</p>
                  <p class="mt-0.5 font-black text-slate-400 line-through">₹${origFare}</p>
                </div>
              </div>
              <div class="space-y-2">
                <button type="button" data-rend="cancel_zero" class="w-full rounded-xl bg-red-500 py-3 text-sm font-black text-white">Cancel Ride (₹0)</button>
                <button type="button" data-rend="abort" class="w-full rounded-xl border border-slate-700 bg-slate-900 py-2.5 text-xs font-bold text-slate-300">Keep Ride Active</button>
              </div>
            </div>
          `);
          if (choice === "cancel_zero") {
            const can = await sb
              .from("rides")
              .update({
                status: "cancelled",
                cancelled_by: "rider",
                cancel_reason: `No movement (${Math.round(drvKm * 1000)}m < 100m) — ₹0 free cancel`,
                actual_distance_km: drvKm,
                original_fare_amount: origFare,
                fare_amount: 0,
              })
              .eq("id", r.id)
              .select("*")
              .maybeSingle();
            if (can.data) {
              await syncActiveRide(null);
              await loadHistory();
              toast("Ride cancelled — ₹0 charged (under 100m).");
              render();
            }
          }
          return;
        }

        // Case 2: Early ride end (>= 100m and < 85% of booked distance)
        if (drvKm < bookedKm * 0.85) {
          const live = computeLiveFare(r, lat2, lng2);
          const calcFare = live.fare;
          const choice = await showDecisionModal(`
            <div class="w-full max-w-sm rounded-3xl border border-emerald-400/45 bg-gradient-to-br from-slate-900 via-slate-950 to-emerald-950/60 p-5 shadow-2xl space-y-4">
              <div class="flex items-center justify-between">
                <span class="rounded-full bg-amber-500/20 px-3 py-1 text-[10px] font-black uppercase text-amber-300">⚡ Early Ride End</span>
                <span class="text-xs font-bold text-sky-300">⏱ ${esc(totalTimeStr)}</span>
              </div>
              <div class="grid grid-cols-3 gap-2 text-xs text-center">
                <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
                  <p class="text-[10px] uppercase text-slate-400">Driven</p>
                  <p class="mt-0.5 font-black text-emerald-300">${drvKm.toFixed(2)} km</p>
                </div>
                <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
                  <p class="text-[10px] uppercase text-slate-400">Booked</p>
                  <p class="mt-0.5 font-black text-white">${bookedKm} km</p>
                </div>
                <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
                  <p class="text-[10px] uppercase text-slate-400">Total Time</p>
                  <p class="mt-0.5 font-black text-sky-300">${esc(totalTimeStr)}</p>
                </div>
              </div>
              <div class="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-center">
                <p class="text-[10px] font-bold uppercase text-emerald-200">Proportional Early Fare</p>
                <p class="text-3xl font-black text-emerald-400">₹${calcFare}</p>
                <p class="text-[11px] text-slate-400">Booked Fare: ₹${origFare}</p>
              </div>
              <div class="space-y-2">
                <button type="button" data-rend="early" class="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950">End Ride with ₹${calcFare}</button>
                <button type="button" data-rend="full" class="w-full rounded-xl border border-amber-400/40 bg-amber-500/15 py-2.5 text-xs font-bold text-amber-200">Keep Booked Fare ₹${origFare}</button>
              </div>
            </div>
          `);
          if (choice === "abort" || choice === "cancel_modal") return;
          if (choice === "early") {
            finalFare = calcFare;
            actualKm = drvKm;
          }
        }
      }
      const rideUpd: Record<string, any> = {
        status: "completed",
        completed_at: new Date().toISOString(),
        actual_distance_km: actualKm,
        original_fare_amount: origFare,
        fare_amount: finalFare,
      };
      if (r.payment_proof_path || r.payment_mode === "online_paid") {
        rideUpd.payment_verified_by_rider = true;
        rideUpd.payment_verified_at = new Date().toISOString();
      }
      const res = await sb
        .from("rides")
        .update(rideUpd)
        .eq("id", r.id)
        .select("*")
        .single();
      if (res.data) {
        const doneId = res.data.id;
        await syncActiveRide(null);
        await loadHistory();
        const pr = await sb.from("profiles").select("*").eq("id", state.profile.id).maybeSingle();
        if (pr.data) state.profile = pr.data;
        const gate = getBillingGate(state.profile);
        toast("Ride completed! 100% fare earned.");
        render();
        if (gate.blocked) {
          stopIncomingBellRingtone();
          state.incomingRides = [];
          void notifyNative(
            "⚠️ Account Temporarily Offline",
            gate.blockedDue
              ? `Maintenance wallet ₹${gate.due.toFixed(2)} exceeds ₹99 limit. Clear dues to go online.`
              : "Monthly subscription (₹99) expired. Renew to go online."
          );
          openBillingLimitPopup(gate);
        } else {
          openRateCustomerModal(doneId);
        }
        return;
      }
      render();
    } finally {
      state.completing = false;
    }
  });

  document.getElementById("btn-cap-share-loc")?.addEventListener("click", async () => {
    if (!state.activeRide || !state.profile) return;
    const lat = Number(state.gps?.lat ?? state.profile?.current_lat);
    const lng = Number(state.gps?.lng ?? state.profile?.current_lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001)) {
      toast("GPS location unavailable — please enable Location Services.");
      return;
    }
    const url = `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
    const text = `📍 Rider Live Location: ${url}`;
    const tmp = { id: `tmp-${Date.now()}`, ride_id: state.activeRide.id, sender_id: state.profile.id, message: text, created_at: new Date().toISOString() };
    state.messages.push(tmp);
    appendCaptainChatBubble(tmp);
    const ins = await sb.from("ride_messages").insert({
      ride_id: state.activeRide.id,
      sender_id: state.profile.id,
      message: text,
    }).select("*").single();
    if (ins.data) {
      state.messages = state.messages.map((m) => (m.id === tmp.id ? ins.data : m));
    }
    toast("Location link sent! 📍");
  });

  document.getElementById("chat-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = document.getElementById("chat-inp") as HTMLInputElement | null;
    const text = inp?.value.trim() || "";
    if (!text || !state.activeRide || !state.profile) return;
    if (inp) inp.value = "";
    const tmpId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const tmp = { id: tmpId, ride_id: state.activeRide.id, sender_id: state.profile.id, message: text, created_at: new Date().toISOString() };
    state.messages.push(tmp);
    appendCaptainChatBubble(tmp);
    const ins = await sb.from("ride_messages").insert({
      ride_id: state.activeRide.id,
      sender_id: state.profile.id,
      message: text,
    }).select("*").single();
    if (ins.data) {
      state.messages = state.messages.filter((m) => m.id !== ins.data.id || m.id === tmpId).map((m) => (m.id === tmpId ? ins.data : m));
    }
  });

  document.getElementById("btn-hist-ref")?.addEventListener("click", async () => {
    await loadHistory();
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-hfilt]").forEach((el) => {
    el.onclick = () => {
      const k = (el.dataset.hfilt || "all") as "all" | "bike" | "parcel" | "kirana" | "food";
      state.historyFilter = k === state.historyFilter && k !== "all" ? "all" : k;
      render();
    };
  });

  document.querySelectorAll<HTMLElement>("[data-qride]").forEach((el) => {
    el.onclick = () => openQueryModal(el.dataset.qride);
  });

  document.querySelectorAll<HTMLElement>("[data-wrange]").forEach((el) => {
    el.onclick = () => {
      state.walletRange = (el.dataset.wrange as "daily" | "weekly" | "monthly" | "yearly") || "daily";
      render();
    };
  });

  document.getElementById("pending-docs-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user || state.docsUploading) return;
    state.docsUploading = true;
    render();
    try {
      const form = e.target as HTMLFormElement;
      const fd = new FormData(form);
      const getFile = (n: string) => (form.elements.namedItem(n) as HTMLInputElement | null)?.files?.[0] || null;
      const updates: Record<string, any> = {
        dl_number: String(fd.get("dl_number") || "").trim().toUpperCase() || null,
        insurance_number: String(fd.get("insurance_number") || "").trim().toUpperCase() || null,
        puc_number: String(fd.get("puc_number") || "").trim().toUpperCase() || null,
        updated_at: new Date().toISOString(),
      };
      const dlF = getFile("dl_photo");
      const insF = getFile("insurance_photo");
      const pucF = getFile("puc_photo");
      if (dlF) updates.dl_doc_path = await uploadKycFile(state.user.id, "dl_photo", dlF);
      if (insF) updates.insurance_doc_path = await uploadKycFile(state.user.id, "insurance_photo", insF);
      if (pucF) updates.puc_doc_path = await uploadKycFile(state.user.id, "puc_photo", pucF);

      const res = await sb
        .from("rider_kyc")
        .update(updates)
        .eq("rider_id", state.user.id)
        .select("*")
        .maybeSingle();
      if (res.error) throw res.error;
      if (res.data) state.kyc = res.data;
      toast("Documents updated!");
    } catch (err: any) {
      toast(err?.message || "Document upload failed");
    } finally {
      state.docsUploading = false;
      render();
    }
  });

  document.getElementById("btn-prof-support")?.addEventListener("click", () => openQueryModal());

  document.getElementById("prof-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.profile) return;
    const fd = new FormData(e.target as HTMLFormElement);
    const up = await sb
      .from("profiles")
      .update({
        full_name: String(fd.get("full_name") || "").trim(),
        phone: String(fd.get("phone") || "").trim(),
        vehicle_type: String(fd.get("vehicle_type") || "bike") as VehicleType,
        vehicle_number: String(fd.get("vehicle_number") || "").trim().toUpperCase(),
        upi_id: String(fd.get("upi_id") || "").trim(),
      })
      .eq("id", state.profile.id)
      .select("*")
      .single();
    if (up.data) state.profile = up.data;
    toast("Profile saved!");
    render();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-wmode-btn]").forEach((btn) => {
    btn.onclick = async () => {
      if (!state.profile) return;
      const key = btn.getAttribute("data-wmode-btn") || "";
      if (!key) return;
      const val = btn.getAttribute("data-wmode-val") !== "1";
      const up = await sb
        .from("profiles")
        .update({ [key]: val })
        .eq("id", state.profile.id)
        .select("*")
        .single();
      if (up.error) {
        toast(up.error.message);
        chk.checked = !val;
        return;
      }
      if (up.data) state.profile = up.data;
      toast(`${key.replace("mode_", "").toUpperCase()} mode ${val ? "ON" : "OFF"}`);
    };
  });
}

let lastRiderVerOkAt = 0;
const APP_VERSION = (import.meta as any).env?.VITE_APP_VERSION || "1.0.50";
const VERSION_MANIFEST_URL =
  "https://undercoverking360-svg.github.io/CRWO-RIDE/version.json";

const UPDATER_OPTS = {
  sb,
  appKey: "rider" as const,
  appLabel: "CRWO Rider",
  nativeVersion: APP_VERSION,
  fallbackManifestUrl: VERSION_MANIFEST_URL,
  accentClass: "amber" as const,
};

async function checkAppUpdate() {
  await runUpdaterCheck(UPDATER_OPTS);
}

async function boot() {
  notifyUpdaterReady();
  applyTheme();
  startNetworkGuard({
    probeUrl: `${CONFIG.SUPABASE_URL}/auth/v1/health`,
    accentClass: "amber",
    appLabel: "CRWO Rider",
    onOnline: () => {
      void checkAppUpdate();
    },
  });
  window.addEventListener("crwo:parcel-ride-accepted", (ev) => {
    const ride = (ev as CustomEvent).detail;
    if (ride) {
      void syncActiveRide(ride).then(render);
    }
  });
  void initNative();
  void checkAppUpdate();
  if (isNative) {
    CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) {
        void verifyInternetNow();
        void checkAppUpdate();
        if (state.user) {
          void (async () => {
            const p2 = await sb.from("profiles").select("*").eq("id", state.user!.id).maybeSingle();
            if (p2.data) state.profile = p2.data;
            await Promise.all([
              loadCaptainPaymentHistory(sb, state.user!.id),
              loadIncomingRides(),
            ]);
            render();
          })();
        }
      }
    });
  }
  const sess = await sb.auth.getSession();
  state.user = sess.data.session?.user ?? null;
  if (state.user) await onLoggedIn();
  render();
}

void boot();
initCrwoAutoTranslator();
