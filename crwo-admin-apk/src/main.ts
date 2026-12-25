import { initCrwoAutoTranslator, renderCrwoLangSelectHtml, setCrwoLanguage } from "./autoTranslator";
import "./style.css";
import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { StatusBar, Style } from "@capacitor/status-bar";
import { checkAppUpdate as runUpdaterCheck, notifyUpdaterReady } from "./updater";
import { startNetworkGuard } from "./networkGuard";

const APP_VERSION = (import.meta as any).env?.VITE_APP_VERSION || "1.0.0";
const VERSION_MANIFEST_URL = "https://undercoverking360-svg.github.io/CRWO-RIDE/version.json";
const POSTER_STUDIO_BASE = "https://undercoverking360-svg.github.io/CRWO-RIDE/poster-studio.html";
const CONFIG = {
  SUPABASE_URL: "https://fkwncejhcahnqfmvbban.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_ougFJF3b3r8NXwn3b53LxQ_jcjZwPpW",
};

const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "crwo_admin_auth_v1" },
});

type MainTab = "ride_parcel" | "food" | "kirana" | "care" | "others";

const LANG_OPTS: Array<[string, string]> = [
  ["all", "All Languages"],
  ["en", "English"],
  ["hi", "हिन्दी (Hindi)"],
  ["bn", "বাংলা (Bengali)"],
  ["mr", "मराठी (Marathi)"],
  ["ta", "தமிழ் (Tamil)"],
  ["te", "తెలుగు (Telugu)"],
  ["gu", "ગુજરાતી (Gujarati)"],
  ["pa", "ਪੰਜਾਬੀ (Punjabi)"],
];

const DEFAULT_RATE_CARDS = [
  { vehicle_type: "bike", base_fare: 15, per_km_rate: 6, min_fare: 20 },
  { vehicle_type: "auto", base_fare: 25, per_km_rate: 10, min_fare: 30 },
  { vehicle_type: "cab", base_fare: 45, per_km_rate: 14, min_fare: 60 },
];

const APP_RELEASE_DEFAULTS = [
  { k: "rider", lbl: "🛵 Rider APK", ver: "1.0.85", url: "https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-rider/CRWO-Rider.apk" },
  { k: "customer", lbl: "🙋 Customer APK", ver: "1.0.77", url: "https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-customer/CRWO-Customer.apk" },
  { k: "food", lbl: "🍔 Food Partner APK", ver: "1.0.51", url: "https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-food/CRWO-Food.apk" },
  { k: "kirana", lbl: "🛒 Kirana Partner APK", ver: "1.0.33", url: "https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-kirana/CRWO-Kirana.apk" },
  { k: "care", lbl: "🎧 Care Rep APK (Pink)", ver: "1.0.17", url: "https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-care/CRWO-Care.apk" },
  { k: "admin", lbl: "🛡️ Admin Console APK", ver: "1.0.7", url: "https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-admin/CRWO-Admin.apk" },
];

const CACHE_KEY = "crwo_admin_cache_v1";

const st = {
  ready: false,
  busy: false,
  err: "",
  theme: (localStorage.getItem("crwo_admin_theme") || "dark") as "dark" | "light",
  user: null as any,
  profile: null as any,
  tab: (localStorage.getItem("crwo_admin_tab") || "ride_parcel") as MainTab,
  // Ride / Parcel
  owners: [] as any[],
  kycs: [] as any[],
  kycTab: "pending" as "pending" | "approved" | "rejected",
  rides: [] as any[],
  parcels: [] as any[],
  custCount: 0,
  rideTotalCount: 0,
  parcelTotalCount: 0,
  foodOrderTotalCount: 0,
  groOrderTotalCount: 0,
  partyProfMap: {} as Record<string, any>,
  rateCards: DEFAULT_RATE_CARDS.map((x) => ({ ...x })) as any[],
  parcelRateCards: [] as any[],
  riderQ: "",
  riderState: "all",
  riderCity: "all",
  riderStatus: "all",
  rpSub: "kyc" as "kyc" | "riders" | "rates" | "orders" | "queries",
  rpLedgerFilter: "all" as "all" | "ride" | "parcel" | "completed" | "active" | "cancelled",
  rpLedgerQ: "",
  // Food
  foodSettings: { floating_cash_limit: 500, pickup_per_km: 5, drop_per_km: 10, cod_deadline_days: 3 } as any,
  foodMerchants: [] as any[],
  foodProfMap: {} as Record<string, any>,
  foodOrders: [] as any[],
  foodAutoscan: [] as any[],
  foodFloatLedger: [] as any[],
  foodSub: "overview" as "overview" | "billing" | "orders" | "autoscan" | "payout" | "queries",
  foodScanQ: "",
  foodScanFilter: "all",
  foodScanMercId: "",
  foodScanRiderId: "",
  foodLedgerFilter: "all" as "all" | "delivered" | "active" | "cancelled" | "cod" | "online",
  foodLedgerQ: "",
  // Kirana
  groSettings: { pickup_per_km: 5, drop_per_km: 10, base_delivery_fee: 15, min_delivery_fee: 25, floating_cash_limit: 500, cod_deadline_days: 3, max_radius_km: 10 } as any,
  groMerchants: [] as any[],
  groProfMap: {} as Record<string, any>,
  groOrders: [] as any[],
  groAutoscan: [] as any[],
  groFloatLedger: [] as any[],
  groSub: "overview" as "overview" | "billing" | "orders" | "autoscan" | "payout" | "queries",
  groScanQ: "",
  groScanFilter: "all",
  groScanMercId: "",
  groScanRiderId: "",
  groLedgerFilter: "all" as "all" | "delivered" | "active" | "cancelled" | "cod" | "online",
  groLedgerQ: "",
  // Others
  appConfigs: [] as any[],
  payments: [] as any[],
  payFilter: "all",
  queries: [] as any[],
  querySubRp: "all_rp" as "ride" | "parcel" | "all_rp",
  tickerSetting: null as any,
  tickerEditLang: "all",
  posterCity: localStorage.getItem("crwo_admin_poster_city") || "Manesar • Gurugram • Delhi NCR",
  posterPhone: localStorage.getItem("crwo_admin_poster_phone") || "ride.crwo.in | WhatsApp Support",
  supportReps: [] as any[],
  careSettlements: [] as any[],
  careTickets: [] as any[],
  cwRepId: "",
  cwAmt: "",
  cwUtr: "",
  cwFile: null as File | null,
  cwBusy: false,
  // Payout draft
  payMercId: "",
  payRiderId: "",
  payAmt: "",
  payUtr: "",
  payCo: "CRWO",
  payFile: null as File | null,
  payBusy: false,
  // Modals
  docModal: null as { title: string; url: string; isPdf?: boolean } | null,
  replyId: "",
  replyText: "",
  lastSync: 0,
  toastMsg: "",
  toastTimer: 0 as any,
};

let rtCh: RealtimeChannel | null = null;
let lastUpdCheckAt = 0;

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c)
  );
}
function fmtDT(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}
function toast(msg: string) {
  st.toastMsg = msg;
  if (st.toastTimer) clearTimeout(st.toastTimer);
  const el = document.getElementById("adm-toast");
  if (el) {
    el.textContent = msg;
    el.classList.remove("hidden");
  } else render();
  st.toastTimer = setTimeout(() => {
    st.toastMsg = "";
    const el2 = document.getElementById("adm-toast");
    if (el2) el2.classList.add("hidden");
  }, 3200);
}
function applyTheme() {
  document.documentElement.classList.toggle("crwo-light", st.theme === "light");
  localStorage.setItem("crwo_admin_theme", st.theme);
  if (Capacitor.isNativePlatform()) {
    StatusBar.setStyle({ style: st.theme === "light" ? Style.Light : Style.Dark }).catch(() => {});
    StatusBar.setBackgroundColor({ color: st.theme === "light" ? "#f8fafc" : "#000000" }).catch(() => {});
  }
}

function qCat(tk: any): "ride" | "parcel" | "food" | "grocery" | "general" {
  const c = String(tk?.category || "").toLowerCase();
  if (c === "food" || c === "parcel" || c === "ride" || c === "grocery") return c;
  const tp = String(tk?.topic || "").toLowerCase();
  if (tp.includes("food") || tk?.restaurant_name) return "food";
  if (tp.includes("kirana") || tp.includes("grocery")) return "grocery";
  if (tp.includes("parcel")) return "parcel";
  if (tp.includes("ride") || tk?.ride_id) return "ride";
  return "general";
}

function saveAdminCache() {
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        owners: st.owners.slice(0, 60),
        kycs: st.kycs.slice(0, 60),
        rateCards: st.rateCards,
        parcelRateCards: st.parcelRateCards,
        foodMerchants: st.foodMerchants,
        groMerchants: st.groMerchants,
        custCount: st.custCount,
        rideTotalCount: st.rideTotalCount,
        parcelTotalCount: st.parcelTotalCount,
        foodOrderTotalCount: st.foodOrderTotalCount,
        groOrderTotalCount: st.groOrderTotalCount,
        tickerSetting: st.tickerSetting,
        appConfigs: st.appConfigs,
        lastSync: st.lastSync,
      })
    );
  } catch {}
}

function hydrateAdminCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const j = JSON.parse(raw);
    if (Array.isArray(j?.owners)) st.owners = j.owners;
    if (Array.isArray(j?.kycs)) st.kycs = j.kycs;
    if (Array.isArray(j?.rateCards) && j.rateCards.length > 0) st.rateCards = j.rateCards;
    if (Array.isArray(j?.parcelRateCards)) st.parcelRateCards = j.parcelRateCards;
    if (Array.isArray(j?.foodMerchants)) st.foodMerchants = j.foodMerchants;
    if (Array.isArray(j?.groMerchants)) st.groMerchants = j.groMerchants;
    if (typeof j?.custCount === "number") st.custCount = j.custCount;
    if (typeof j?.rideTotalCount === "number") st.rideTotalCount = j.rideTotalCount;
    if (typeof j?.parcelTotalCount === "number") st.parcelTotalCount = j.parcelTotalCount;
    if (typeof j?.foodOrderTotalCount === "number") st.foodOrderTotalCount = j.foodOrderTotalCount;
    if (typeof j?.groOrderTotalCount === "number") st.groOrderTotalCount = j.groOrderTotalCount;
    if (j?.tickerSetting !== undefined) st.tickerSetting = j.tickerSetting;
    if (Array.isArray(j?.appConfigs)) st.appConfigs = j.appConfigs;
    if (typeof j?.lastSync === "number") st.lastSync = j.lastSync;
  } catch {}
}

function getMergedRateCards(): any[] {
  const byVeh: Record<string, any> = {};
  DEFAULT_RATE_CARDS.forEach((d) => { byVeh[d.vehicle_type] = { ...d }; });
  st.rateCards.forEach((r) => {
    if (r?.vehicle_type) byVeh[String(r.vehicle_type).toLowerCase()] = { ...byVeh[String(r.vehicle_type).toLowerCase()], ...r };
  });
  return ["bike", "auto", "cab"].map((v) => byVeh[v]);
}

function getAppConfigMap(): Record<string, any> {
  const m: Record<string, any> = {};
  st.appConfigs.forEach((a) => { if (a?.app_key) m[String(a.app_key).toLowerCase()] = a; });
  return m;
}

async function autoDetectUtr12(file: File): Promise<string | null> {
  const m12 = (t: string) => {
    const lab = t.match(/(?:utr|ref|upi|txn|transaction|rrn)[^\d]{0,20}(\d{12})\b/i);
    if (lab?.[1]) return lab[1];
    const any = t.match(/\b(\d{12})\b/);
    return any?.[1] || null;
  };
  try {
    const TD = (window as any).TextDetector;
    if (typeof TD === "function") {
      const bmp = await createImageBitmap(file);
      const det = new TD();
      const blks = await det.detect(bmp);
      const h = m12((blks || []).map((b: any) => b.rawValue || "").join(" "));
      if (h) return h;
    }
  } catch {}
  try {
    if (!(window as any).Tesseract) {
      await new Promise<void>((res, rej) => {
        const sc = document.createElement("script");
        sc.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
        sc.onload = () => res();
        sc.onerror = () => rej(new Error("OCR unavailable"));
        document.head.appendChild(sc);
      });
    }
    const T = (window as any).Tesseract;
    if (T?.recognize) {
      const ocr = await T.recognize(file, "eng");
      return m12(String(ocr?.data?.text || ""));
    }
  } catch {}
  return null;
}

async function loadAllData() {
  if (!st.profile || st.profile.role !== "admin") return;
  try {
    const [
      rOwners, rCust, rKyc, rRides, rParcels, rMsgs, rPays, rApps, rTick,
      rFs, rGs, rFm, rGm, rFo, rGo, rFScan, rGScan, rRate, rPRate, rSReps, rCSet, rCTk, rFFl, rGFl,
    ] = await Promise.all([
      sb.from("profiles").select("*").eq("role", "rider").order("created_at", { ascending: false }),
      sb.from("profiles").select("id", { count: "exact", head: true }).eq("role", "customer"),
      sb.from("rider_kyc").select("*").order("submitted_at", { ascending: false }),
      sb.from("rides").select("*", { count: "exact" }).order("created_at", { ascending: false }).limit(150),
      sb.from("parcel_orders").select("*", { count: "exact" }).order("created_at", { ascending: false }).limit(150),
      sb.from("support_messages").select("*").order("created_at", { ascending: false }).limit(200),
      sb.from("payment_history").select("*").order("paid_at", { ascending: false }).limit(200),
      sb.from("app_config").select("*").order("app_key", { ascending: true }),
      sb.from("site_settings").select("*").eq("id", "announcement").maybeSingle(),
      sb.from("food_settings").select("*").eq("id", "default").maybeSingle(),
      sb.from("grocery_settings").select("*").eq("id", "default").maybeSingle(),
      sb.from("merchants").select("*").neq("service_type", "grocery").order("shop_name", { ascending: true }),
      sb.from("merchants").select("*").eq("service_type", "grocery").order("shop_name", { ascending: true }),
      sb.from("commerce_orders").select("*", { count: "exact" }).eq("order_type", "food").order("created_at", { ascending: false }).limit(200),
      sb.from("commerce_orders").select("*", { count: "exact" }).eq("order_type", "grocery").order("created_at", { ascending: false }).limit(200),
      sb.rpc("admin_get_food_cod_autoscan", { p_merchant_id: null, p_rider_id: null }),
      sb.rpc("admin_get_grocery_cod_autoscan", { p_merchant_id: null, p_rider_id: null }),
      sb.from("rate_cards").select("*").order("vehicle_type", { ascending: true }),
      sb.from("parcel_rate_cards").select("*").order("vehicle_type", { ascending: true }),
      sb.from("support_representatives").select("*").order("floating_tickets", { ascending: false }),
      sb.from("support_settlements").select("*").order("created_at", { ascending: false }).limit(150),
      sb.from("live_support_tickets").select("*").eq("status", "closed").order("closed_at", { ascending: false }).limit(300),
      sb.from("food_floating_cash_ledger").select("*").neq("order_type", "grocery").order("created_at", { ascending: false }).limit(300),
      sb.from("food_floating_cash_ledger").select("*").eq("order_type", "grocery").order("created_at", { ascending: false }).limit(300),
    ]);
    st.owners = rOwners.data || [];
    st.custCount = rCust.count || 0;
    st.kycs = rKyc.data || [];
    st.rides = rRides.data || [];
    st.rideTotalCount = rRides.count ?? st.rides.length;
    st.parcels = rParcels.data || [];
    st.parcelTotalCount = rParcels.count ?? st.parcels.length;
    st.queries = rMsgs.data || [];
    st.payments = rPays.data || [];
    st.appConfigs = rApps.data || [];
    st.tickerSetting = (!rTick.error && rTick.data) ? rTick.data : null;
    if (rFs.data) st.foodSettings = rFs.data;
    if (rGs.data) st.groSettings = rGs.data;
    st.foodMerchants = rFm.data || [];
    st.groMerchants = rGm.data || [];
    st.foodOrders = rFo.data || [];
    st.foodOrderTotalCount = rFo.count ?? st.foodOrders.length;
    st.groOrders = rGo.data || [];
    st.groOrderTotalCount = rGo.count ?? st.groOrders.length;
    st.foodAutoscan = (!rFScan.error && Array.isArray(rFScan.data)) ? rFScan.data : [];
    st.groAutoscan = (!rGScan.error && Array.isArray(rGScan.data)) ? rGScan.data : [];
    st.rateCards = (!rRate.error && Array.isArray(rRate.data) && rRate.data.length > 0) ? rRate.data : DEFAULT_RATE_CARDS.map((x) => ({ ...x }));
    st.parcelRateCards = (!rPRate.error && Array.isArray(rPRate.data)) ? rPRate.data : [];
    st.supportReps = rSReps?.data || [];
    st.careSettlements = rCSet?.data || [];
    st.careTickets = rCTk?.data || [];
    st.foodFloatLedger = (!rFFl?.error && Array.isArray(rFFl?.data)) ? rFFl.data : [];
    st.groFloatLedger = (!rGFl?.error && Array.isArray(rGFl?.data)) ? rGFl.data : [];
    if (!st.cwRepId && st.supportReps[0]) st.cwRepId = st.supportReps[0].id;

    // Resolve party profiles for Order Ledgers (customers + riders + merchants)
    const partyIds = Array.from(new Set([
      ...st.rides.flatMap((x) => [x.customer_id, x.rider_id]),
      ...st.parcels.flatMap((x) => [x.customer_id, x.rider_id]),
      ...st.foodOrders.flatMap((x) => [x.customer_id, x.rider_id]),
      ...st.groOrders.flatMap((x) => [x.customer_id, x.rider_id]),
      ...st.foodMerchants.map((m) => m.id),
      ...st.groMerchants.map((m) => m.id),
    ].filter(Boolean)));
    st.partyProfMap = {};
    st.owners.forEach((o) => { st.partyProfMap[o.id] = o; });
    if (partyIds.length > 0) {
      const mp = await sb
        .from("profiles")
        .select("id,full_name,phone,vehicle_type,vehicle_number,crwo_id,billing_enabled,plan_type,maintenance_due_balance,subscription_expires_at")
        .in("id", partyIds.slice(0, 300));
      st.foodProfMap = {};
      st.groProfMap = {};
      (mp.data || []).forEach((p: any) => {
        st.partyProfMap[p.id] = { ...(st.partyProfMap[p.id] || {}), ...p };
        st.foodProfMap[p.id] = p;
        st.groProfMap[p.id] = p;
      });
    }
    st.lastSync = Date.now();
    saveAdminCache();
  } catch (e: any) {
    toast(e?.message || "Sync warning");
  }
}

function ensureRealtime() {
  if (!st.profile || st.profile.role !== "admin" || rtCh) return;
  let rtTimer: any = null;
  const triggerReload = () => {
    if (rtTimer) clearTimeout(rtTimer);
    rtTimer = setTimeout(() => { void loadAllData().then(render); }, 400);
  };
  rtCh = sb.channel("crwo-admin-apk-rt")
    .on("postgres_changes", { event: "*", schema: "public", table: "rides" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "parcel_orders" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "commerce_orders" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "rider_kyc" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "support_messages" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "merchants" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "rate_cards" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "parcel_rate_cards" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "site_settings" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "app_config" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "payment_history" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "support_representatives" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "support_settlements" }, triggerReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "food_floating_cash_ledger" }, triggerReload)
    .subscribe();
}

function checkUpdThrottled(force = false) {
  if (!Capacitor.isNativePlatform()) return;
  const now = Date.now();
  if (!force && now - lastUpdCheckAt < 5 * 60 * 1000) return;
  lastUpdCheckAt = now;
  void runUpdaterCheck({
    sb,
    appKey: "admin",
    appLabel: "CRWO Admin",
    nativeVersion: APP_VERSION,
    fallbackManifestUrl: VERSION_MANIFEST_URL,
    accentClass: "black",
  });
}

function renderLogin(): string {
  return `
    <div class="min-h-screen flex items-center justify-center p-5 bg-black">
      <form id="adm-login-form" class="w-full max-w-sm rounded-3xl border border-zinc-700 bg-zinc-950 p-6 space-y-4 shadow-2xl">
        <div class="flex flex-col items-center text-center space-y-2">
          <img src="./crwo-admin-logo.png" alt="CRWO Admin" class="h-20 w-20 rounded-2xl object-contain ring-2 ring-zinc-300/70 shadow-lg"/>
          <div>
            <p class="text-[10px] font-black uppercase tracking-[0.2em] text-zinc-300">Operations Console</p>
            <h1 class="text-2xl font-black text-white">CRWO Admin</h1>
            <p class="text-xs text-slate-400">Sign in with your administrator account</p>
          </div>
        </div>
        ${st.err ? `<div class="rounded-xl border border-red-500/45 bg-red-950/40 px-3 py-2 text-xs font-bold text-red-200">${esc(st.err)}</div>` : ""}
        <div class="space-y-2.5 text-xs">
          <input id="adm-em" type="email" required placeholder="Admin Email *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-white outline-none focus:border-amber-400"/>
          <input id="adm-pw" type="password" required placeholder="Password *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-white outline-none focus:border-amber-400"/>
        </div>
        <button type="submit" ${st.busy ? "disabled" : ""} class="w-full rounded-2xl bg-black border border-zinc-400 py-3.5 text-sm font-black text-white shadow-lg disabled:opacity-60 hover:bg-zinc-900">
          ${st.busy ? "Signing In..." : "Sign In to CRWO Admin"}
        </button>
        <p class="text-center text-[10px] text-slate-500">v${esc(APP_VERSION)} · Authorized Personnel Only</p>
      </form>
    </div>`;
}

function renderSubPills(items: Array<[string, string, number?]>, active: string, attr: string, accentCls: string): string {
  return `<div class="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">${items.map(([id, lbl, cnt]) =>
    `<button type="button" data-${attr}="${id}" class="shrink-0 whitespace-nowrap rounded-xl px-3 py-1.5 text-[11px] font-black transition ${active === id ? accentCls : "border border-slate-800 bg-slate-900 text-slate-400"}">${lbl}${cnt !== undefined ? ` <span class="opacity-80">(${cnt})</span>` : ""}</button>`
  ).join("")}</div>`;
}

function renderQueryCards(rows: any[], accent: string): string {
  if (rows.length === 0) return `<div class="rounded-2xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">No queries in this section.</div>`;
  return rows.map((q) => {
    const open = q.status !== "replied" && q.status !== "closed";
    const cat = qCat(q);
    return `<div class="rounded-2xl border ${open ? "border-amber-500/45" : "border-emerald-500/30"} bg-slate-900 p-3.5 space-y-2 text-xs">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="rounded-full bg-slate-800 px-2 py-0.5 text-[9px] font-black uppercase text-white">${esc(cat)}</span>
            <span class="rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${open ? "bg-amber-400/20 text-amber-300" : "bg-emerald-500/20 text-emerald-300"}">${esc(q.status || "open")}</span>
            ${q.order_code ? `<span class="font-mono font-black ${accent}">${esc(q.order_code)}</span>` : ""}
            ${Number(q.reopen_count || 0) > 0 ? `<span class="rounded-full bg-red-500/20 px-2 py-0.5 text-[9px] font-black text-red-300">REOPENED ×${q.reopen_count}</span>` : ""}
          </div>
          <p class="mt-1 font-bold text-white">${esc(q.topic || q.reason || "Query")}</p>
          <p class="text-[10px] text-slate-400">${esc(q.name || "User")}${q.customer_phone ? ` · ${esc(q.customer_phone)}` : ""} · ${esc(fmtDT(q.created_at))}</p>
        </div>
      </div>
      ${q.restaurant_name || q.rider_name || q.customer_phone ? `<div class="grid grid-cols-3 gap-1.5 text-[10px]">
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-sky-400 uppercase font-bold text-[8px]">Customer</p><p class="font-bold text-white truncate">${esc(q.name || "User")}</p>${q.customer_phone ? `<a href="tel:${esc(q.customer_phone)}" class="text-sky-400">${esc(q.customer_phone)}</a>` : ""}</div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-emerald-400 uppercase font-bold text-[8px]">Rider</p><p class="font-bold text-white truncate">${esc(q.rider_name || "—")}</p>${q.rider_phone ? `<a href="tel:${esc(q.rider_phone)}" class="text-sky-400">${esc(q.rider_phone)}</a>` : ""}</div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-amber-300 uppercase font-bold text-[8px]">Store</p><p class="font-bold text-white truncate">${esc(q.restaurant_name || "—")}</p>${q.restaurant_phone ? `<a href="tel:${esc(q.restaurant_phone)}" class="text-sky-400">${esc(q.restaurant_phone)}</a>` : ""}</div>
      </div>` : ""}
      <p class="rounded-xl bg-slate-950 p-2.5 text-slate-200">${esc(q.message)}</p>
      ${(() => {
        if (!q.ride_id) return "";
        const rd = st.rides.find((x) => x.id === q.ride_id) || st.parcels.find((x) => x.id === q.ride_id);
        if (!rd) return "";
        const rc = st.partyProfMap[rd.customer_id] || {};
        const rr = st.partyProfMap[rd.rider_id] || {};
        return `<div class="rounded-xl border border-amber-500/30 bg-amber-950/20 p-2.5 text-[10px] space-y-0.5">
          <p class="font-bold text-amber-300">Linked Order #${esc(String(rd.id).slice(0, 8))} · ₹${Number(rd.fare_amount || 0).toFixed(0)} (${Number(rd.distance_km || 0).toFixed(1)} km)</p>
          <p class="truncate text-slate-300">${esc(rd.pickup_address || "")} → ${esc(rd.drop_address || "")}</p>
          <p class="text-slate-200">Cust: <b>${esc(rc.full_name || "—")}</b> (${esc(rc.phone || "—")}) · Rider: <b>${esc(rr.full_name || "Unassigned")}</b> (${esc(rr.phone || "—")})</p>
        </div>`;
      })()}
      ${q.reopen_note ? `<p class="rounded-xl border border-red-500/35 bg-red-950/35 p-2 text-[11px] font-bold text-red-200">↺ Reopen Reason: ${esc(q.reopen_note)}</p>` : ""}
      ${q.image_url ? `<button type="button" data-docurl="${esc(q.image_url)}" data-doctitle="Query Proof" class="rounded-lg bg-sky-500/20 px-2.5 py-1 text-[10px] font-bold text-sky-300">📷 View Proof Image</button>` : ""}
      ${q.admin_reply ? `<p class="rounded-xl border border-emerald-500/35 bg-emerald-950/30 p-2 text-[11px] text-emerald-200"><b>Admin Reply:</b> ${esc(q.admin_reply)}</p>` : ""}
      ${st.replyId === q.id
        ? `<div class="space-y-1.5"><textarea id="adm-reply-txt" rows="2" placeholder="Write verified reply..." class="w-full rounded-xl border border-emerald-500/40 bg-slate-950 px-3 py-2 text-xs text-white">${esc(st.replyText)}</textarea><div class="flex gap-2"><button id="adm-reply-can" type="button" class="flex-1 rounded-xl border border-slate-700 py-2 font-bold text-slate-300">Cancel</button><button type="button" data-qsend="${esc(q.id)}" class="flex-1 rounded-xl bg-emerald-500 py-2 font-black text-slate-950">Verify &amp; Send Reply</button></div></div>`
        : `<button type="button" data-qopen="${esc(q.id)}" class="rounded-xl border border-amber-400/45 bg-amber-400/15 px-3 py-1.5 text-[10px] font-black text-amber-300">${q.admin_reply ? "Update Reply" : "Verify & Reply"}</button>`}
    </div>`;
  }).join("");
}

function renderRideParcelTab(): string {
  const pendKyc = st.kycs.filter((k) => k.kyc_status === "pending");
  const apprKyc = st.kycs.filter((k) => k.kyc_status === "approved");
  const rejKyc = st.kycs.filter((k) => k.kyc_status === "rejected");
  const onlineRiders = st.owners.filter((o) => o.is_online).length;
  const activeRidersCnt = st.owners.filter((o) => o.is_verified).length;
  const inactiveRidersCnt = st.owners.length - activeRidersCnt;
  const rideQ = st.queries.filter((q) => qCat(q) === "ride");
  const parcelQ = st.queries.filter((q) => qCat(q) === "parcel");
  const openRPQ = [...rideQ, ...parcelQ].filter((q) => q.status !== "replied" && q.status !== "closed");

  const kpis = `<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
    <div class="rounded-2xl border border-emerald-500/35 bg-slate-900 p-3"><p class="text-[9px] font-bold uppercase text-emerald-300">Online Riders</p><p class="font-mono text-2xl font-black text-emerald-400">${onlineRiders}</p><p class="text-[10px] text-slate-400">${activeRidersCnt} active · ${st.owners.length} total</p></div>
    <div class="rounded-2xl border border-amber-500/35 bg-slate-900 p-3"><p class="text-[9px] font-bold uppercase text-amber-300">Pending KYC</p><p class="font-mono text-2xl font-black text-amber-400">${pendKyc.length}</p><p class="text-[10px] text-slate-400">${st.custCount} customers</p></div>
    <div class="rounded-2xl border border-sky-500/35 bg-slate-900 p-3"><p class="text-[9px] font-bold uppercase text-sky-300">Rides / Parcels</p><p class="font-mono text-2xl font-black text-sky-400">${st.rideTotalCount}/${st.parcelTotalCount}</p><p class="text-[10px] text-slate-400">Live DB total</p></div>
    <div class="rounded-2xl border border-red-500/35 bg-slate-900 p-3"><p class="text-[9px] font-bold uppercase text-red-300">Open Queries</p><p class="font-mono text-2xl font-black text-red-400">${openRPQ.length}</p><p class="text-[10px] text-slate-400">Ride &amp; Parcel</p></div>
  </div>`;

  const pills = renderSubPills([
    ["kyc", "KYC Queue", pendKyc.length],
    ["riders", "Riders", st.owners.length],
    ["rates", "Ride & Parcel Fares"],
    ["orders", "Order Ledger", st.rides.length + st.parcels.length],
    ["queries", "Queries", openRPQ.length],
  ], st.rpSub, "rpsub", "bg-emerald-500 text-slate-950 shadow");

  let body = "";
  if (st.rpSub === "kyc") {
    const kycRows = st.kycTab === "pending" ? pendKyc : st.kycTab === "approved" ? apprKyc : rejKyc;
    body = renderSubPills([
      ["pending", "Pending", pendKyc.length],
      ["approved", "Approved", apprKyc.length],
      ["rejected", "Rejected", rejKyc.length],
    ], st.kycTab, "kyctab", "bg-amber-400 text-slate-950") + (
      kycRows.length === 0
        ? `<div class="rounded-2xl border border-dashed border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">No ${st.kycTab} KYC applications.</div>`
        : kycRows.map((k) => {
            const own = st.owners.find((o) => o.id === k.rider_id) || {};
            const docGroups = [
              { l: "Aadhaar", n: k.aadhaar_number, p: k.aadhaar_doc_path || [k.aadhaar_front_path, k.aadhaar_back_path].filter(Boolean).join("|") },
              { l: "PAN", n: k.pan_number, p: k.pan_doc_path || [k.pan_front_path, k.pan_back_path].filter(Boolean).join("|") },
              { l: "RC", n: k.rc_number, p: k.rc_doc_path || [k.rc_front_path, k.rc_back_path].filter(Boolean).join("|") },
              { l: "DL", n: k.dl_number, p: k.dl_doc_path || [k.dl_front_path, k.dl_back_path].filter(Boolean).join("|") },
              { l: "Insurance", n: k.insurance_number, p: k.insurance_doc_path || k.insurance_path || "" },
              { l: "PUC", n: k.puc_number, p: k.puc_doc_path || "" },
              { l: "Selfie", n: k.selfie_path || k.photo_path ? "Uploaded" : "", p: k.selfie_path || k.photo_path || "" },
            ];
            return `<div class="rounded-2xl border ${k.kyc_status === "approved" ? "border-emerald-500/40" : k.kyc_status === "rejected" ? "border-red-500/40" : "border-amber-500/45"} bg-slate-900 p-4 space-y-2.5 text-xs">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="text-sm font-black text-white">${esc(k.full_name || own.full_name || "Captain")}</p>
                  <p class="text-[11px] text-slate-300">Father: ${esc(k.father_name || "—")} · DOB: ${esc(k.dob ? fmtDT(k.dob) : "—")}</p>
                  <p class="text-[11px] text-slate-400">${esc(k.phone || own.phone || "—")} · ${esc(String(k.vehicle_type || own.vehicle_type || "").toUpperCase())} ${esc(k.vehicle_number || own.vehicle_number || "")}</p>
                  <p class="text-[10px] text-slate-500">Submitted: ${esc(fmtDT(k.submitted_at))}</p>
                </div>
                <span class="shrink-0 rounded-full px-2.5 py-0.5 text-[9px] font-black uppercase ${k.kyc_status === "approved" ? "bg-emerald-500/20 text-emerald-300" : k.kyc_status === "rejected" ? "bg-red-500/20 text-red-300" : "bg-amber-400/20 text-amber-300"}">${esc(k.kyc_status)}</span>
              </div>
              ${k.rejection_reason ? `<p class="rounded-xl bg-red-950/35 border border-red-500/35 px-2.5 py-1.5 text-[10px] text-red-200">Reason: ${esc(k.rejection_reason)}</p>` : ""}
              <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                ${docGroups.map((d) => {
                  const parts = String(d.p || "").split("|").filter(Boolean);
                  if (!parts.length && !d.n) return `<div class="rounded-xl border border-slate-800 bg-slate-950 p-2 text-[10px] text-slate-500"><b>${d.l}</b><br/>Pending</div>`;
                  return `<div class="rounded-xl border border-emerald-500/25 bg-slate-950 p-2 text-[10px] space-y-1"><b class="text-white">${d.l}</b>${d.n ? `<p class="truncate font-mono text-[9px] text-amber-300">${esc(d.n)}</p>` : ""}<div class="flex flex-wrap gap-1">${parts.map((pi, idx) => { const lbl2 = parts.length > 1 ? (idx === 0 ? "Front" : "Back") : "View"; return `<button type="button" data-kdoc="${esc(pi)}" data-doctitle="${esc((k.full_name || own.full_name || "Rider") + " - " + d.l + (parts.length > 1 ? " (" + lbl2 + ")" : ""))}" class="rounded bg-sky-500/20 border border-sky-500/35 px-2 py-0.5 text-[9px] font-bold text-sky-300">${lbl2}</button>`; }).join("") || `<span class="text-slate-500">No file</span>`}</div></div>`;
                }).join("")}
              </div>
              <div class="grid grid-cols-2 gap-2">
                ${k.kyc_status !== "rejected" ? `<button type="button" data-krej="${esc(k.id)}" data-krejrider="${esc(k.rider_id)}" class="rounded-xl border border-red-500/45 bg-red-950/35 py-2 font-black text-red-300">✕ Reject</button>` : `<span class="flex items-center justify-center rounded-xl border border-red-500/30 py-2 text-[10px] font-bold text-red-400">Rejected</span>`}
                ${k.kyc_status !== "approved" ? `<button type="button" data-kapp="${esc(k.rider_id)}" data-kycid="${esc(k.id)}" class="rounded-xl bg-emerald-500 py-2 font-black text-slate-950">✓ Approve KYC</button>` : `<span class="flex items-center justify-center rounded-xl border border-emerald-500/35 py-2 text-[10px] font-black text-emerald-300">Approved ✓</span>`}
              </div>
            </div>`;
          }).join("")
    );
  } else if (st.rpSub === "riders") {
    const uniqueStates = Array.from(new Set(st.owners.map((o) => String(o.state || "").trim()).filter(Boolean))).sort();
    const uniqueCities = Array.from(new Set(st.owners.filter((o) => st.riderState === "all" || String(o.state || "").trim() === st.riderState).map((o) => String(o.city || "").trim()).filter(Boolean))).sort();
    const q = st.riderQ.trim().toLowerCase();
    const list = st.owners.filter((o) => {
      if (st.riderStatus === "active" && !o.is_verified) return false;
      if (st.riderStatus === "inactive" && o.is_verified) return false;
      if (st.riderState !== "all" && String(o.state || "").trim() !== st.riderState) return false;
      if (st.riderCity !== "all" && String(o.city || "").trim() !== st.riderCity) return false;
      if (!q) return true;
      return `${o.full_name || ""} ${o.phone || ""} ${o.crwo_id || ""} ${o.vehicle_number || ""} ${o.city || ""} ${o.state || ""}`.toLowerCase().includes(q);
    });
    body = `<div class="space-y-2">
      <input id="adm-rq" value="${esc(st.riderQ)}" placeholder="Search name, phone, CRWO ID, vehicle..." class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"/>
      <div class="grid grid-cols-3 gap-1.5 text-[11px]">
        <select id="adm-rst" class="rounded-xl border border-slate-700 bg-slate-900 px-2 py-2 text-white"><option value="all">All States</option>${uniqueStates.map((s) => `<option value="${esc(s)}"${st.riderState === s ? " selected" : ""}>${esc(s)}</option>`).join("")}</select>
        <select id="adm-rct" class="rounded-xl border border-slate-700 bg-slate-900 px-2 py-2 text-white"><option value="all">All Cities</option>${uniqueCities.map((c) => `<option value="${esc(c)}"${st.riderCity === c ? " selected" : ""}>${esc(c)}</option>`).join("")}</select>
        <select id="adm-rs" class="rounded-xl border border-slate-700 bg-slate-900 px-2 py-2 text-white"><option value="all"${st.riderStatus === "all" ? " selected" : ""}>All (${st.owners.length})</option><option value="active"${st.riderStatus === "active" ? " selected" : ""}>Active (${activeRidersCnt})</option><option value="inactive"${st.riderStatus === "inactive" ? " selected" : ""}>Inactive (${inactiveRidersCnt})</option></select>
      </div>
      <p class="text-[10px] font-bold text-slate-400 px-1">Showing ${list.length} / ${st.owners.length} riders</p>
    </div>` +
      (list.map((o) => {
        const totPaid = st.payments.filter((x) => x.user_id === o.id).reduce((s, x) => s + Number(x.amount_inr || 0), 0);
        const loc = [o.city, o.state].filter(Boolean).join(", ") + (o.pincode ? ` - ${o.pincode}` : "");
        return `<div class="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-2 text-xs">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              ${o.avatar_url ? `<img src="${esc(o.avatar_url)}" class="h-11 w-11 shrink-0 rounded-xl object-cover"/>` : `<div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 font-black text-emerald-300">${esc(String(o.full_name || "R").slice(0, 2).toUpperCase())}</div>`}
              <div class="min-w-0">
                <p class="truncate font-black text-white">${esc(o.full_name)} ${o.crwo_id ? `<span class="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">${esc(o.crwo_id)}</span>` : ""} ${o.is_online ? `<span class="text-emerald-400">●</span>` : ""}</p>
                <p class="truncate text-[10px] text-slate-400">${esc(o.phone || "—")} · ${esc(o.vehicle_type || "—")} · ${esc(o.vehicle_number || "—")}</p>
                ${loc ? `<p class="truncate text-[10px] text-slate-500">${esc(loc)}</p>` : ""}
                <p class="text-[10px] text-emerald-300">${o.plan_type === "subscription_99" ? "₹99/mo" : "2%"} · Due ₹${Number(o.maintenance_due_balance || 0).toFixed(0)} · Paid ₹${totPaid.toFixed(0)}</p>
              </div>
            </div>
            <span class="shrink-0 rounded-full px-2 py-0.5 text-[9px] font-black ${o.is_verified ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"}">${o.is_verified ? "ACTIVE" : "BLOCKED"}</span>
          </div>
          <div class="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-2">
            <label class="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[10px] font-bold"><input type="checkbox" data-togbill="${esc(o.id)}" ${o.billing_enabled ? "checked" : ""} class="accent-emerald-500"/>Support Access</label>
            <button type="button" data-togown="${esc(o.id)}" data-cur="${o.is_verified ? "1" : "0"}" class="ml-auto rounded-xl px-3 py-1.5 text-[10px] font-black ${o.is_verified ? "bg-red-500/15 text-red-300 border border-red-500/35" : "bg-emerald-500 text-slate-950"}">${o.is_verified ? "Block" : "Approve"}</button>
          </div>
        </div>`;
      }).join("") || `<div class="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">No riders match your filter.</div>`);
  } else if (st.rpSub === "rates") {
    const rideRates = getMergedRateCards();
    const parcelVehs = st.parcelRateCards.length > 0
      ? st.parcelRateCards
      : ["bike", "scooter", "ev_bike", "auto", "e_rickshaw", "mini_truck", "tempo"].map((v) => ({ vehicle_type: v, base_fare: 20, per_km_rate: 8, per_kg_rate: 2, min_fare: 30 }));
    body = `<div class="space-y-3">
      <div class="rounded-2xl border border-emerald-500/35 bg-slate-900 p-3.5 space-y-1">
        <h3 class="text-xs font-black uppercase text-emerald-300">🏍️ Live Bike / Auto / Cab Ride Fare Editor (rate_cards)</h3>
        <p class="text-[10px] text-slate-400">Changes update Customer &amp; Rider apps instantly via Supabase.</p>
      </div>
      ${rideRates.map((rc) => `<form data-rfsave="${esc(rc.vehicle_type)}" class="rounded-2xl border border-emerald-500/30 bg-slate-900 p-3.5 space-y-2.5 text-xs">
        <div class="flex items-center justify-between"><p class="font-black uppercase text-white">${rc.vehicle_type === "bike" ? "🏍️ BIKE" : rc.vehicle_type === "auto" ? "🛺 AUTO" : "🚗 CAB"}</p><span class="text-[10px] text-emerald-300 font-mono">₹${esc(rc.base_fare)} + ₹${esc(rc.per_km_rate)}/km · Min ₹${esc(rc.min_fare)}</span></div>
        <div class="grid grid-cols-3 gap-2">
          <label><span class="text-[9px] text-slate-400">Base Fare ₹</span><input name="base" type="number" step="0.5" value="${esc(rc.base_fare)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-white font-mono"/></label>
          <label><span class="text-[9px] text-slate-400">Per KM ₹</span><input name="perkm" type="number" step="0.5" value="${esc(rc.per_km_rate)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-white font-mono"/></label>
          <label><span class="text-[9px] text-slate-400">Min Fare ₹</span><input name="minf" type="number" step="0.5" value="${esc(rc.min_fare)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-white font-mono"/></label>
        </div>
        <button type="submit" class="w-full rounded-xl bg-emerald-500 py-2.5 font-black text-slate-950">💾 Save ${esc(String(rc.vehicle_type).toUpperCase())} Fare</button>
      </form>`).join("")}
      <div class="rounded-2xl border border-amber-500/35 bg-slate-900 p-3.5 space-y-1 mt-2">
        <h3 class="text-xs font-black uppercase text-amber-300">📦 Parcel Rate Card Editor (parcel_rate_cards · ${parcelVehs.length} Vehicles)</h3>
        <p class="text-[10px] text-slate-400">Live base fare, per km, per kg &amp; minimum fare for parcel dispatch.</p>
      </div>
      ${parcelVehs.map((rc) => `<form data-pfsave="${esc(rc.vehicle_type)}" class="rounded-2xl border border-amber-500/30 bg-slate-900 p-3.5 space-y-2.5 text-xs">
        <div class="flex items-center justify-between"><p class="font-black uppercase text-amber-300">${esc(rc.vehicle_type)}</p><span class="text-[10px] font-mono text-slate-300">Min ₹${esc(rc.min_fare || 0)}</span></div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <label><span class="text-[9px] text-slate-400">Base ₹</span><input name="base" type="number" step="0.5" value="${esc(rc.base_fare)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-white font-mono"/></label>
          <label><span class="text-[9px] text-slate-400">₹/km</span><input name="perkm" type="number" step="0.5" value="${esc(rc.per_km_rate)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-white font-mono"/></label>
          <label><span class="text-[9px] text-slate-400">₹/kg</span><input name="perkg" type="number" step="0.5" value="${esc(rc.per_kg_rate || 0)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-white font-mono"/></label>
          <label><span class="text-[9px] text-slate-400">Min ₹</span><input name="minf" type="number" step="0.5" value="${esc(rc.min_fare || 0)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-white font-mono"/></label>
        </div>
        <button type="submit" class="w-full rounded-xl bg-amber-400 py-2 font-black text-slate-950">💾 Save Parcel ${esc(String(rc.vehicle_type).toUpperCase())}</button>
      </form>`).join("")}
    </div>`;
  } else if (st.rpSub === "orders") {
    const allMerged = [
      ...st.rides.map((r) => ({ ...r, _t: "RIDE" as const })),
      ...st.parcels.map((p) => ({ ...p, _t: "PARCEL" as const })),
    ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const q = st.rpLedgerQ.trim().toLowerCase();
    const isDone = (s: string) => s === "completed" || s === "delivered";
    const isCanc = (s: string) => s === "cancelled";
    const isAct = (s: string) => !isDone(s) && !isCanc(s);
    const filtered = allMerged.filter((o) => {
      const s = String(o.status || "");
      if (st.rpLedgerFilter === "ride" && o._t !== "RIDE") return false;
      if (st.rpLedgerFilter === "parcel" && o._t !== "PARCEL") return false;
      if (st.rpLedgerFilter === "completed" && !isDone(s)) return false;
      if (st.rpLedgerFilter === "active" && !isAct(s)) return false;
      if (st.rpLedgerFilter === "cancelled" && !isCanc(s)) return false;
      if (!q) return true;
      const cust = st.partyProfMap[o.customer_id] || {};
      const rdr = st.partyProfMap[o.rider_id] || {};
      return `${o.id || ""} ${o.vehicle_type || ""} ${o.pickup_address || ""} ${o.drop_address || ""} ${cust.full_name || ""} ${cust.phone || ""} ${rdr.full_name || ""} ${rdr.phone || ""} ${o.status || ""}`.toLowerCase().includes(q);
    });
    const grossSum = filtered.reduce((s, o) => s + Number(o.fare_amount || 0), 0);
    const commSum = filtered.reduce((s, o) => s + Number(o.company_commission || 0), 0);
    const doneCnt = filtered.filter((o) => isDone(String(o.status || ""))).length;
    const actCnt = filtered.filter((o) => isAct(String(o.status || ""))).length;
    const cancCnt = filtered.filter((o) => isCanc(String(o.status || ""))).length;
    let runBal = 0;
    body = `<div class="space-y-2.5 text-xs">
      <div class="rounded-2xl border border-emerald-500/40 bg-slate-900 p-3 space-y-2">
        <div class="flex items-center justify-between"><h3 class="text-xs font-black uppercase text-emerald-300">📒 Ride &amp; Parcel Ledger (${filtered.length} / ${allMerged.length})</h3><span class="font-mono text-[10px] text-slate-400">DB: ${st.rideTotalCount}R + ${st.parcelTotalCount}P</span></div>
        <div class="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center">
          <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">TOTAL</p><p class="font-mono font-black text-white">${filtered.length}</p></div>
          <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-emerald-300">DONE</p><p class="font-mono font-black text-emerald-400">${doneCnt}</p></div>
          <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-sky-300">ACTIVE</p><p class="font-mono font-black text-sky-400">${actCnt}</p></div>
          <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-red-300">CANCEL</p><p class="font-mono font-black text-red-400">${cancCnt}</p></div>
          <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-amber-300">GROSS ₹</p><p class="font-mono font-black text-amber-300">₹${grossSum.toFixed(0)}</p></div>
          <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-emerald-300">COMM ₹</p><p class="font-mono font-black text-emerald-400">₹${commSum.toFixed(0)}</p></div>
        </div>
      </div>
      <input id="rp-led-q" value="${esc(st.rpLedgerQ)}" placeholder="Search Order ID, Customer, Rider, Phone, Route..." class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"/>
      ${renderSubPills([
        ["all", "All", allMerged.length],
        ["ride", "Rides", st.rides.length],
        ["parcel", "Parcels", st.parcels.length],
        ["completed", "Done"],
        ["active", "Active"],
        ["cancelled", "Cancelled"],
      ], st.rpLedgerFilter, "rplf", "bg-emerald-500 text-slate-950")}
      <div class="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900">
        <table class="w-full min-w-[780px] text-left text-[11px]">
          <thead><tr class="border-b border-slate-800 bg-slate-950 text-[9px] uppercase text-slate-400">
            <th class="p-2.5">#</th><th class="p-2.5">Date/Time</th><th class="p-2.5">Order / Type</th><th class="p-2.5">Customer</th><th class="p-2.5">Rider</th><th class="p-2.5">Route · KM</th><th class="p-2.5">Fare</th><th class="p-2.5">Comm</th><th class="p-2.5">Run Total</th><th class="p-2.5">Status</th>
          </tr></thead>
          <tbody class="divide-y divide-slate-800/70">
            ${filtered.map((o, idx) => {
              const cust = st.partyProfMap[o.customer_id] || {};
              const rdr = st.partyProfMap[o.rider_id] || {};
              const fare = Number(o.fare_amount || 0);
              if (!isCanc(String(o.status || ""))) runBal += fare;
              const sc = isDone(o.status) ? "bg-emerald-500/20 text-emerald-300" : isCanc(o.status) ? "bg-red-500/20 text-red-300" : "bg-sky-500/20 text-sky-300";
              return `<tr>
                <td class="p-2.5 font-mono text-slate-500">${idx + 1}</td>
                <td class="p-2.5 whitespace-nowrap text-slate-300">${esc(fmtDT(o.created_at))}</td>
                <td class="p-2.5"><span class="rounded px-1.5 py-0.5 text-[9px] font-black ${o._t === "PARCEL" ? "bg-amber-400/20 text-amber-300" : "bg-emerald-500/20 text-emerald-300"}">${o._t}</span> <span class="font-mono text-slate-300">${esc(String(o.vehicle_type || "").toUpperCase())}</span><p class="font-mono text-[9px] text-slate-500">#${esc(String(o.id || "").slice(0, 8))}</p></td>
                <td class="p-2.5"><b class="text-white">${esc(cust.full_name || "—")}</b><p class="text-[9px] text-slate-400">${esc(cust.phone || "")}</p></td>
                <td class="p-2.5"><b class="text-emerald-300">${esc(rdr.full_name || "Unassigned")}</b><p class="text-[9px] text-slate-400">${esc(rdr.crwo_id || rdr.phone || "")}</p></td>
                <td class="p-2.5 max-w-[200px]"><p class="truncate text-emerald-300">${esc(o.pickup_address || "")}</p><p class="truncate text-slate-400">→ ${esc(o.drop_address || "")} (${Number(o.distance_km || 0).toFixed(1)} km)</p></td>
                <td class="p-2.5 font-mono font-black text-white">₹${fare.toFixed(0)}</td>
                <td class="p-2.5 font-mono text-emerald-400">₹${Number(o.company_commission || 0).toFixed(0)}</td>
                <td class="p-2.5 font-mono font-bold text-amber-300">₹${runBal.toFixed(0)}</td>
                <td class="p-2.5"><span class="rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${sc}">${esc(o.status)}</span></td>
              </tr>`;
            }).join("") || `<tr><td colspan="10" class="p-8 text-center text-slate-500">No rides or parcels match this filter.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
  } else {
    const shownQ = st.querySubRp === "ride" ? rideQ : st.querySubRp === "parcel" ? parcelQ : [...rideQ, ...parcelQ];
    body = renderSubPills([
      ["all_rp", "All Ride + Parcel", rideQ.length + parcelQ.length],
      ["ride", "Ride Queries", rideQ.length],
      ["parcel", "Parcel Queries", parcelQ.length],
    ], st.querySubRp, "rpqsub", "bg-emerald-500 text-slate-950") + renderQueryCards(shownQ, "text-emerald-300");
  }
  return `<div class="space-y-3">${kpis}${pills}${body}</div>`;
}

function renderCommerceTab(kind: "food" | "grocery"): string {
  const isG = kind === "grocery";
  const label = isG ? "Kirana" : "Food";
  const pfx = isG ? "gk" : "fk";
  const accent = isG ? "text-red-400" : "text-amber-300";
  const border = isG ? "border-red-500/40" : "border-amber-500/35";
  const btnSolid = isG ? "bg-red-600 text-white" : "bg-amber-400 text-slate-950";
  const merchants = isG ? st.groMerchants : st.foodMerchants;
  const profMap = isG ? st.groProfMap : st.foodProfMap;
  const orders = isG ? st.groOrders : st.foodOrders;
  const totalDbOrd = isG ? st.groOrderTotalCount : st.foodOrderTotalCount;
  const scan = isG ? st.groAutoscan : st.foodAutoscan;
  const sub = isG ? st.groSub : st.foodSub;
  const settings = isG ? st.groSettings : st.foodSettings;

  let totalOut = 0, unpaid = 0, ov3 = 0, ov6 = 0, paid = 0;
  const dueByMerc: Record<string, number> = {};
  scan.forEach((r: any) => {
    const rem = Number(r.remaining_due || 0);
    if (r.merchant_id) dueByMerc[r.merchant_id] = (dueByMerc[r.merchant_id] || 0) + Number(r.rest_remaining_due || 0);
    if (r.payment_status === "unpaid" && rem > 0) {
      totalOut += rem; unpaid++;
      const d = Number(r.passed_days || 0);
      if (d >= 3) ov3++;
      if (d >= 6) ov6++;
    } else if (r.payment_status === "paid") paid++;
  });

  let vis = 0, hid = 0, subC = 0, commC = 0, totDue = 0;
  merchants.forEach((m) => {
    const pr = profMap[m.id] || {};
    if (pr.billing_enabled) vis++; else hid++;
    if (pr.plan_type === "subscription_99") subC++; else commC++;
    totDue += Number(pr.maintenance_due_balance || 0);
  });

  const qList = st.queries.filter((q) => (isG ? qCat(q) === "grocery" : qCat(q) === "food"));
  const kpis = `<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
    <div class="rounded-2xl border ${border} bg-slate-900 p-3"><p class="text-[9px] font-bold uppercase ${accent}">Unpaid Float</p><p class="font-mono text-2xl font-black text-white">₹${totalOut.toFixed(0)}</p><p class="text-[10px] text-slate-400">${unpaid} unpaid COD</p></div>
    <div class="rounded-2xl border border-orange-500/35 bg-orange-950/20 p-3"><p class="text-[9px] font-bold uppercase text-orange-300">3+ Days</p><p class="font-mono text-2xl font-black text-orange-400">${ov3}</p><p class="text-[10px] text-slate-400">COD block</p></div>
    <div class="rounded-2xl border border-red-500/45 bg-red-950/25 p-3"><p class="text-[9px] font-bold uppercase text-red-300">6+ Days</p><p class="font-mono text-2xl font-black text-red-400">${ov6}</p><p class="text-[10px] text-slate-400">ID block</p></div>
    <div class="rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-3"><p class="text-[9px] font-bold uppercase text-emerald-300">Settled / Total</p><p class="font-mono text-2xl font-black text-emerald-400">${paid}/${totalDbOrd}</p><p class="text-[10px] text-slate-400">${merchants.length} ${isG ? "stores" : "rests"}</p></div>
  </div>`;

  const pills = renderSubPills([
    ["overview", "Rules & Stores", merchants.length],
    ["billing", "Sub / Billing", vis],
    ["orders", "Order Ledger", orders.length],
    ["autoscan", "Auto-Scan", scan.length],
    ["payout", "Co. Payout"],
    ["queries", "Queries", qList.length],
  ], sub, `${pfx}sub`, btnSolid);

  let body = "";
  if (sub === "overview") {
    body = `<form id="${pfx}-rules-form" class="rounded-2xl border ${border} bg-slate-900 p-4 space-y-3 text-xs">
      <h3 class="text-xs font-black uppercase ${accent}">${label} Live Rates &amp; Rules</h3>
      <div class="grid grid-cols-2 gap-2">
        <label><span class="text-[9px] text-slate-400">Floating Limit ₹</span><input id="${pfx}-r-lim" type="number" value="${esc(settings.floating_cash_limit || 500)}" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/></label>
        <label><span class="text-[9px] text-slate-400">COD Days</span><input id="${pfx}-r-dy" type="number" value="${esc(settings.cod_deadline_days || 3)}" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/></label>
        <label><span class="text-[9px] text-slate-400">Pickup ₹/km</span><input id="${pfx}-r-pk" type="number" step="0.5" value="${esc(settings.pickup_per_km || 5)}" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/></label>
        <label><span class="text-[9px] text-slate-400">Drop ₹/km</span><input id="${pfx}-r-dr" type="number" step="0.5" value="${esc(settings.drop_per_km || 10)}" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/></label>
        ${isG ? `<label><span class="text-[9px] text-slate-400">Base Deliv ₹</span><input id="${pfx}-r-base" type="number" value="${esc(settings.base_delivery_fee || 15)}" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/></label>
        <label><span class="text-[9px] text-slate-400">Min Deliv ₹</span><input id="${pfx}-r-min" type="number" value="${esc(settings.min_delivery_fee || 25)}" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/></label>
        <label class="col-span-2"><span class="text-[9px] text-slate-400">Max Radius (km)</span><input id="${pfx}-r-rad" type="number" value="${esc(settings.max_radius_km || 10)}" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/></label>` : ""}
      </div>
      <button type="submit" class="w-full rounded-xl py-2.5 font-black ${btnSolid}">Save ${label} Rules</button>
    </form>
    <div class="space-y-2"><h3 class="text-[11px] font-black uppercase ${accent}">Registered ${isG ? "Kirana Stores" : "Restaurants"} (${merchants.length})</h3>${
      merchants.map((m) => {
        const totPaid = st.payments.filter((x) => x.user_id === m.id).reduce((s, x) => s + Number(x.amount_inr || 0), 0);
        return `<div class="rounded-2xl border ${border} bg-slate-900 p-3.5 text-xs space-y-2">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              ${m.shop_image_url ? `<img src="${esc(m.shop_image_url)}" class="h-12 w-12 shrink-0 rounded-xl object-cover"/>` : `<div class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-lg">${isG ? "🛒" : "🍔"}</div>`}
              <div class="min-w-0">
                <p class="truncate font-black text-white">${esc(m.shop_name)} <span class="${m.is_online ? "text-emerald-400" : "text-red-400"}">● ${m.is_online ? "ONLINE" : "CLOSED"}</span></p>
                <p class="truncate text-[10px] text-slate-300">${esc(m.owner_name || "")} · ${esc(m.phone || "")} · ${esc(m.city_village || "City not set")}</p>
                <p class="truncate text-[10px] ${accent}">UPI: ${esc(m.upi_id || "—")} · ${m.open_time && m.close_time ? `${esc(m.open_time)}–${esc(m.close_time)}` : "24h"}</p>
                <p class="text-[10px] text-slate-400">COD Due: <b class="text-red-300">₹${Math.max(0, dueByMerc[m.id] || 0).toFixed(0)}</b> · Paid: <b class="text-emerald-400">₹${totPaid.toFixed(0)}</b>${m.gstin ? ` · GST: ${esc(m.gstin)}` : ""}</p>
                ${m.bank_account_no || m.bank_ifsc || m.fssai_fci_cert ? `<p class="truncate font-mono text-[9px] text-slate-300">${m.bank_account_no ? `A/C: ${esc(m.bank_account_no)}` : ""}${m.bank_ifsc ? ` · IFSC: ${esc(m.bank_ifsc)}` : ""}${m.fssai_fci_cert ? ` · FSSAI: ${esc(m.fssai_fci_cert)}` : ""}</p>` : ""}
                ${m.pan_number || m.aadhaar_number ? `<p class="truncate font-mono text-[9px] text-amber-300">${m.pan_number ? `PAN: ${esc(m.pan_number)}` : ""}${m.aadhaar_number ? ` · AAD: ${esc(m.aadhaar_number)}` : ""}</p>` : ""}
              </div>
            </div>
            <button type="button" data-mappr="${esc(m.id)}" data-mcur="${m.is_approved ? "1" : "0"}" data-mkind="${kind}" class="shrink-0 rounded-xl px-3 py-1.5 text-[10px] font-black ${m.is_approved ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-500 text-slate-950"}">${m.is_approved ? "Approved ✓" : "Approve"}</button>
          </div>
          ${m.pan_doc_path || m.aadhaar_doc_path || m.fssai_doc_path ? `<div class="flex flex-wrap gap-1.5 pt-1 border-t border-slate-800/70">
            ${m.pan_doc_path ? `<button type="button" data-docurl="${esc(m.pan_doc_path)}" data-doctitle="${esc(m.shop_name + " - PAN Doc")}" class="rounded-lg bg-amber-400/15 border border-amber-400/35 px-2.5 py-1 text-[9px] font-bold text-amber-300">📄 PAN Doc</button>` : ""}
            ${m.aadhaar_doc_path ? `<button type="button" data-docurl="${esc(m.aadhaar_doc_path)}" data-doctitle="${esc(m.shop_name + " - Aadhaar Doc")}" class="rounded-lg bg-sky-500/15 border border-sky-500/35 px-2.5 py-1 text-[9px] font-bold text-sky-300">📄 Aadhaar Doc</button>` : ""}
            ${m.fssai_doc_path ? `<button type="button" data-docurl="${esc(m.fssai_doc_path)}" data-doctitle="${esc(m.shop_name + " - FSSAI / GST Doc")}" class="rounded-lg bg-emerald-500/15 border border-emerald-500/35 px-2.5 py-1 text-[9px] font-bold text-emerald-300">📄 FSSAI / GST</button>` : ""}
          </div>` : ""}
        </div>`;
      }).join("") || `<p class="py-6 text-center text-xs text-slate-500">No ${label.toLowerCase()} partners yet.</p>`
    }</div>`;
  } else if (sub === "billing") {
    body = `<div class="rounded-2xl border ${border} bg-slate-900 p-4 space-y-3 text-xs">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="font-black uppercase ${accent}">${label} Maintenance &amp; Subscription</p>
        <div class="flex gap-1.5"><button type="button" data-mball="${kind}" data-mbval="1" class="rounded-lg bg-emerald-500 px-2.5 py-1 text-[10px] font-black text-slate-950">Show All</button><button type="button" data-mball="${kind}" data-mbval="0" class="rounded-lg bg-red-500/20 border border-red-500/40 px-2.5 py-1 text-[10px] font-black text-red-300">Hide All</button></div>
      </div>
      <div class="grid grid-cols-5 gap-1.5 text-center">
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">SHOW</p><p class="font-mono font-black text-emerald-400">${vis}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">HIDE</p><p class="font-mono font-black text-slate-300">${hid}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">₹99/M</p><p class="font-mono font-black text-sky-400">${subC}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">2%</p><p class="font-mono font-black text-amber-300">${commC}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">DUE</p><p class="font-mono font-black ${accent}">₹${totDue.toFixed(0)}</p></div>
      </div>
    </div>` + merchants.map((m) => {
      const pr = profMap[m.id] || {};
      const pt = pr.plan_type || "commission_2pct";
      const due = Number(pr.maintenance_due_balance || 0);
      const totPaid = st.payments.filter((x) => x.user_id === m.id).reduce((s, x) => s + Number(x.amount_inr || 0), 0);
      return `<div class="rounded-2xl border ${border} bg-slate-900 p-3.5 space-y-2 text-xs">
        <div class="flex justify-between gap-2"><p class="font-black text-white truncate">${esc(m.shop_name)}</p><span class="shrink-0 text-[10px] font-bold text-amber-300">Due ₹${due.toFixed(0)} · Paid ₹${totPaid.toFixed(0)}</span></div>
        <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
          <label class="inline-flex items-center gap-1.5 rounded-lg border ${pr.billing_enabled ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200" : "border-slate-700 bg-slate-950 text-slate-300"} px-2.5 py-1.5 font-bold"><input type="checkbox" data-mshow="${esc(m.id)}" ${pr.billing_enabled ? "checked" : ""} class="accent-emerald-500"/>${pr.billing_enabled ? "Show User ON" : "Show User OFF"}</label>
          <select data-mplan="${esc(m.id)}" class="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-bold text-white"><option value="commission_2pct"${pt !== "subscription_99" ? " selected" : ""}>2% Plan</option><option value="subscription_99"${pt === "subscription_99" ? " selected" : ""}>₹99/mo Sub</option></select>
          <button type="button" data-msub30="${esc(m.id)}" class="rounded-lg bg-sky-500/20 px-2.5 py-1.5 font-black text-sky-300">+30d Sub</button>
          ${due > 0 ? `<button type="button" data-mclrdue="${esc(m.id)}" class="rounded-lg bg-amber-400/20 px-2.5 py-1.5 font-black text-amber-300">Reset ₹0</button>` : ""}
        </div>
      </div>`;
    }).join("");
  } else if (sub === "orders") {
    const lf = isG ? st.groLedgerFilter : st.foodLedgerFilter;
    const lq = (isG ? st.groLedgerQ : st.foodLedgerQ).trim().toLowerCase();
    const isDone = (s: string) => s === "delivered" || s === "completed";
    const isCanc = (s: string) => s === "cancelled";
    const isAct = (s: string) => !isDone(s) && !isCanc(s);
    const filtered = orders.filter((o) => {
      const s = String(o.status || "");
      const pm = String(o.payment_mode || "cod");
      if (lf === "delivered" && !isDone(s)) return false;
      if (lf === "active" && !isAct(s)) return false;
      if (lf === "cancelled" && !isCanc(s)) return false;
      if (lf === "cod" && pm === "online_paid") return false;
      if (lf === "online" && pm !== "online_paid") return false;
      if (!lq) return true;
      const m = merchants.find((x) => x.id === o.merchant_id) || {};
      const c = st.partyProfMap[o.customer_id] || {};
      const r = st.partyProfMap[o.rider_id] || {};
      return `${o.order_code || ""} ${o.id || ""} ${m.shop_name || ""} ${c.full_name || ""} ${c.phone || ""} ${r.full_name || ""} ${r.phone || ""} ${o.payment_utr || ""} ${o.status || ""}`.toLowerCase().includes(lq);
    });
    const grossSum = filtered.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const codSum = filtered.filter((o) => o.payment_mode !== "online_paid" && !isCanc(o.status)).reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const onSum = filtered.filter((o) => o.payment_mode === "online_paid" && !isCanc(o.status)).reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const feeSum = filtered.reduce((s, o) => s + Number(o.delivery_fee || o.customer_delivery_fee || 0), 0);
    let runBal = 0;
    body = `<div class="space-y-2.5 text-xs">
      <div class="rounded-2xl border ${border} bg-slate-900 p-3 space-y-2">
        <div class="flex justify-between items-center"><h3 class="text-xs font-black uppercase ${accent}">📒 ${label} Order Ledger (${filtered.length} / ${orders.length})</h3><span class="font-mono text-[10px] text-slate-400">DB Total: ${totalDbOrd}</span></div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-center">
          <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">GROSS ₹</p><p class="font-mono font-black text-white">₹${grossSum.toFixed(0)}</p></div>
          <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-amber-300">COD ₹</p><p class="font-mono font-black text-amber-300">₹${codSum.toFixed(0)}</p></div>
          <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-emerald-300">ONLINE ₹</p><p class="font-mono font-black text-emerald-400">₹${onSum.toFixed(0)}</p></div>
          <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-sky-300">DELIV FEE</p><p class="font-mono font-black text-sky-400">₹${feeSum.toFixed(0)}</p></div>
        </div>
      </div>
      <input id="${pfx}-lq" value="${esc(lq)}" placeholder="Search Order ID, ${label}, Customer, Rider, UTR..." class="w-full rounded-xl border ${border} bg-slate-900 px-3 py-2 text-xs text-white"/>
      ${renderSubPills([["all","All",orders.length],["delivered","Done"],["active","Active"],["cancelled","Cancelled"],["cod","COD"],["online","Online"]], lf, `${pfx}lf`, btnSolid)}
      <div class="overflow-x-auto rounded-2xl border ${border} bg-slate-900">
        <table class="w-full min-w-[820px] text-left text-[11px]">
          <thead><tr class="border-b border-slate-800 bg-slate-950 text-[9px] uppercase text-slate-400">
            <th class="p-2.5">#</th><th class="p-2.5">Date</th><th class="p-2.5">Order ID</th><th class="p-2.5">${label}</th><th class="p-2.5">Customer</th><th class="p-2.5">Rider</th><th class="p-2.5">Mode / UTR</th><th class="p-2.5">Total</th><th class="p-2.5">Run Total</th><th class="p-2.5">Status</th>
          </tr></thead>
          <tbody class="divide-y divide-slate-800/70">
            ${filtered.map((o, idx) => {
              const m = merchants.find((x) => x.id === o.merchant_id) || {};
              const c = st.partyProfMap[o.customer_id] || {};
              const r = st.partyProfMap[o.rider_id] || {};
              const code = o.order_code || ((isG ? "CRWO" : "CF") + String(o.id || "").slice(0, 6).toUpperCase());
              const tot = Number(o.total_amount || 0);
              if (!isCanc(String(o.status || ""))) runBal += tot;
              const isOn = o.payment_mode === "online_paid";
              const sc = isDone(o.status) ? "bg-emerald-500/20 text-emerald-300" : isCanc(o.status) ? "bg-red-500/20 text-red-300" : "bg-amber-400/20 text-amber-300";
              return `<tr>
                <td class="p-2.5 font-mono text-slate-500">${idx + 1}</td>
                <td class="p-2.5 whitespace-nowrap text-slate-300">${esc(fmtDT(o.created_at))}</td>
                <td class="p-2.5 font-mono font-black ${accent}">${esc(code)}<p class="text-[9px] text-slate-500">Drop OTP: ${esc(o.drop_otp || "—")}</p></td>
                <td class="p-2.5 font-bold text-white">${esc(m.shop_name || label)}</td>
                <td class="p-2.5"><b class="text-white">${esc(c.full_name || "—")}</b><p class="text-[9px] text-slate-400">${esc(c.phone || "")}</p></td>
                <td class="p-2.5"><b class="text-emerald-300">${esc(r.full_name || "—")}</b><p class="text-[9px] text-slate-400">${esc(r.phone || "")}</p></td>
                <td class="p-2.5"><span class="rounded px-1.5 py-0.5 text-[9px] font-black ${isOn ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-400/20 text-amber-300"}">${isOn ? "ONLINE" : "COD"}</span>${o.payment_utr ? `<p class="font-mono text-[9px] text-slate-400">${esc(o.payment_utr)}</p>` : ""}</td>
                <td class="p-2.5 font-mono font-black text-white">₹${tot.toFixed(0)}</td>
                <td class="p-2.5 font-mono font-bold text-amber-300">₹${runBal.toFixed(0)}</td>
                <td class="p-2.5"><span class="rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${sc}">${esc(String(o.status).replace(/_/g, " "))}</span></td>
              </tr>`;
            }).join("") || `<tr><td colspan="10" class="p-8 text-center text-slate-500">No ${label.toLowerCase()} orders match this filter.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
  } else if (sub === "autoscan") {
    const sq = (isG ? st.groScanQ : st.foodScanQ).trim().toLowerCase();
    const sf = isG ? st.groScanFilter : st.foodScanFilter;
    const sm = isG ? st.groScanMercId : st.foodScanMercId;
    const sr = isG ? st.groScanRiderId : st.foodScanRiderId;
    const rows = scan.filter((r: any) => {
      if (sm && r.merchant_id !== sm) return false;
      if (sr && r.rider_id !== sr) return false;
      if (sf === "unpaid" && r.payment_status !== "unpaid") return false;
      if (sf === "paid" && r.payment_status !== "paid") return false;
      if (sf === "ov3" && (r.payment_status !== "unpaid" || Number(r.passed_days || 0) < 3)) return false;
      if (sf === "ov6" && (r.payment_status !== "unpaid" || Number(r.passed_days || 0) < 6)) return false;
      if (!sq) return true;
      return `${r.order_code || ""} ${r.rider_name || ""} ${r.merchant_name || ""}`.toLowerCase().includes(sq);
    });
    const scanRiders = Array.from(new Map(scan.filter((x: any) => x.rider_id).map((x: any) => [x.rider_id, x.rider_name || "Rider"])).entries());
    body = `<div class="space-y-2">
      <input id="${pfx}-sq" value="${esc(sq)}" placeholder="Scan Order ID, rider, or ${label.toLowerCase()}..." class="w-full rounded-xl border ${border} bg-slate-900 px-3 py-2 text-xs text-white"/>
      <div class="grid grid-cols-2 gap-1.5 text-[11px]">
        <select id="${pfx}-sm" class="rounded-xl border border-slate-700 bg-slate-900 px-2 py-2 text-white"><option value="">All ${label} Partners</option>${merchants.map((m) => `<option value="${esc(m.id)}"${sm === m.id ? " selected" : ""}>${esc(m.shop_name)}</option>`).join("")}</select>
        <select id="${pfx}-sr" class="rounded-xl border border-slate-700 bg-slate-900 px-2 py-2 text-white"><option value="">All Riders</option>${scanRiders.map(([id, nm]) => `<option value="${esc(id)}"${sr === id ? " selected" : ""}>${esc(nm)}</option>`).join("")}</select>
      </div>
      ${renderSubPills([["all","All"],["unpaid","Unpaid"],["paid","Paid"],["ov3","3d+"],["ov6","6d+"]], sf, `${pfx}sf`, "bg-sky-400 text-slate-950")}
    </div>` +
      rows.slice(0, 80).map((r: any) => {
        const isU = r.payment_status === "unpaid" && Number(r.remaining_due || 0) > 0;
        const dPassed = Number(r.passed_days || 0);
        return `<div class="rounded-2xl border ${isU ? "border-red-500/45 bg-red-950/15" : "border-emerald-500/35 bg-slate-900"} p-3 text-xs space-y-2">
          <div class="flex justify-between gap-2"><span class="font-mono font-black ${accent}">${esc(r.order_code || String(r.order_id).slice(0, 8))}</span><span class="rounded-full px-2 py-0.5 text-[9px] font-black ${isU ? "bg-red-600 text-white" : "bg-emerald-500/20 text-emerald-300"}">${isU ? `UNPAID · ${dPassed}d` : "PAID ✓"}</span></div>
          <p class="font-bold text-white">${esc(r.merchant_name)} · Rider: ${esc(r.rider_name)}</p>
          <p class="text-[11px] text-slate-300">Net COD: <b class="text-white">₹${Number(r.cod_net_amount || 0).toFixed(0)}</b> · Rem: <b class="${isU ? "text-red-300" : "text-emerald-400"}">₹${Number(r.remaining_due || 0).toFixed(0)}</b></p>
          <div class="flex flex-wrap gap-1.5">
            ${isU ? `<button type="button" data-scanclear="${esc(r.order_id)}" data-scancode="${esc(r.order_code || "")}" class="flex-1 rounded-xl bg-emerald-500 px-3 py-2 text-[10px] font-black text-slate-950">Mark Paid (Company)</button>` : ""}
            ${r.rider_id && dPassed >= 3 && isU ? `<button type="button" data-fablk="${esc(r.rider_id)}" data-facod="1" data-faid="0" class="rounded-xl bg-orange-500/20 border border-orange-500/45 px-2.5 py-2 text-[10px] font-black text-orange-300">Block COD</button>` : ""}
            ${r.rider_id && dPassed >= 6 && isU ? `<button type="button" data-fablk="${esc(r.rider_id)}" data-facod="1" data-faid="1" class="rounded-xl bg-red-600 px-2.5 py-2 text-[10px] font-black text-white">Block ID</button>` : ""}
            ${r.rider_id && !isU ? `<button type="button" data-fablk="${esc(r.rider_id)}" data-facod="0" data-faid="0" class="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-2 text-[10px] font-black text-emerald-300">Unblock Rider</button>` : ""}
          </div>
        </div>`;
      }).join("") + (() => {
        const fl = isG ? st.groFloatLedger : st.foodFloatLedger;
        if (!fl.length) return "";
        return `<div class="rounded-2xl border ${border} bg-slate-900 p-3 space-y-2 mt-2">
          <h4 class="text-[11px] font-black uppercase ${accent}">📒 ${label} COD Floating Cash Ledger (${fl.length})</h4>
          <div class="max-h-64 overflow-y-auto space-y-1.5">
            ${fl.slice(0, 80).map((row: any, i: number) => `<div class="rounded-xl bg-slate-950 p-2.5 text-[10px] space-y-0.5">
              <div class="flex justify-between gap-2"><span class="font-mono font-bold text-white">#${i + 1} · ${esc(row.order_code || String(row.order_id || "").slice(0, 8))}</span><span class="rounded px-1.5 py-0.5 text-[8px] font-black ${String(row.payment_status || row.status) === "paid" ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"}">${esc(String(row.payment_status || row.status || "entry").toUpperCase())}</span></div>
              <p class="text-slate-300">₹${Number(row.amount || row.cod_net_amount || row.remaining_due || 0).toFixed(0)} · ${esc(row.collected_by || row.entry_type || "—")}${row.utr_no ? ` · UTR: ${esc(row.utr_no)}` : ""} · ${esc(fmtDT(row.created_at))}</p>
            </div>`).join("")}
          </div>
        </div>`;
      })();
  } else if (sub === "payout") {
    body = `<form id="adm-copay-form" data-kind="${kind}" class="rounded-2xl border border-emerald-500/45 bg-slate-900 p-4 space-y-2.5 text-xs">
      <h3 class="text-sm font-black text-emerald-300">Weekly Company → ${label} Payout (FIFO Auto-Clear)</h3>
      <select id="apay-merc" required class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"><option value="">Select ${label} Partner *</option>${merchants.map((m) => `<option value="${esc(m.id)}"${st.payMercId === m.id ? " selected" : ""}>${esc(m.shop_name)} (Due ₹${Math.max(0, dueByMerc[m.id] || 0).toFixed(0)})</option>`).join("")}</select>
      <select id="apay-rdr" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"><option value="">All Riders (Company → ${label} Only)</option>${st.owners.map((r) => `<option value="${esc(r.id)}"${st.payRiderId === r.id ? " selected" : ""}>${esc(r.full_name)} (${esc(r.phone || "—")})</option>`).join("")}</select>
      <input id="apay-co" value="${esc(st.payCo)}" placeholder="Company Name (e.g. CRWO)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-bold text-white"/>
      <input id="apay-amt" type="number" min="1" step="0.01" required value="${esc(st.payAmt)}" placeholder="Paid Amount (₹) *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-white"/>
      <input id="apay-utr" required maxlength="12" value="${esc(st.payUtr)}" placeholder="12-digit UTR Number (Auto-detects from proof) *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-white"/>
      <label class="flex cursor-pointer items-center justify-between rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2.5 text-[11px] font-bold text-sky-300"><span class="truncate">${st.payFile ? `✓ ${esc(st.payFile.name)}` : "Upload UPI Screenshot (Auto-OCR)"}</span><input id="apay-file" type="file" accept="image/*" class="hidden"/></label>
      <button type="submit" ${st.payBusy ? "disabled" : ""} class="w-full rounded-xl bg-emerald-500 py-3 font-black text-slate-950 disabled:opacity-50">${st.payBusy ? "Recording..." : "Record Company Payment"}</button>
    </form>`;
  } else {
    body = renderQueryCards(qList, accent);
  }
  return `<div class="space-y-3">${kpis}${pills}${body}</div>`;
}

function renderCareTab(): string {
  const pend = st.supportReps.filter((r) => !r.is_approved && !r.is_blocked);
  const appr = st.supportReps.filter((r) => r.is_approved && !r.is_blocked);
  const blk = st.supportReps.filter((r) => r.is_blocked);
  const dueMap: Record<string, number> = {};
  const clrMap: Record<string, number> = {};
  st.careTickets.forEach((t) => { if (t.representative_id && !t.settled_by_admin) dueMap[t.representative_id] = (dueMap[t.representative_id] || 0) + Number(t.earned_inr || 0); });
  st.careSettlements.forEach((r) => { if (r.payment_status === "confirmed") clrMap[r.representative_id] = (clrMap[r.representative_id] || 0) + Number(r.cleared_amount || r.entered_amount || 0); });
  const totDue = Object.values(dueMap).reduce((a, b) => a + b, 0);
  const totClr = Object.values(clrMap).reduce((a, b) => a + b, 0);
  const selRep = st.supportReps.find((r) => r.id === st.cwRepId) || st.supportReps[0] || null;
  const selDue = selRep ? Number(dueMap[selRep.id] || 0) : 0;
  const selClr = selRep ? Number(clrMap[selRep.id] || 0) : 0;
  const selSets = selRep ? st.careSettlements.filter((x) => x.representative_id === selRep.id) : st.careSettlements;
  const selTks = selRep ? st.careTickets.filter((x) => x.representative_id === selRep.id) : [];

  const walletHtml = `
    <div class="rounded-2xl border border-pink-500/45 bg-slate-900 p-3.5 space-y-3">
      <p class="text-xs font-black uppercase text-pink-300">💰 Floating Cash Wallet &amp; Sheet</p>
      <div class="grid grid-cols-2 gap-2 text-center">
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-red-300">TOTAL FLOATING DUE</p><p class="font-mono text-lg font-black text-red-400">₹${totDue.toFixed(0)}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-emerald-300">TOTAL CLEARED</p><p class="font-mono text-lg font-black text-emerald-400">₹${totClr.toFixed(0)}</p></div>
      </div>
      <form id="acw-form" class="space-y-2 rounded-xl bg-slate-950 p-3">
        <select id="acw-rep" class="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-white">
          ${st.supportReps.map((r) => `<option value="${esc(r.id)}"${selRep && r.id === selRep.id ? " selected" : ""}>${esc(r.full_name)} (Due ₹${Number(dueMap[r.id] || 0).toFixed(0)})</option>`).join("")}
        </select>
        <div class="grid grid-cols-2 gap-2 text-[10px]">
          <div class="rounded-lg bg-slate-900 p-2"><p class="text-slate-400">FLOATING DUE</p><p class="font-mono font-black text-red-400">₹${selDue.toFixed(0)}</p></div>
          <div class="rounded-lg bg-slate-900 p-2"><p class="text-slate-400">CLEARED</p><p class="font-mono font-black text-emerald-400">₹${selClr.toFixed(0)}</p></div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <input id="acw-amt" type="number" min="1" step="0.01" value="${esc(st.cwAmt || (selDue > 0 ? selDue.toFixed(0) : ""))}" placeholder="Entered ₹" class="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 font-mono text-white"/>
          <select class="rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 text-white"><option value="company_manual">Company Manual</option><option disabled>Auto (Soon)</option></select>
        </div>
        <input id="acw-utr" maxlength="12" value="${esc(st.cwUtr)}" placeholder="12-digit UTR Number *" class="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 font-mono text-white"/>
        <label class="flex cursor-pointer items-center justify-between rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-2 text-[10px] font-bold text-sky-300"><span class="truncate">${st.cwFile ? "✓ " + esc(st.cwFile.name) : "Browse Payment Proof Screenshot *"}</span><input id="acw-file" type="file" accept="image/*" class="hidden"/></label>
        <button type="submit" ${st.cwBusy ? "disabled" : ""} class="w-full rounded-xl bg-pink-600 py-2.5 font-black text-white">${st.cwBusy ? "Recording..." : "Pay (Record Pending Confirm)"}</button>
      </form>
      <div class="space-y-1.5">
        <p class="text-[10px] font-black uppercase text-emerald-300">Payment History (${selSets.length})</p>
        ${selSets.map((row, idx) => `<div class="rounded-xl bg-slate-950 p-2.5 space-y-1 text-[10px]">
          <div class="flex justify-between"><b>#${idx + 1} · ₹${Number(row.entered_amount || 0).toFixed(0)}</b><span class="rounded-full px-2 py-0.5 text-[8px] font-black ${row.payment_status === "confirmed" ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-400/20 text-amber-300"}">${row.payment_status === "confirmed" ? "CONFIRMED ✓" : "PENDING"}</span></div>
          <p class="font-mono text-slate-400">UTR: ${esc(row.utr_no)} · ${esc(fmtDT(row.created_at))}</p>
          <div class="flex gap-2">${row.proof_url ? `<a href="${esc(row.proof_url)}" target="_blank" class="text-sky-400 font-bold underline">View Proof ↗</a>` : ""}${row.payment_status !== "confirmed" ? `<button type="button" data-acw-conf="${esc(row.id)}" class="ml-auto rounded-lg bg-emerald-500 px-3 py-1 font-black text-slate-950">Confirm</button>` : ""}</div>
        </div>`).join("") || '<p class="text-center text-slate-500 py-2">No payments yet.</p>'}
      </div>
      <div class="space-y-1">
        <p class="text-[10px] font-black uppercase text-pink-300">Every Ticket History (${selTks.length})</p>
        <div class="max-h-48 overflow-y-auto space-y-1">${selTks.map((tk, i) => `<div class="flex justify-between rounded-lg bg-slate-950 px-2.5 py-1.5 text-[10px]"><span class="truncate">#${i + 1} ${esc(tk.ticket_code)} · ${esc(String(tk.order_type).toUpperCase())}</span><span class="shrink-0 font-mono ${tk.settled_by_admin ? "text-emerald-400" : "text-red-400"}">₹${Number(tk.earned_inr || 0).toFixed(0)} ${tk.settled_by_admin ? "✓" : "•"}</span></div>`).join("") || '<p class="text-center text-slate-500 py-2">No tickets yet.</p>'}</div>
      </div>
    </div>`;
  return `<div class="space-y-3 text-xs">
    <div class="grid grid-cols-3 gap-2 text-center">
      <div class="rounded-2xl border border-amber-400/50 bg-slate-900 p-3"><p class="text-[9px] font-bold text-amber-300">PENDING</p><p class="font-mono text-2xl font-black text-amber-400">${pend.length}</p></div>
      <div class="rounded-2xl border border-emerald-500/45 bg-slate-900 p-3"><p class="text-[9px] font-bold text-emerald-300">APPROVED</p><p class="font-mono text-2xl font-black text-emerald-400">${appr.length}</p></div>
      <div class="rounded-2xl border border-red-500/45 bg-slate-900 p-3"><p class="text-[9px] font-bold text-red-300">REJECTED</p><p class="font-mono text-2xl font-black text-red-400">${blk.length}</p></div>
    </div>
    ${st.supportReps.length === 0 ? '<div class="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-slate-500">No Care Representatives signed up yet.</div>' :
      st.supportReps.map((rep) => {
        const ft = Number(rep.floating_tickets || 0);
        const badge = rep.is_blocked ? '<span class="self-start shrink-0 whitespace-nowrap rounded-full bg-red-600 px-2.5 py-1 text-[9px] font-black leading-none text-white">REJECTED</span>' : rep.is_approved ? '<span class="self-start shrink-0 whitespace-nowrap rounded-full border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-1 text-[9px] font-black leading-none text-emerald-300">APPROVED ✓</span>' : '<span class="self-start shrink-0 whitespace-nowrap rounded-full bg-amber-400 px-2.5 py-1 text-[9px] font-black leading-none text-slate-950">PENDING</span>';
        return `<div class="rounded-2xl border ${!rep.is_approved && !rep.is_blocked ? 'border-amber-400/70' : 'border-pink-500/35'} bg-slate-900 p-3.5 space-y-2">
          <div class="flex items-start justify-between gap-2"><div class="flex items-start gap-2.5 min-w-0">${rep.avatar_url ? `<img src="${esc(rep.avatar_url)}" class="h-11 w-11 shrink-0 rounded-xl object-cover ring-1 ring-pink-400/60"/>` : `<div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-pink-600/30 font-black text-pink-200">${esc(String(rep.full_name || "C").slice(0,2).toUpperCase())}</div>`}<div class="min-w-0"><p class="truncate text-sm font-black text-white">${esc(rep.full_name)} ${rep.is_online ? '<span class="text-emerald-400">●</span>' : ''}</p><p class="text-[10px] text-slate-400">${esc(rep.phone)} · ${esc(rep.email)}</p><p class="text-[10px] text-pink-300">${esc([rep.city, rep.district, rep.state].filter(Boolean).join(", "))}</p><p class="truncate font-mono text-[10px] text-emerald-300">UPI: ${esc(rep.upi_id || "—")}</p><p class="truncate font-mono text-[9px] text-slate-300">A/C: ${esc(rep.bank_account_no || "—")} · IFSC: ${esc(rep.bank_ifsc || "—")}</p><p class="truncate font-mono text-[9px] text-amber-300">PAN: ${esc(rep.pan_number || "—")} · AAD: ${esc(rep.aadhaar_number || "—")}</p></div></div>${badge}</div>
          <div class="flex justify-between text-[11px]"><span>★ ${Number(rep.rating_avg || 5).toFixed(1)} · Float: <b class="${ft >= 100 ? 'text-emerald-400' : 'text-red-400'}">${ft}/100</b></span><span>Earned: <b class="text-emerald-400">₹${Number(rep.earnings_total || 0).toFixed(0)}</b></span></div>
          <div class="grid grid-cols-2 gap-2">
            ${(!rep.is_approved || rep.is_blocked) ? `<button type="button" data-carerev="${esc(rep.id)}|approve" class="rounded-xl bg-emerald-500 py-2 font-black text-slate-950">✓ Approve</button>` : `<span class="flex items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-2 font-black text-emerald-300">Approved ✓</span>`}
            ${!rep.is_blocked ? `<button type="button" data-carerev="${esc(rep.id)}|reject" class="rounded-xl bg-red-600 py-2 font-black text-white">✕ Reject</button>` : `<button type="button" data-carerev="${esc(rep.id)}|unblock" class="rounded-xl bg-sky-500 py-2 font-black text-slate-950">Unblock</button>`}
          </div>
        </div>`;
      }).join("")}
    ${walletHtml}
  </div>`;
}

function renderOthersTab(): string {
  const genQ = st.queries.filter((q) => qCat(q) === "general");
  const pays = st.payments.filter((p) => st.payFilter === "all" || p.purpose === st.payFilter);
  const totalPay = pays.reduce((s, p) => s + Number(p.amount_inr || 0), 0);
  const cfgMap = getAppConfigMap();
  const curTickerVal = st.tickerEditLang === "all"
    ? (st.tickerSetting?.ticker_message || "")
    : (st.tickerSetting?.ticker_i18n?.[st.tickerEditLang] || "");
  const openQAll = st.queries.filter((q) => q.status !== "replied" && q.status !== "closed").length;

  return `<div class="space-y-4 text-xs">
    <!-- Master Record Tally (Admin APK ↔ Web ↔ DB) -->
    <section class="rounded-2xl border border-zinc-500/50 bg-slate-900 p-4 space-y-2.5">
      <div class="flex items-center justify-between"><h3 class="text-xs font-black uppercase text-white">📊 Master Record Tally (Live DB Sync)</h3><span class="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[9px] font-black text-emerald-300">MATCHED</span></div>
      <div class="grid grid-cols-3 sm:grid-cols-4 gap-1.5 text-center text-[10px]">
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">RIDERS</p><p class="font-mono text-base font-black text-emerald-400">${st.owners.length}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">CUSTOMERS</p><p class="font-mono text-base font-black text-sky-400">${st.custCount}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">PEND. KYC</p><p class="font-mono text-base font-black text-amber-400">${st.kycs.filter((k) => k.kyc_status === "pending").length}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">RIDES</p><p class="font-mono text-base font-black text-white">${st.rideTotalCount}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">PARCELS</p><p class="font-mono text-base font-black text-amber-300">${st.parcelTotalCount}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">FOOD ORD.</p><p class="font-mono text-base font-black text-amber-400">${st.foodOrderTotalCount}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">KIRANA ORD.</p><p class="font-mono text-base font-black text-red-400">${st.groOrderTotalCount}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">RESTAURANTS</p><p class="font-mono text-base font-black text-amber-300">${st.foodMerchants.length}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">KIRANA STORES</p><p class="font-mono text-base font-black text-red-300">${st.groMerchants.length}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">CARE REPS</p><p class="font-mono text-base font-black text-pink-300">${st.supportReps.length}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">OPEN QUERIES</p><p class="font-mono text-base font-black text-red-400">${openQAll}</p></div>
        <div class="rounded-xl bg-slate-950 p-2"><p class="text-[8px] text-slate-400">PAYMENTS</p><p class="font-mono text-base font-black text-emerald-400">${st.payments.length}</p></div>
      </div>
    </section>

    <!-- Print Poster Studio (A4 Super-HD • Auto-Sync QR) -->
    <section class="rounded-2xl border border-emerald-500/40 bg-slate-900 p-4 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h3 class="text-xs font-black uppercase text-emerald-300">🖨️ Print Poster Studio (A4 Super-HD • QR Auto-Sync)</h3>
          <p class="text-[10px] text-slate-400">Auto-updates QR codes from latest APK release.</p>
        </div>
        <button id="btn-poster-open" type="button" class="shrink-0 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-3 py-1.5 text-[10px] font-black text-emerald-300">Studio ↗</button>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input id="poster-city" value="${esc(st.posterCity)}" placeholder="City / Area" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"/>
        <input id="poster-phone" value="${esc(st.posterPhone)}" placeholder="Helpline / WhatsApp" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"/>
      </div>
      <div class="grid grid-cols-3 gap-1.5">
        <button id="btn-print-rider" type="button" class="rounded-xl bg-emerald-500 py-2 text-[10px] font-black text-slate-950">🖨️ Rider PDF</button>
        <button id="btn-print-cust" type="button" class="rounded-xl bg-sky-400 py-2 text-[10px] font-black text-slate-950">🖨️ User PDF</button>
        <button id="btn-print-both" type="button" class="rounded-xl border border-emerald-500/40 bg-slate-950 py-2 text-[10px] font-black text-emerald-300">🖨️ Both PDF</button>
      </div>
    </section>

    <!-- App Version & Force Update Control -->
    <section class="rounded-2xl border border-sky-500/40 bg-slate-900 p-4 space-y-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-xs font-black uppercase text-sky-300">🚀 App Version &amp; Force Update Control</h3>
          <p class="text-[10px] text-slate-400">Live sync from GitHub version.json or push directly to app_config.</p>
        </div>
        <button id="btn-sync-gh-ver" type="button" class="rounded-xl bg-emerald-500 px-3 py-1.5 text-[10px] font-black text-slate-950">🔄 Sync GitHub</button>
      </div>
      <div class="grid gap-2 sm:grid-cols-2">
        ${APP_RELEASE_DEFAULTS.map((ap) => {
          const live = cfgMap[ap.k] || {};
          const lat = live.latest_version || ap.ver;
          const minV = live.min_supported_version || lat;
          const url = live.apk_url || ap.url;
          const frc = live.force_update !== false;
          return `<div class="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
            <div class="flex justify-between items-center"><p class="font-black text-white">${ap.lbl}</p><span class="text-[9px] font-mono text-emerald-300">${esc(String(live.update_type || "ota").toUpperCase())}</span></div>
            <div class="grid grid-cols-2 gap-1.5">
              <input id="av-lat-${ap.k}" value="${esc(lat)}" placeholder="Latest" class="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-white"/>
              <input id="av-min-${ap.k}" value="${esc(minV)}" placeholder="Min Sup." class="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-white"/>
            </div>
            <input id="av-url-${ap.k}" value="${esc(url)}" placeholder="APK URL" class="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-[10px] text-slate-300"/>
            <div class="flex items-center justify-between gap-2">
              <label class="flex items-center gap-1.5 text-[10px] text-slate-300"><input id="av-frc-${ap.k}" type="checkbox" ${frc ? "checked" : ""} class="accent-emerald-500"/>Force</label>
              <button data-pushver="${ap.k}" type="button" class="rounded-lg bg-sky-400 px-3 py-1.5 text-[10px] font-black text-slate-950">Push ${ap.k.toUpperCase()}</button>
            </div>
          </div>`;
        }).join("")}
      </div>
    </section>

    <!-- Moving Notification Ticker (site_settings) -->
    <section class="rounded-2xl border border-amber-500/40 bg-slate-900 p-4 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-xs font-black uppercase text-amber-300">📢 Moving Notice Ticker (site_settings)</h3>
        <span class="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[9px] font-bold text-emerald-300">${st.tickerSetting ? "Custom Active" : "Default Active"}</span>
      </div>
      <div class="flex flex-col sm:flex-row gap-2">
        <select id="ticker-lang" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white sm:w-40">
          ${LANG_OPTS.map(([c, l]) => `<option value="${c}"${st.tickerEditLang === c ? " selected" : ""}>${esc(l)}</option>`).join("")}
        </select>
        <input id="ticker-inp" value="${esc(curTickerVal)}" placeholder="Enter moving announcement..." class="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"/>
      </div>
      <div class="flex gap-2">
        <button id="btn-ticker-save" type="button" class="flex-1 rounded-xl bg-emerald-500 py-2 font-black text-slate-950">Publish Live Notice</button>
        <button id="btn-ticker-del" type="button" class="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 font-bold text-red-300">Restore Default</button>
      </div>
    </section>

    <!-- Verified Online Payments Ledger -->
    <section class="rounded-2xl border border-sky-500/35 bg-slate-900 p-4 space-y-2.5">
      <div class="flex justify-between items-center"><h3 class="text-xs font-black uppercase text-sky-300">💳 Verified Online Payments Ledger (${pays.length} · ₹${totalPay.toFixed(0)})</h3></div>
      ${renderSubPills([["all","All"],["donation","Donate"],["subscription_99","Sub ₹99"],["commission_clearance","2%"],["food_floating_cash","Float"]], st.payFilter, "pfilt", "bg-sky-400 text-slate-950")}
      <div class="max-h-64 overflow-y-auto space-y-1.5">${pays.slice(0, 60).map((p) => {
        const cap = st.partyProfMap[p.user_id] || {};
        return `<div class="flex justify-between gap-2 rounded-xl bg-slate-950 px-3 py-2">
          <div class="min-w-0">
            <p class="truncate font-bold text-white">${esc(cap.full_name || String(p.user_id || "").slice(0, 8))} · <span class="text-emerald-300">${esc(p.display_label || p.purpose)}</span></p>
            <p class="font-mono text-[9px] text-slate-400">${esc(p.razorpay_payment_id || p.payment_id || "—")} · ${esc(fmtDT(p.paid_at))}</p>
          </div>
          <b class="shrink-0 font-mono text-emerald-400">₹${Number(p.amount_inr || 0).toFixed(0)}</b>
        </div>`;
      }).join("") || `<p class="py-4 text-center text-slate-500">No verified payments yet.</p>`}</div>
    </section>

    <section class="space-y-2">
      <h3 class="text-xs font-black uppercase text-slate-300">General Support Queries (${genQ.length})</h3>
      ${renderQueryCards(genQ, "text-sky-300")}
    </section>

    <button id="adm-signout-2" type="button" class="w-full rounded-2xl border border-red-500/45 bg-red-950/35 py-3 text-xs font-black text-red-300">Sign Out of CRWO Admin</button>
  </div>`;
}

function render() {
  const root = document.getElementById("app");
  if (!root) return;
  if (!st.ready) {
    root.innerHTML = `<div class="min-h-screen flex items-center justify-center bg-black text-center p-6"><div class="space-y-3"><img src="./crwo-admin-logo.png" class="mx-auto h-20 w-20 rounded-2xl object-contain animate-pulse"/><p class="text-xs font-bold text-zinc-200">Loading CRWO Admin...</p></div></div>`;
    return;
  }
  if (!st.user || !st.profile || st.profile.role !== "admin") {
    root.innerHTML = renderLogin() + `<div id="adm-toast" class="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9999] rounded-xl bg-slate-900 border border-amber-400/50 px-4 py-2 text-xs font-bold text-white shadow-2xl ${st.toastMsg ? "" : "hidden"}">${esc(st.toastMsg)}</div>`;
    bindLogin();
    return;
  }

  let body = "";
  if (st.tab === "ride_parcel") body = renderRideParcelTab();
  else if (st.tab === "food") body = renderCommerceTab("food");
  else if (st.tab === "kirana") body = renderCommerceTab("grocery");
  else if (st.tab === "care") body = renderCareTab();
  else body = renderOthersTab();

  const lastT = st.lastSync ? new Date(st.lastSync).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : "—";
  const pendKyc = st.kycs.filter((k) => k.kyc_status === "pending").length;
  const pendCare = st.supportReps.filter((r) => !r.is_approved && !r.is_blocked).length;
  const pendFoodQ = st.queries.filter((q) => qCat(q) === "food" && q.status !== "replied" && q.status !== "closed").length;
  const pendGroQ = st.queries.filter((q) => qCat(q) === "grocery" && q.status !== "replied" && q.status !== "closed").length;
  const pendGenQ = st.queries.filter((q) => qCat(q) === "general" && q.status !== "replied" && q.status !== "closed").length;

  root.innerHTML = `
    <div class="min-h-screen bg-black text-white pb-24">
      <header class="sticky top-0 z-40 border-b border-zinc-800 bg-black/95 backdrop-blur-md px-3 py-2.5" style="padding-top:max(10px,env(safe-area-inset-top,10px))">
        <div class="mx-auto flex max-w-4xl items-center justify-between gap-2">
          <div class="flex min-w-0 items-center gap-2">
            <img src="./crwo-admin-logo.png" alt="CRWO Admin" class="h-9 w-9 shrink-0 rounded-xl object-contain ring-1 ring-zinc-400/80"/>
            <div class="min-w-0">
              <p class="truncate text-sm font-black leading-tight text-white">CRWO Admin</p>
              <p class="truncate text-[9px] font-bold text-emerald-400">● Live · Sync ${esc(lastT)}</p>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            ${renderCrwoLangSelectHtml()}
            <button id="adm-theme" type="button" class="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs">${st.theme === "dark" ? "☀️" : "🌙"}</button>
            <button id="adm-refresh" type="button" class="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-black text-emerald-300">↻</button>
          </div>
        </div>
      </header>

      <main class="mx-auto max-w-4xl px-3 py-3 space-y-3">${body}</main>

      <nav class="fixed bottom-0 inset-x-0 z-40 border-t border-zinc-800 bg-black/95 backdrop-blur-md px-2 pt-1.5" style="padding-bottom:max(8px,env(safe-area-inset-bottom,8px))">
        <div class="mx-auto grid max-w-4xl grid-cols-5 gap-1">
          ${([
            ["ride_parcel", "🏍️", "Bike", pendKyc],
            ["food", "🍔", "Food", pendFoodQ],
            ["kirana", "🛒", "Kirana", pendGroQ],
            ["care", "🎧", "Care", pendCare],
            ["others", "⚙️", "Others", pendGenQ],
          ] as Array<[MainTab, string, string, number]>).map(([id, ic, lbl, badge]) =>
            `<button type="button" data-mtab="${id}" class="relative flex flex-col items-center justify-center rounded-2xl py-2 text-[9px] font-black transition ${st.tab === id ? (id === "kirana" ? "bg-red-600/25 border border-red-500/60 text-red-300" : id === "food" ? "bg-amber-400/20 border border-amber-400/60 text-amber-300" : id === "care" ? "bg-pink-600/30 border border-pink-400 text-pink-200" : "crwo-adm-tab-active bg-zinc-900 border border-zinc-300 text-white shadow") : "text-zinc-400"}">
              <span class="text-base leading-none">${ic}</span><span class="mt-1 truncate">${lbl}</span>
              ${badge > 0 ? `<span class="absolute right-2 top-1 rounded-full bg-amber-400 px-1.5 text-[8px] font-black text-slate-950">${badge}</span>` : ""}
            </button>`
          ).join("")}
        </div>
      </nav>

      ${st.docModal ? `<div class="fixed inset-0 z-[9998] flex items-center justify-center bg-slate-950/92 p-4 backdrop-blur-md">
        <div class="w-full max-w-md rounded-3xl border border-emerald-500/40 bg-slate-900 p-4 space-y-3">
          <div class="flex justify-between items-center"><p class="text-sm font-black text-white">${esc(st.docModal.title)}</p><button id="adm-doc-x" type="button" class="rounded-xl border border-slate-700 px-3 py-1 text-xs font-bold text-slate-300">Close</button></div>
          ${st.docModal.isPdf ? `<iframe src="${esc(st.docModal.url)}" class="h-[60vh] w-full rounded-2xl bg-white"></iframe>` : `<img src="${esc(st.docModal.url)}" class="max-h-[65vh] w-full rounded-2xl object-contain bg-slate-950"/>`}
          <a href="${esc(st.docModal.url)}" target="_blank" rel="noopener" class="block w-full rounded-xl bg-sky-500 py-2.5 text-center text-xs font-black text-slate-950">Open Full File ↗</a>
        </div>
      </div>` : ""}

      <div id="adm-toast" class="fixed bottom-20 left-1/2 -translate-x-1/2 z-[9999] max-w-[92vw] rounded-xl border border-amber-400/50 bg-slate-900 px-4 py-2 text-center text-xs font-bold text-white shadow-2xl ${st.toastMsg ? "" : "hidden"}">${esc(st.toastMsg)}</div>
    </div>`;

  bindApp();
}

function bindLogin() {
  document.getElementById("adm-login-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const em = (document.getElementById("adm-em") as HTMLInputElement).value.trim();
    const pw = (document.getElementById("adm-pw") as HTMLInputElement).value;
    st.busy = true; st.err = ""; render();
    try {
      const res = await sb.auth.signInWithPassword({ email: em, password: pw });
      if (res.error || !res.data.user) throw new Error(res.error?.message || "Invalid credentials");
      const pr = await sb.from("profiles").select("*").eq("id", res.data.user.id).maybeSingle();
      if (!pr.data || pr.data.role !== "admin") {
        await sb.auth.signOut();
        throw new Error("Access denied: this account is not an Admin.");
      }
      st.user = res.data.user; st.profile = pr.data;
      await loadAllData(); ensureRealtime();
    } catch (err: any) { st.err = err?.message || "Login failed"; }
    finally { st.busy = false; render(); }
  });
}

function openPosterUrl(mode: string) {
  const city = encodeURIComponent(st.posterCity || "India");
  const phone = encodeURIComponent(st.posterPhone || "ride.crwo.in");
  const url = `${POSTER_STUDIO_BASE}?city=${city}&phone=${phone}${mode ? `&print=${mode}` : ""}`;
  window.open(url, "_blank", "noopener,noreferrer");
}

function bindApp() {
  document.getElementById("sel-lang")?.addEventListener("change", (e) => { setCrwoLanguage((e.target as HTMLSelectElement).value); });
  document.getElementById("adm-theme")?.addEventListener("click", () => { st.theme = st.theme === "dark" ? "light" : "dark"; applyTheme(); render(); });
  document.getElementById("adm-refresh")?.addEventListener("click", async () => { await loadAllData(); toast("Refreshed ✓"); render(); });
  document.getElementById("adm-signout-2")?.addEventListener("click", async () => {
    await sb.auth.signOut();
    st.user = null; st.profile = null;
    try { localStorage.removeItem(CACHE_KEY); } catch {}
    if (rtCh) { try { sb.removeChannel(rtCh); } catch {} rtCh = null; }
    render();
  });
  document.getElementById("adm-doc-x")?.addEventListener("click", () => { st.docModal = null; render(); });

  document.querySelectorAll<HTMLElement>("[data-mtab]").forEach((b) => { b.onclick = () => { st.tab = b.dataset.mtab as MainTab; localStorage.setItem("crwo_admin_tab", st.tab); render(); }; });
  document.querySelectorAll<HTMLElement>("[data-rpsub]").forEach((b) => { b.onclick = () => { st.rpSub = b.dataset.rpsub as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-kyctab]").forEach((b) => { b.onclick = () => { st.kycTab = b.dataset.kyctab as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-rplf]").forEach((b) => { b.onclick = () => { st.rpLedgerFilter = b.dataset.rplf as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-rpqsub]").forEach((b) => { b.onclick = () => { st.querySubRp = b.dataset.rpqsub as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-fksub]").forEach((b) => { b.onclick = () => { st.foodSub = b.dataset.fksub as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-gksub]").forEach((b) => { b.onclick = () => { st.groSub = b.dataset.gksub as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-fklf]").forEach((b) => { b.onclick = () => { st.foodLedgerFilter = b.dataset.fklf as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-gklf]").forEach((b) => { b.onclick = () => { st.groLedgerFilter = b.dataset.gklf as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-fksf]").forEach((b) => { b.onclick = () => { st.foodScanFilter = b.dataset.fksf || "all"; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-gksf]").forEach((b) => { b.onclick = () => { st.groScanFilter = b.dataset.gksf || "all"; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-pfilt]").forEach((b) => { b.onclick = () => { st.payFilter = b.dataset.pfilt || "all"; render(); }; });

  const refocusEnd = (id: string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) { el.focus(); const len = el.value.length; try { el.setSelectionRange(len, len); } catch {} }
  };
  document.getElementById("adm-rq")?.addEventListener("input", (e) => { st.riderQ = (e.target as HTMLInputElement).value; render(); refocusEnd("adm-rq"); });
  document.getElementById("adm-rst")?.addEventListener("change", (e) => { st.riderState = (e.target as HTMLSelectElement).value; st.riderCity = "all"; render(); });
  document.getElementById("adm-rct")?.addEventListener("change", (e) => { st.riderCity = (e.target as HTMLSelectElement).value; render(); });
  document.getElementById("adm-rs")?.addEventListener("change", (e) => { st.riderStatus = (e.target as HTMLSelectElement).value; render(); });
  document.getElementById("rp-led-q")?.addEventListener("input", (e) => { st.rpLedgerQ = (e.target as HTMLInputElement).value; render(); refocusEnd("rp-led-q"); });
  document.getElementById("fk-lq")?.addEventListener("input", (e) => { st.foodLedgerQ = (e.target as HTMLInputElement).value; render(); refocusEnd("fk-lq"); });
  document.getElementById("gk-lq")?.addEventListener("input", (e) => { st.groLedgerQ = (e.target as HTMLInputElement).value; render(); refocusEnd("gk-lq"); });
  document.getElementById("fk-sq")?.addEventListener("input", (e) => { st.foodScanQ = (e.target as HTMLInputElement).value; render(); refocusEnd("fk-sq"); });
  document.getElementById("gk-sq")?.addEventListener("input", (e) => { st.groScanQ = (e.target as HTMLInputElement).value; render(); refocusEnd("gk-sq"); });
  document.getElementById("fk-sm")?.addEventListener("change", (e) => { st.foodScanMercId = (e.target as HTMLSelectElement).value; render(); });
  document.getElementById("fk-sr")?.addEventListener("change", (e) => { st.foodScanRiderId = (e.target as HTMLSelectElement).value; render(); });
  document.getElementById("gk-sm")?.addEventListener("change", (e) => { st.groScanMercId = (e.target as HTMLSelectElement).value; render(); });
  document.getElementById("gk-sr")?.addEventListener("change", (e) => { st.groScanRiderId = (e.target as HTMLSelectElement).value; render(); });

  document.querySelectorAll<HTMLElement>("[data-docurl]").forEach((b) => { b.onclick = () => { st.docModal = { title: b.dataset.doctitle || "Document", url: b.dataset.docurl || "" }; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-kdoc]").forEach((b) => {
    b.onclick = async () => {
      const p = b.dataset.kdoc || "";
      let sg = await sb.storage.from("kyc-docs").createSignedUrl(p, 300);
      if (sg.error || !sg.data?.signedUrl) {
        sg = await sb.storage.from("rider-kyc").createSignedUrl(p, 300);
      }
      if (sg.data?.signedUrl) {
        st.docModal = { title: b.dataset.doctitle || "KYC Doc", url: sg.data.signedUrl, isPdf: p.toLowerCase().endsWith(".pdf") };
        render();
      } else toast("Document unavailable.");
    };
  });
  document.querySelectorAll<HTMLElement>("[data-kapp]").forEach((b) => {
    b.onclick = async () => {
      const now = new Date().toISOString();
      await sb.from("rider_kyc").update({ kyc_status: "approved", rejection_reason: null, reviewed_at: now, updated_at: now }).eq("id", b.dataset.kycid || "");
      await sb.from("profiles").update({ is_verified: true }).eq("id", b.dataset.kapp || "");
      toast("Rider KYC approved ✓"); await loadAllData(); render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-krej]").forEach((b) => {
    b.onclick = async () => {
      const rs = prompt("Rejection reason:", "Unclear documents"); if (!rs) return;
      const now = new Date().toISOString();
      await sb.from("rider_kyc").update({ kyc_status: "rejected", rejection_reason: rs, reviewed_at: now, updated_at: now }).eq("id", b.dataset.krej || "");
      if (b.dataset.krejrider) await sb.from("profiles").update({ is_verified: false, is_online: false }).eq("id", b.dataset.krejrider);
      toast("KYC rejected."); await loadAllData(); render();
    };
  });
  document.querySelectorAll<HTMLInputElement>("[data-togbill]").forEach((chk) => {
    chk.onchange = async () => { await sb.from("profiles").update({ billing_enabled: chk.checked }).eq("id", chk.dataset.togbill || ""); toast(chk.checked ? "Support Access SHOWN ✓" : "Support Access HIDDEN"); await loadAllData(); render(); };
  });
  document.querySelectorAll<HTMLElement>("[data-togown]").forEach((b) => {
    b.onclick = async () => { const nxt = b.dataset.cur !== "1"; await sb.from("profiles").update({ is_verified: nxt }).eq("id", b.dataset.togown || ""); toast(nxt ? "Rider approved ✓" : "Rider blocked."); await loadAllData(); render(); };
  });

  // Merchant approve + billing controls
  document.querySelectorAll<HTMLElement>("[data-mappr]").forEach((b) => {
    b.onclick = async () => {
      const nxt = b.dataset.mcur !== "1";
      const upd: Record<string, unknown> = { is_approved: nxt };
      if (!nxt) upd.is_online = false;
      await sb.from("merchants").update(upd).eq("id", b.dataset.mappr || "");
      toast(nxt ? "Partner approved ✓" : "Partner blocked.");
      await loadAllData(); render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-mball]").forEach((b) => {
    b.onclick = async () => {
      const arr = b.dataset.mball === "grocery" ? st.groMerchants : st.foodMerchants;
      const ids = arr.map((m) => m.id); if (!ids.length) return;
      await sb.from("profiles").update({ billing_enabled: b.dataset.mbval === "1" }).in("id", ids);
      toast("Updated all partners ✓"); await loadAllData(); render();
    };
  });
  document.querySelectorAll<HTMLInputElement>("[data-mshow]").forEach((chk) => {
    chk.onchange = async () => { await sb.from("profiles").update({ billing_enabled: chk.checked }).eq("id", chk.dataset.mshow || ""); toast(chk.checked ? "Show User ON ✓" : "Show User OFF"); await loadAllData(); render(); };
  });
  document.querySelectorAll<HTMLSelectElement>("[data-mplan]").forEach((sel) => {
    sel.onchange = async () => { await sb.from("profiles").update({ plan_type: sel.value }).eq("id", sel.dataset.mplan || ""); toast("Plan updated ✓"); await loadAllData(); render(); };
  });
  document.querySelectorAll<HTMLElement>("[data-msub30]").forEach((b) => {
    b.onclick = async () => { await sb.from("profiles").update({ plan_type: "subscription_99", subscription_expires_at: new Date(Date.now() + 30 * 86400000).toISOString(), billing_enabled: true }).eq("id", b.dataset.msub30 || ""); toast("₹99/mo activated for 30 days ✓"); await loadAllData(); render(); };
  });
  document.querySelectorAll<HTMLElement>("[data-mclrdue]").forEach((b) => {
    b.onclick = async () => { if (!confirm("Reset maintenance due to ₹0?")) return; await sb.from("profiles").update({ maintenance_due_balance: 0 }).eq("id", b.dataset.mclrdue || ""); toast("Due reset to ₹0 ✓"); await loadAllData(); render(); };
  });

  // Food & Kirana Rules
  document.getElementById("fk-rules-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await sb.from("food_settings").upsert({ id: "default", floating_cash_limit: Number((document.getElementById("fk-r-lim") as HTMLInputElement).value) || 500, cod_deadline_days: Number((document.getElementById("fk-r-dy") as HTMLInputElement).value) || 3, pickup_per_km: Number((document.getElementById("fk-r-pk") as HTMLInputElement).value) || 5, drop_per_km: Number((document.getElementById("fk-r-dr") as HTMLInputElement).value) || 10, updated_at: new Date().toISOString() });
    toast("Food rules saved ✓"); await loadAllData(); render();
  });
  document.getElementById("gk-rules-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await sb.from("grocery_settings").upsert({ id: "default", floating_cash_limit: Number((document.getElementById("gk-r-lim") as HTMLInputElement).value) || 500, cod_deadline_days: Number((document.getElementById("gk-r-dy") as HTMLInputElement).value) || 3, pickup_per_km: Number((document.getElementById("gk-r-pk") as HTMLInputElement).value) || 5, drop_per_km: Number((document.getElementById("gk-r-dr") as HTMLInputElement).value) || 10, base_delivery_fee: Number((document.getElementById("gk-r-base") as HTMLInputElement).value) || 15, min_delivery_fee: Number((document.getElementById("gk-r-min") as HTMLInputElement).value) || 25, max_radius_km: Number((document.getElementById("gk-r-rad") as HTMLInputElement).value) || 10, updated_at: new Date().toISOString() });
    toast("Kirana rules saved ✓"); await loadAllData(); render();
  });

  // Autoscan Clear Paid & Rider Block
  document.querySelectorAll<HTMLElement>("[data-scanclear]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm(`Mark ${b.dataset.scancode || "order"} PAID via Company?`)) return;
      const r = await sb.rpc("merchant_confirm_cod_settlement", { p_order_id: b.dataset.scanclear, p_collected_by: "company", p_utr_no: "ADMIN COMPANY CLEAR" });
      if (r.error) toast(r.error.message); else { toast("Marked PAID ✓"); await loadAllData(); render(); }
    };
  });
  document.querySelectorAll<HTMLElement>("[data-fablk]").forEach((b) => {
    b.onclick = async () => {
      const codB = b.dataset.facod === "1";
      const idB = b.dataset.faid === "1";
      const r = await sb.rpc("admin_set_rider_food_block", {
        p_rider_id: b.dataset.fablk,
        p_cod_blocked: codB,
        p_id_blocked: idB,
        p_reason: idB ? "ID blocked due to unpaid COD floating cash (6+ days overdue)" : codB ? "COD blocked until overdue floating cash (3+ days) cleared" : null,
      });
      if (r.error) toast(r.error.message);
      else { toast(idB ? "Rider ID BLOCKED" : codB ? "COD BLOCKED" : "Rider Unblocked ✓"); await loadAllData(); render(); }
    };
  });

  // Company Payout Form + Auto UTR OCR
  document.getElementById("apay-merc")?.addEventListener("change", (e) => { st.payMercId = (e.target as HTMLSelectElement).value; });
  document.getElementById("apay-rdr")?.addEventListener("change", (e) => { st.payRiderId = (e.target as HTMLSelectElement).value; });
  document.getElementById("apay-co")?.addEventListener("input", (e) => { st.payCo = (e.target as HTMLInputElement).value; });
  document.getElementById("apay-amt")?.addEventListener("input", (e) => { st.payAmt = (e.target as HTMLInputElement).value; });
  document.getElementById("apay-utr")?.addEventListener("input", (e) => { st.payUtr = (e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 12); (e.target as HTMLInputElement).value = st.payUtr; });
  document.getElementById("apay-file")?.addEventListener("change", async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0] || null;
    st.payFile = f;
    render();
    if (f && !st.payUtr) {
      toast("Scanning screenshot for 12-digit UTR...");
      const utr = await autoDetectUtr12(f);
      if (utr) { st.payUtr = utr; toast(`UTR detected: ${utr} ✓`); render(); }
    }
  });
  document.getElementById("adm-copay-form")?.addEventListener("submit", async (e) => {
    e.preventDefault(); if (st.payBusy) return;
    if (!st.payMercId || !Number(st.payAmt) || !/^\d{12}$/.test(st.payUtr)) { toast("Select partner, amount & exact 12-digit UTR."); return; }
    st.payBusy = true; render();
    try {
      let proofUrl: string | null = null;
      if (st.payFile) {
        const pth = `admin-payouts/${st.payMercId}-${Date.now()}.jpg`;
        const up = await sb.storage.from("food-images").upload(pth, st.payFile, { upsert: true });
        if (!up.error) proofUrl = sb.storage.from("food-images").getPublicUrl(pth).data.publicUrl;
      }
      const res = await sb.rpc("admin_record_company_merchant_payment", {
        p_merchant_id: st.payMercId,
        p_amount: Number(st.payAmt),
        p_utr_no: st.payUtr,
        p_proof_url: proofUrl,
        p_rider_id: st.payRiderId || null,
        p_company_name: (st.payCo || "CRWO").trim(),
      });
      if (res.error) throw res.error;
      st.payAmt = ""; st.payUtr = ""; st.payFile = null; toast("Company payout recorded ✓"); await loadAllData();
    } catch (err: any) { toast(err?.message || "Payout failed"); }
    finally { st.payBusy = false; render(); }
  });

  // Rate card saves (FIXED: uses public.rate_cards via upsert!)
  document.querySelectorAll<HTMLFormElement>("[data-rfsave]").forEach((frm) => {
    frm.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(frm);
      const veh = frm.dataset.rfsave || "";
      const res = await sb.from("rate_cards").upsert(
        {
          vehicle_type: veh,
          base_fare: Number(fd.get("base")),
          per_km_rate: Number(fd.get("perkm")),
          min_fare: Number(fd.get("minf")),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "vehicle_type" }
      );
      if (res.error) toast(res.error.message);
      else { toast(`✓ ${veh.toUpperCase()} ride fare saved!`); await loadAllData(); render(); }
    };
  });
  document.querySelectorAll<HTMLFormElement>("[data-pfsave]").forEach((frm) => {
    frm.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(frm);
      const veh = frm.dataset.pfsave || "";
      const res = await sb.from("parcel_rate_cards").upsert({
        vehicle_type: veh,
        base_fare: Number(fd.get("base")),
        per_km_rate: Number(fd.get("perkm")),
        per_kg_rate: Number(fd.get("perkg")),
        min_fare: Number(fd.get("minf")),
        updated_at: new Date().toISOString(),
      });
      if (res.error) toast(res.error.message);
      else { toast(`✓ Parcel ${veh.toUpperCase()} rate saved!`); await loadAllData(); render(); }
    };
  });

  // Poster Studio
  document.getElementById("poster-city")?.addEventListener("input", (e) => { st.posterCity = (e.target as HTMLInputElement).value; localStorage.setItem("crwo_admin_poster_city", st.posterCity); });
  document.getElementById("poster-phone")?.addEventListener("input", (e) => { st.posterPhone = (e.target as HTMLInputElement).value; localStorage.setItem("crwo_admin_poster_phone", st.posterPhone); });
  document.getElementById("btn-poster-open")?.addEventListener("click", () => openPosterUrl(""));
  document.getElementById("btn-print-rider")?.addEventListener("click", () => openPosterUrl("rider"));
  document.getElementById("btn-print-cust")?.addEventListener("click", () => openPosterUrl("customer"));
  document.getElementById("btn-print-both")?.addEventListener("click", () => openPosterUrl("both"));

  // App Version Push & GitHub Sync
  document.getElementById("btn-sync-gh-ver")?.addEventListener("click", async () => {
    toast("Syncing all apps from GitHub version.json...");
    try {
      const r = await fetch(`${VERSION_MANIFEST_URL}?t=${Date.now()}`, { cache: "no-store" });
      if (!r.ok) throw new Error("Failed to fetch version.json");
      const data = await r.json();
      const keys = Object.keys(data || {});
      for (const ak of keys) {
        const info = data[ak];
        if (!info?.latestVersion) continue;
        await sb.from("app_config").upsert({
          app_key: ak,
          latest_version: String(info.latestVersion),
          min_supported_version: String(info.minSupportedVersion || info.latestVersion),
          force_update: Boolean(info.forceUpdate),
          apk_url: String(info.apkUrl || ""),
          notes: String(info.notes || `CRWO ${ak.toUpperCase()} v${info.latestVersion}`),
        });
      }
      toast(`Synced ${keys.join(", ")} ✓`);
      await loadAllData(); render();
    } catch (e: any) { toast(e?.message || "Sync failed"); }
  });
  document.querySelectorAll<HTMLElement>("[data-pushver]").forEach((b) => {
    b.onclick = async () => {
      const k = b.dataset.pushver || "";
      const lat = ((document.getElementById(`av-lat-${k}`) as HTMLInputElement)?.value || "").trim();
      const minV = ((document.getElementById(`av-min-${k}`) as HTMLInputElement)?.value || "").trim() || lat;
      const url = ((document.getElementById(`av-url-${k}`) as HTMLInputElement)?.value || "").trim();
      const frc = Boolean((document.getElementById(`av-frc-${k}`) as HTMLInputElement)?.checked);
      if (!lat || !url) { toast("Enter version and APK URL."); return; }
      const res = await sb.from("app_config").upsert({
        app_key: k,
        latest_version: lat,
        min_supported_version: minV,
        force_update: frc,
        apk_url: url,
        notes: `CRWO ${k.toUpperCase()} v${lat} update available.`,
      });
      if (res.error) toast(res.error.message);
      else { toast(`Pushed ${k.toUpperCase()} v${lat} ✓`); await loadAllData(); render(); }
    };
  });

  // Ticker (site_settings — matches Web!)
  document.getElementById("ticker-lang")?.addEventListener("change", (e) => { st.tickerEditLang = (e.target as HTMLSelectElement).value; render(); });
  document.getElementById("btn-ticker-save")?.addEventListener("click", async () => {
    const txt = ((document.getElementById("ticker-inp") as HTMLInputElement)?.value || "").trim();
    if (!txt) { toast("Enter a notice message."); return; }
    const prev = st.tickerSetting || { id: "announcement", ticker_message: null, ticker_i18n: {} };
    const i18n = { ...(prev.ticker_i18n || {}) };
    if (st.tickerEditLang !== "all") i18n[st.tickerEditLang] = txt;
    const payload = {
      id: "announcement",
      ticker_message: st.tickerEditLang === "all" ? txt : (prev.ticker_message || null),
      ticker_i18n: i18n,
      updated_at: new Date().toISOString(),
    };
    const r = await sb.from("site_settings").upsert(payload, { onConflict: "id" }).select("*").single();
    if (r.error) toast(r.error.message);
    else { st.tickerSetting = r.data; saveAdminCache(); toast("📢 Moving notice published ✓"); render(); }
  });
  document.getElementById("btn-ticker-del")?.addEventListener("click", async () => {
    await sb.from("site_settings").delete().eq("id", "announcement");
    st.tickerSetting = null; saveAdminCache();
    toast("✨ Default 8-language welcome restored!"); render();
  });

  // Queries reply
  document.querySelectorAll<HTMLElement>("[data-qopen]").forEach((b) => { b.onclick = () => { st.replyId = b.dataset.qopen || ""; st.replyText = ""; render(); }; });
  document.getElementById("adm-reply-can")?.addEventListener("click", () => { st.replyId = ""; st.replyText = ""; render(); });
  document.getElementById("adm-reply-txt")?.addEventListener("input", (e) => { st.replyText = (e.target as HTMLTextAreaElement).value; });
  document.querySelectorAll<HTMLElement>("[data-qsend]").forEach((b) => {
    b.onclick = async () => {
      const txt = st.replyText.trim(); if (!txt) { toast("Write a reply first."); return; }
      await sb.from("support_messages").update({ admin_reply: txt, status: "replied", verified_by_admin: true, replied_at: new Date().toISOString() }).eq("id", b.dataset.qsend || "");
      st.replyId = ""; st.replyText = ""; toast("Verified reply sent ✓"); await loadAllData(); render();
    };
  });

  // Care Wallet & Rep Approvals
  document.getElementById("acw-rep")?.addEventListener("change", (e) => { st.cwRepId = (e.target as HTMLSelectElement).value; st.cwAmt = ""; render(); });
  document.getElementById("acw-amt")?.addEventListener("input", (e) => { st.cwAmt = (e.target as HTMLInputElement).value; });
  document.getElementById("acw-utr")?.addEventListener("input", (e) => { st.cwUtr = (e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 12); (e.target as HTMLInputElement).value = st.cwUtr; });
  document.getElementById("acw-file")?.addEventListener("change", (e) => { st.cwFile = (e.target as HTMLInputElement).files?.[0] || null; render(); });
  document.getElementById("acw-form")?.addEventListener("submit", async (e) => {
    e.preventDefault(); if (st.cwBusy) return;
    const rid = st.cwRepId; const amt = Number((document.getElementById("acw-amt") as HTMLInputElement)?.value || 0);
    if (!rid || amt <= 0 || !/^\d{12}$/.test(st.cwUtr) || !st.cwFile) { toast("Select rep, amount, 12-digit UTR & proof screenshot."); return; }
    st.cwBusy = true; render();
    try {
      const p = `care-payouts/${rid}-${Date.now()}.jpg`;
      const up = await sb.storage.from("food-images").upload(p, st.cwFile, { upsert: true });
      if (up.error) throw up.error;
      const pUrl = sb.storage.from("food-images").getPublicUrl(p).data.publicUrl;
      const rs = await sb.rpc("admin_record_care_settlement", { p_rep_id: rid, p_entered_amount: amt, p_paid_by: "company_manual", p_utr_no: st.cwUtr, p_proof_url: pUrl, p_note: "Company Manual (Admin APK)" });
      if (rs.error) throw rs.error;
      st.cwAmt = ""; st.cwUtr = ""; st.cwFile = null; toast("Payout recorded! Tap Confirm to finalize."); await loadAllData();
    } catch (er: any) { toast(er?.message || "Failed"); }
    finally { st.cwBusy = false; render(); }
  });
  document.querySelectorAll<HTMLElement>("[data-acw-conf]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm("Confirm payout & clear floating cash?")) return;
      const rs = await sb.rpc("admin_confirm_care_settlement", { p_settlement_id: b.dataset.acwConf });
      if (rs.error) toast(rs.error.message); else { toast("CONFIRMED & Floating Cash Cleared ✓"); await loadAllData(); render(); }
    };
  });
  document.querySelectorAll<HTMLElement>("[data-carerev]").forEach((b) => {
    b.onclick = async () => {
      const [id, act] = (b.dataset.carerev || "").split("|");
      const res = await sb.rpc("admin_review_support_rep", { p_rep_id: id, p_action: act });
      if (res.error) toast(res.error.message); else { toast(`Care Rep ${act.toUpperCase()}D ✓`); await loadAllData(); render(); }
    };
  });
}

async function boot() {
  applyTheme();
  hydrateAdminCache();
  initCrwoAutoTranslator();
  startNetworkGuard({
    probeUrl: `${CONFIG.SUPABASE_URL}/rest/v1/`,
    accentClass: "black",
    appLabel: "CRWO Admin",
    onOnline: () => {
      if (st.profile?.role === "admin") void loadAllData().then(render);
    },
  });
  try {
    const sess = await sb.auth.getSession();
    if (sess.data.session?.user) {
      const pr = await sb.from("profiles").select("*").eq("id", sess.data.session.user.id).maybeSingle();
      if (pr.data?.role === "admin") {
        st.user = sess.data.session.user;
        st.profile = pr.data;
        st.ready = true;
        render(); // Instant cached UI render
        ensureRealtime();
        await loadAllData();
      }
    }
  } catch {}
  st.ready = true;
  render();
  if (Capacitor.isNativePlatform()) {
    void notifyUpdaterReady();
    checkUpdThrottled(true);
    CapApp.addListener("appStateChange", (s) => {
      if (s.isActive) {
        checkUpdThrottled(false);
        if (st.profile?.role === "admin") void loadAllData().then(render);
      }
    }).catch(() => {});
  }
}

void boot();
