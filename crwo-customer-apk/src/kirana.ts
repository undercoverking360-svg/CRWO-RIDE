import type { SupabaseClient } from "@supabase/supabase-js";

export const custKiranaState = {
  loaded: false,
  viewMode: "store" as "store" | "history",
  cityFilter: (() => { try { return localStorage.getItem("crwo_kirana_city_v1") || "auto"; } catch { return "auto"; } })(),
  selectedShopId: "",
  categoryFilter: "all",
  searchQ: "",
  shops: [] as any[],
  allItems: [] as any[],
  items: [] as any[],
  cart: {} as Record<string, number>,
  orders: [] as any[],
  savedAddresses: [] as any[],
  addrPickerOpen: false,
  dropAddr: "",
  dropLat: null as number | null,
  dropLng: null as number | null,
  note: "",
  payMode: "cod" as "cod" | "online_paid",
  utr: "",
  proofFile: null as File | null,
  placing: false,
  overlayDismissedOrderId: "",
  cancelModalOrderId: "",
  cancelReason: "",
  cancelBusy: false,
  chatMap: {} as Record<string, any[]>,
  riderMap: {} as Record<string, any>,
  shopMap: {} as Record<string, any>,
  settings: {
    pickup_per_km: 5,
    drop_per_km: 10,
    base_delivery_fee: 15,
    min_delivery_fee: 25,
    floating_cash_limit: 500,
    cod_deadline_days: 3,
    max_radius_km: 10,
  },
};

const ACTIVE_STATUSES = [
  "placed",
  "received",
  "merchant_accepted",
  "preparing",
  "ready",
  "ready_for_pickup",
  "assigned",
  "rider_assigned",
  "picked_up",
  "out_for_delivery",
  "reached_drop",
];

let kiranaCancelTickTimer: number | null = null;
function stopKiranaCancelTicker() {
  if (kiranaCancelTickTimer !== null) {
    window.clearInterval(kiranaCancelTickTimer);
    kiranaCancelTickTimer = null;
  }
}

function getKiranaCancelTiming(co: any) {
  const prepMin = Math.max(1, Number(co?.expected_prep_min || 15));
  const distKm = Number(co?.distance_km || 2);
  const delivMin = Math.max(10, Math.ceil(distKm * 4));
  const expectedMin = Math.max(1, Number(co?.estimated_delivery_min || 0) || prepMin + delivMin);
  const unlockMin = expectedMin * 2;
  const unlockSec = unlockMin * 60;
  const createdMs = new Date(co?.created_at || Date.now()).getTime();
  const elapsedSec = Math.max(0, Math.floor((Date.now() - createdMs) / 1000));
  const graceRemSec = Math.max(0, 60 - elapsedSec);
  const unlockRemSec = Math.max(0, unlockSec - elapsedSec);
  const phase: "instant" | "locked" | "delayed" =
    elapsedSec < 60 ? "instant" : elapsedSec < unlockSec ? "locked" : "delayed";
  return { prepMin, distKm, delivMin, expectedMin, unlockMin, unlockSec, elapsedSec, graceRemSec, unlockRemSec, phase };
}

function formatKiranaClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function getKiranaCancelOptions(t: ReturnType<typeof getKiranaCancelTiming>) {
  const instantActive = t.phase === "instant";
  const instantOpts = [
    { value: "Changed my mind", label: "Changed my mind", hint: "No longer needed", group: "instant", active: instantActive, remSec: 0 },
    { value: "Wrong delivery address", label: "Wrong delivery address", hint: "Address entered incorrectly", group: "instant", active: instantActive, remSec: 0 },
    { value: "Ordered by mistake", label: "Ordered by mistake", hint: "Placed accidentally", group: "instant", active: instantActive, remSec: 0 },
  ];
  const delayedOpts: any[] = [];
  if (t.unlockMin < 60) {
    delayedOpts.push({
      value: "Order delayed (2x ETA exceeded)",
      label: `Order delayed (2× ETA · ${t.unlockMin}m+)`,
      hint: "Delayed past 2× estimated time",
      group: "delayed",
      active: t.elapsedSec >= t.unlockSec,
      remSec: Math.max(0, t.unlockSec - t.elapsedSec),
    });
  }
  for (const hr of [1, 2, 3, 4, 5, 6]) {
    const reqSec = Math.max(t.unlockSec, hr * 3600);
    delayedOpts.push({
      value: `Delayed more than ${hr} hr`,
      label: `Delayed more than ${hr} hr`,
      hint: `Delayed more than ${hr} hr`,
      group: "delayed",
      active: t.elapsedSec >= reqSec,
      remSec: Math.max(0, reqSec - t.elapsedSec),
    });
  }
  return { instantOpts, delayedOpts, all: [...instantOpts, ...delayedOpts] };
}

function getKiranaCancelBtnMeta(co: any): { text: string; locked: boolean } {
  const t = getKiranaCancelTiming(co);
  if (t.phase === "instant") return { text: `Cancel Free (${formatKiranaClock(t.graceRemSec)})`, locked: false };
  if (t.phase === "locked") return { text: `🔒 Cancel (${t.unlockMin}m)`, locked: true };
  return { text: "Cancel Order (₹0)", locked: false };
}

function renderKiranaCancelModalHtml(): string {
  const s = custKiranaState;
  if (!s.cancelModalOrderId) return "";
  const co = s.orders.find((o) => o.id === s.cancelModalOrderId);
  if (!co) return "";
  const t = getKiranaCancelTiming(co);
  const { instantOpts, delayedOpts, all } = getKiranaCancelOptions(t);
  const activeSel = all.find((o) => o.value === s.cancelReason && o.active) || null;
  const pct = t.phase === "instant"
    ? Math.min(100, Math.round((t.graceRemSec / 60) * 100))
    : t.phase === "locked"
      ? Math.min(100, Math.round((t.elapsedSec / Math.max(1, t.unlockSec)) * 100))
      : 100;
  const renderOpt = (o: any) => {
    const sel = activeSel?.value === o.value;
    return `<button type="button" data-apk-canc-opt="${esc(o.value)}" ${o.active ? "" : "disabled"} class="w-full flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 text-left text-xs transition ${
      sel ? "border-red-400 bg-red-600/25 text-white" : o.active ? "border-slate-700 bg-slate-900 text-slate-100" : "border-slate-800/80 bg-slate-950/70 text-slate-500 opacity-65"
    }">
      <div class="min-w-0">
        <p class="font-black">${esc(o.label)}</p>
        <p class="text-[10px] ${o.active ? "text-slate-400" : "text-slate-600"}">${esc(o.hint)}</p>
      </div>
      <span class="shrink-0 rounded-full px-2 py-0.5 text-[9px] font-black ${
        o.active ? (o.group === "instant" ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300") : "bg-slate-800 text-slate-400"
      }">${o.active ? "ACTIVE" : o.group === "instant" ? "🔒 1m expired" : formatKiranaClock(o.remSec)}</span>
    </button>`;
  };
  const confirmLabel = s.cancelBusy
    ? "Cancelling..."
    : t.phase === "locked"
      ? `🔒 Locked (${formatKiranaClock(t.unlockRemSec)})`
      : activeSel
        ? "Confirm Cancel (₹0)"
        : "Select Active Reason";
  return `
    <div id="apk-canc-overlay" class="fixed inset-0 z-[9999] flex items-end justify-center bg-slate-950/88 p-3 backdrop-blur-md sm:items-center">
      <div class="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border border-red-500/50 bg-slate-950 p-4 space-y-3 shadow-2xl">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h3 class="text-base font-black text-white">Cancel Kirana Order</h3>
            <p class="text-[11px] text-slate-400">Pack ${t.prepMin}m + Delivery ${t.delivMin}m = ${t.expectedMin}m · 2× Unlock = ${t.unlockMin}m</p>
          </div>
          <button id="apk-canc-close" type="button" class="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-black text-slate-300">✕</button>
        </div>

        <div class="grid grid-cols-3 gap-2 text-center">
          <div class="rounded-2xl border border-slate-800 bg-slate-900 p-2"><p class="text-[9px] font-bold uppercase text-slate-400">Total ETA</p><p class="font-mono text-sm font-black text-white">${t.expectedMin} min</p></div>
          <div class="rounded-2xl border border-slate-800 bg-slate-900 p-2"><p class="text-[9px] font-bold uppercase text-slate-400">2× Unlock</p><p class="font-mono text-sm font-black text-amber-300">${t.unlockMin} min</p></div>
          <div class="rounded-2xl border border-slate-800 bg-slate-900 p-2"><p class="text-[9px] font-bold uppercase text-slate-400">Elapsed</p><p id="apk-canc-elapsed" class="font-mono text-sm font-black ${t.phase === "delayed" ? "text-emerald-400" : "text-sky-400"}">${formatKiranaClock(t.elapsedSec)}</p></div>
        </div>

        ${
          t.phase === "instant"
            ? `<div class="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/45 bg-emerald-950/35 px-3 py-2.5">
                <div class="text-[11px] text-emerald-200"><p class="font-black text-emerald-300">⚡ 1-Minute Instant Cancel Active</p><p class="text-[10px]">Cancel now with zero fee (₹0)</p></div>
                <span id="apk-canc-countdown" class="shrink-0 rounded-xl bg-emerald-500 px-2.5 py-1 font-mono text-xs font-black text-slate-950">${formatKiranaClock(t.graceRemSec)}</span>
              </div>`
            : t.phase === "locked"
              ? `<div class="flex items-center justify-between gap-2 rounded-2xl border border-amber-500/45 bg-amber-950/30 px-3 py-2.5">
                  <div class="text-[11px] text-amber-100"><p class="font-black text-amber-300">🔒 Order Cancellation Locked</p><p class="text-[10px]">Free cancel unlocks after 2× ETA (${t.unlockMin} min).</p></div>
                  <span id="apk-canc-countdown" class="shrink-0 rounded-xl bg-amber-400 px-2.5 py-1 font-mono text-xs font-black text-slate-950">${formatKiranaClock(t.unlockRemSec)}</span>
                </div>`
              : `<div class="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/45 bg-emerald-950/35 px-3 py-2.5">
                  <div class="text-[11px] text-emerald-200"><p class="font-black text-emerald-300">✅ 2× Wait Time Exceeded</p><p class="text-[10px]">Cancel now with ₹0 fee due to delay.</p></div>
                  <span id="apk-canc-countdown" class="shrink-0 rounded-xl bg-emerald-500 px-2.5 py-1 font-mono text-xs font-black text-slate-950">₹0 FREE</span>
                </div>`
        }

        <div class="h-2 w-full overflow-hidden rounded-full bg-slate-800">
          <div class="h-full rounded-full ${t.phase === "locked" ? "bg-amber-400" : "bg-emerald-500"}" style="width:${pct}%"></div>
        </div>

        <div class="space-y-1.5">
          <div class="flex justify-between text-[10px] font-black uppercase tracking-wider text-slate-400">
            <span>⚡ Instant Cancel (First 1 min)</span>
            <span class="${t.phase === "instant" ? "text-emerald-300" : "text-slate-500"}">${t.phase === "instant" ? "ACTIVE" : "LOCKED"}</span>
          </div>
          ${instantOpts.map(renderOpt).join("")}
        </div>

        <div class="space-y-1.5 pt-1">
          <div class="flex justify-between text-[10px] font-black uppercase tracking-wider text-slate-400">
            <span>⏳ Delayed Cancel (After 2× ETA)</span>
            <span class="${t.phase === "delayed" ? "text-emerald-300" : "text-amber-300"}">${t.phase === "delayed" ? "UNLOCKED" : `LOCKED · ${t.unlockMin}m`}</span>
          </div>
          ${delayedOpts.map(renderOpt).join("")}
        </div>

        <div class="flex gap-2 pt-2">
          <button id="apk-canc-no" type="button" class="flex-1 rounded-2xl border border-slate-700 bg-slate-900 py-3 text-xs font-black text-slate-200">Keep Order</button>
          <button id="apk-canc-yes" type="button" ${s.cancelBusy || !activeSel ? "disabled" : ""} class="flex-1 rounded-2xl bg-red-600 py-3 text-xs font-black text-white disabled:opacity-45">${esc(confirmLabel)}</button>
        </div>
      </div>
    </div>`;
}

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c)
  );
}

function hKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export function calcKiranaDeliveryFee(km: number): number {
  const s = custKiranaState.settings;
  const dKm = Math.max(0, Number(km || 0));
  const raw = Math.round(Number(s.base_delivery_fee || 15) + dKm * Number(s.drop_per_km || 10));
  return Math.max(Number(s.min_delivery_fee || 25), raw);
}

export function kiranaOrderCode(o: any): string {
  if (o?.order_code) return String(o.order_code);
  return `CRWO${String(o?.id || "0000").slice(0, 6).toUpperCase()}`;
}

export async function refreshCustomerKirana(sb: SupabaseClient, userId: string) {
  const [gsRes, shRes, allItRes, ordRes, addrRes] = await Promise.all([
    sb.from("grocery_settings").select("*").eq("id", "default").maybeSingle(),
    sb.from("merchants").select("*").eq("service_type", "grocery").eq("is_approved", true).order("is_online", { ascending: false }),
    sb.from("merchant_items").select("*").eq("service_type", "grocery").eq("is_published", true).order("created_at", { ascending: false }),
    sb.from("commerce_orders").select("*").eq("order_type", "grocery").eq("customer_id", userId).order("created_at", { ascending: false }).limit(50),
    sb.from("customer_addresses").select("*").eq("customer_id", userId).order("created_at", { ascending: false }).limit(20),
  ]);
  if (gsRes.data) custKiranaState.settings = { ...custKiranaState.settings, ...gsRes.data };
  if (shRes.data) {
    custKiranaState.shops = shRes.data;
    custKiranaState.shopMap = {};
    shRes.data.forEach((m: any) => { custKiranaState.shopMap[m.id] = m; });
  }
  if (allItRes.data) {
    custKiranaState.allItems = allItRes.data;
    if (custKiranaState.selectedShopId) {
      custKiranaState.items = allItRes.data.filter((it: any) => it.merchant_id === custKiranaState.selectedShopId);
    }
  }
  if (ordRes.data) {
    custKiranaState.orders = ordRes.data;
    const rIds = Array.from(new Set(ordRes.data.map((o: any) => o.rider_id).filter(Boolean)));
    if (rIds.length > 0) {
      const rp = await sb.from("profiles").select("id, full_name, phone, vehicle_type, vehicle_number, avatar_url").in("id", rIds);
      (rp.data || []).forEach((r: any) => { custKiranaState.riderMap[r.id] = r; });
    }
    const activeOids = ordRes.data.filter((o: any) => ACTIVE_STATUSES.includes(o.status)).map((o: any) => o.id);
    if (activeOids.length > 0) {
      const cm = await sb.from("food_messages").select("*").in("order_id", activeOids).order("created_at", { ascending: true });
      const nextMap: Record<string, any[]> = {};
      (cm.data || []).forEach((msg: any) => {
        if (!nextMap[msg.order_id]) nextMap[msg.order_id] = [];
        nextMap[msg.order_id].push(msg);
      });
      custKiranaState.chatMap = nextMap;
    } else {
      custKiranaState.chatMap = {};
    }
  }
  if (addrRes.data) custKiranaState.savedAddresses = addrRes.data;
  custKiranaState.loaded = true;
  try {
    localStorage.setItem("crwo_cached_kirana_v1", JSON.stringify({
      shops: custKiranaState.shops,
      allItems: custKiranaState.allItems,
      settings: custKiranaState.settings,
    }));
  } catch {}
}

function getIstMinutesNowK(): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === "hour")?.value || 0) % 24;
    const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
    return h * 60 + m;
  } catch {
    const d = new Date(Date.now() + 330 * 60 * 1000);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
  }
}

function isKiranaWithinHours(r: any): boolean {
  const open = String(r?.open_time || "").trim();
  const close = String(r?.close_time || "").trim();
  if (!open || !close || !/^\d{2}:\d{2}$/.test(open) || !/^\d{2}:\d{2}$/.test(close)) return true;
  const cur = getIstMinutesNowK();
  const [oh, om] = open.split(":").map(Number);
  const [ch, cm] = close.split(":").map(Number);
  const oMin = oh * 60 + om;
  const cMin = ch * 60 + cm;
  if (oMin <= cMin) return cur >= oMin && cur <= cMin;
  return cur >= oMin || cur <= cMin;
}

function isShopOpen(r: any): boolean {
  if (!r) return false;
  if (r.is_permanently_blocked) return false;
  if (r.temp_block_until && new Date(r.temp_block_until).getTime() > Date.now()) return false;
  if (!r.is_online) return false;
  return isKiranaWithinHours(r);
}

function getKiranaClosedLabel(r: any): string {
  if (!r) return "CLOSED";
  if (!r.is_online) return "CLOSED · Offline";
  if (!isKiranaWithinHours(r)) return r.open_time ? `CLOSED · Opens ${r.open_time}` : "CLOSED · Shift Ended";
  return "CLOSED";
}

function isValidLLK(lat: unknown, lng: unknown): boolean {
  const la = Number(lat);
  const ln = Number(lng);
  return Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180 && !(Math.abs(la) < 0.001 && Math.abs(ln) < 0.001);
}

function normCityK(c: unknown): string {
  return String(c ?? "").trim().replace(/\s+/g, " ");
}

function getSavedDefaultGpsCityK(): string {
  try {
    const raw = localStorage.getItem("crwo_default_gps_v1");
    if (!raw) return "";
    return normCityK(JSON.parse(raw)?.city);
  } catch { return ""; }
}

function getKnownMerchantRefsK(): any[] {
  try {
    const raw = localStorage.getItem("crwo_cached_food_v1");
    const j = raw ? JSON.parse(raw) : null;
    const foodM = Array.isArray(j?.restaurants) ? j.restaurants : [];
    return [...custKiranaState.shops, ...foodM];
  } catch { return custKiranaState.shops; }
}

function resolveKiranaCity(m: any): string {
  const direct = normCityK(m?.city_village);
  if (direct) return direct;
  if (m && isValidLLK(m.shop_lat, m.shop_lng)) {
    let best = "";
    let bestD = Infinity;
    for (const o of getKnownMerchantRefsK()) {
      const oc = normCityK(o?.city_village);
      if (!oc || !isValidLLK(o?.shop_lat, o?.shop_lng)) continue;
      const dd = hKm(Number(m.shop_lat), Number(m.shop_lng), Number(o.shop_lat), Number(o.shop_lng));
      if (dd <= 15 && dd < bestD) { bestD = dd; best = oc; }
    }
    if (best) return best;
  }
  return "";
}

export function hydrateKiranaCache() {
  try {
    const raw = localStorage.getItem("crwo_cached_kirana_v1");
    if (!raw) return;
    const j = JSON.parse(raw);
    if (Array.isArray(j?.shops)) {
      custKiranaState.shops = j.shops;
      custKiranaState.shopMap = {};
      j.shops.forEach((m: any) => { custKiranaState.shopMap[m.id] = m; });
    }
    if (Array.isArray(j?.allItems)) custKiranaState.allItems = j.allItems;
    if (j?.settings) custKiranaState.settings = { ...custKiranaState.settings, ...j.settings };
    if (custKiranaState.shops.length > 0) custKiranaState.loaded = true;
  } catch {}
}

function renderKiranaRadarInlineCss(): string {
  return `<style>
    @keyframes apk-ring-exp { 0% { transform: scale(0.32); opacity: .9; } 75% { opacity: .3; } 100% { transform: scale(1.22); opacity: 0; } }
    .apk-radar { position: relative; width: 112px; height: 112px; margin: 0 auto; display: flex; align-items: center; justify-content: center; }
    .apk-radar span.r { position: absolute; inset: 0; border-radius: 9999px; border: 2px solid rgba(239,68,68,.75); animation: apk-ring-exp 2.4s ease-out infinite; pointer-events: none; }
    .apk-radar span.r2 { animation-delay: .6s; }
    .apk-radar span.r3 { animation-delay: 1.2s; }
    .apk-radar span.r4 { animation-delay: 1.8s; }
    .apk-radar span.core { position: relative; z-index: 2; width: 42px; height: 42px; border-radius: 9999px; background: linear-gradient(135deg,#dc2626,#991b1b); border: 2px solid #fca5a5; display: flex; align-items: center; justify-content: center; font-size: 19px; box-shadow: 0 0 18px rgba(239,68,68,.65); }
  </style>`;
}

function renderLiveKiranaOverlayHtml(ao: any): string {
  const s = custKiranaState;
  const shop = s.shopMap[ao.merchant_id] || null;
  const rdr = ao.rider_id ? s.riderMap[ao.rider_id] : null;
  const msgs = s.chatMap[ao.id] || [];
  const ct = getKiranaCancelTiming(ao);
  const elMin = Math.floor(ct.elapsedSec / 60);
  const remMin = Math.max(0, ct.expectedMin - elMin);
  const isEtaLate = elMin > ct.expectedMin;
  const stepOrder = ["preparing", "ready", "assigned", "picked_up", "reached_drop"];
  const normStatus =
    ao.status === "placed" || ao.status === "received" || ao.status === "merchant_accepted"
      ? "received"
      : ao.status === "rider_assigned"
      ? "assigned"
      : ao.status === "ready_for_pickup"
      ? "ready"
      : ao.status === "out_for_delivery"
      ? "picked_up"
      : ao.status;
  const sIdx = normStatus === "received" ? -1 : Math.max(0, stepOrder.indexOf(normStatus));
  const isWaitingStore = normStatus === "received";
  const mLat = Number(ao.pickup_lat || shop?.shop_lat || 28.36);
  const mLng = Number(ao.pickup_lng || shop?.shop_lng || 76.91);
  const dLat = Number(ao.drop_lat || mLat);
  const dLng = Number(ao.drop_lng || mLng);
  const pad = 0.012;
  const bbox = `${Math.min(mLng, dLng) - pad},${Math.min(mLat, dLat) - pad},${Math.max(mLng, dLng) + pad},${Math.max(mLat, dLat) + pad}`;
  const mapSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${mLat},${mLng}`;
  const gMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${mLat},${mLng}&destination=${dLat},${dLng}`;
  const isCod = ao.payment_mode !== "online_paid";
  const canCancel = ACTIVE_STATUSES.includes(ao.status);
  const cancMeta = getKiranaCancelBtnMeta(ao);
  const statusLabel =
    ao.status === "received" || ao.status === "placed"
      ? "WAITING FOR KIRANA STORE"
      : ao.status === "preparing"
      ? "PACKING ITEMS"
      : String(ao.status).replace(/_/g, " ").toUpperCase();

  return `
    <div class="fixed inset-0 z-[9995] overflow-y-auto bg-slate-950/98 px-3 pb-12 backdrop-blur-md" style="padding-top:max(env(safe-area-inset-top,0px),36px)">
      <div class="mx-auto max-w-md space-y-3">
        <!-- Top Live Kirana ETA & Drop OTP Banner (NO Pickup OTP for Customer!) -->
        <div class="rounded-3xl bg-gradient-to-r from-red-600 via-rose-500 to-emerald-500 p-[2px] shadow-2xl">
          <div class="rounded-[22px] bg-slate-950 p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <p class="text-[10px] font-black uppercase tracking-widest text-red-400">🛒 Live Kirana Order • ${esc(kiranaOrderCode(ao))}</p>
                <h2 class="text-2xl font-black ${isEtaLate ? "text-amber-300" : "text-white"}">${isEtaLate ? `Delayed (+${elMin - ct.expectedMin}m)` : `~${Math.max(1, remMin)} min`} <span class="text-xs font-bold text-slate-400">(${elMin}m ago)</span></h2>
                <p class="text-[10px] font-bold text-slate-400">Est. Total: ~${ct.expectedMin}m (Pack ${ct.prepMin}m + Deliv ${ct.delivMin}m · ${ct.distKm.toFixed(1)} km) · 2× Cancel: ${ct.unlockMin}m</p>
              </div>
              <button id="apk-ov-close" type="button" class="shrink-0 rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-black text-slate-200">Minimize ✕</button>
            </div>
            ${
              isWaitingStore
                ? `<div class="rounded-2xl border border-red-500/35 bg-red-950/25 p-3 text-center space-y-1.5">
                    <div class="apk-radar"><span class="r"></span><span class="r r2"></span><span class="r r3"></span><span class="r r4"></span><span class="core">🛒</span></div>
                    <p class="text-[11px] font-black text-red-300">Ringing Kirana Store...</p>
                  </div>`
                : ""
            }
            <div class="grid grid-cols-5 gap-1 text-center text-[9px] font-black">
              ${["Accepted", "Ready", "Rider", "On Way", "Drop"]
                .map((lbl, i) => `<div class="rounded-lg py-1.5 ${i <= sIdx ? "bg-red-600 text-white" : "bg-slate-800 text-slate-400"}">${lbl}</div>`)
                .join("")}
            </div>
            <div class="rounded-2xl border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-center font-mono">
              <p class="text-[9px] font-black uppercase text-emerald-300">Share With Rider at Delivery — DROP OTP</p>
              <p class="text-lg font-black tracking-[0.2em] text-white">${esc(ao.drop_otp || "----")}</p>
            </div>
            <p class="text-center text-[11px] font-black text-emerald-300">Status: ${esc(statusLabel)}</p>
          </div>
        </div>

        <!-- Live Map Preview -->
        <div class="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-lg">
          <iframe src="${mapSrc}" class="h-44 w-full border-0" loading="lazy"></iframe>
          <div class="flex items-center justify-between px-3 py-2 text-[11px]">
            <span class="truncate font-semibold text-slate-300">📍 ${esc(ao.drop_address || "")}</span>
            <a href="${gMapsUrl}" target="_blank" class="shrink-0 rounded-lg bg-sky-500 px-2.5 py-1 font-black text-slate-950">Maps ↗</a>
          </div>
        </div>

        <!-- Colorful Billing Details -->
        <div class="rounded-3xl border border-red-500/40 bg-gradient-to-br from-red-950/40 via-slate-900 to-emerald-950/25 p-4 space-y-2 text-xs shadow-lg">
          <div class="flex items-center justify-between">
            <p class="text-xs font-black uppercase tracking-wider text-red-300">🧾 Kirana Bill Details</p>
            <span class="rounded-full px-2.5 py-0.5 text-[10px] font-black ${isCod ? "bg-red-600 text-white" : "bg-emerald-500 text-slate-950"}">${isCod ? "CASH ON DELIVERY" : "PAID ONLINE ✓"}</span>
          </div>
          <p class="text-slate-200 font-semibold">${(Array.isArray(ao.items_json) ? ao.items_json : []).map((i: any) => `${esc(i.name)} × ${esc(i.qty)}`).join(" • ")}</p>
          <div class="space-y-1 border-t border-slate-800 pt-2">
            <div class="flex justify-between text-slate-300"><span>Items Bill</span><span class="font-mono font-bold text-white">₹${esc(ao.items_total || 0)}</span></div>
            <div class="flex justify-between text-amber-300"><span>Delivery Fee (Customer Pays)</span><span class="font-mono font-bold">₹${Number(ao.customer_delivery_fee || ao.delivery_fee || 0).toFixed(0)}</span></div>
            <div class="flex justify-between text-base font-black text-emerald-400"><span>Grand Total</span><span class="font-mono">₹${esc(ao.total_amount || 0)}</span></div>
          </div>
          <div class="mt-2 rounded-2xl border ${isCod ? "border-red-500/35 bg-red-950/30 text-red-200" : ao.payment_verified_by_merchant ? "border-emerald-400/45 bg-emerald-950/35 text-emerald-200" : "border-sky-400/40 bg-sky-950/30 text-sky-200"} px-3 py-2 text-center text-[11px] font-bold">
            ${isCod ? "Pay cash or scan Kirana Store QR directly with rider at delivery." : ao.payment_verified_by_merchant ? "✅ Online Payment Verified by Kirana Store" : "⏳ Paid Online (UTR submitted) — Kirana Store will verify"}
          </div>
        </div>

        <!-- Kirana Store Record Card -->
        ${
          shop
            ? `<div class="flex items-center justify-between gap-3 rounded-3xl border border-red-500/45 bg-slate-900 p-3.5 shadow-lg">
                <div class="flex min-w-0 items-center gap-3">
                  ${shop.shop_image_url ? `<img src="${esc(shop.shop_image_url)}" class="h-14 w-14 shrink-0 rounded-2xl object-cover border border-red-500/45"/>` : `<div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-red-950/50 text-2xl">🛒</div>`}
                  <div class="min-w-0">
                    <p class="text-[10px] font-bold uppercase text-red-400">Kirana Store</p>
                    <p class="truncate text-sm font-black text-white">${esc(shop.shop_name)}</p>
                    <p class="truncate text-[11px] text-slate-400">${esc([shop.area_locality, shop.city_village].filter(Boolean).join(", ") || "Local Kirana Store")}</p>
                  </div>
                </div>
                ${shop.phone ? `<a href="tel:${esc(shop.phone)}" class="shrink-0 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-black text-white">📞 Call</a>` : ""}
              </div>`
            : ""
        }

        <!-- Assigned Rider + 🔒 In-App Privacy Chat -->
        ${
          rdr
            ? `<div class="rounded-3xl border border-emerald-500/40 bg-slate-900 p-3.5 space-y-3 shadow-lg">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex min-w-0 items-center gap-3">
                    ${rdr.avatar_url ? `<img src="${esc(rdr.avatar_url)}" class="h-14 w-14 shrink-0 rounded-2xl object-cover border border-emerald-400/40"/>` : `<div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 text-lg font-black text-emerald-300">R</div>`}
                    <div class="min-w-0">
                      <p class="text-[10px] font-bold uppercase text-emerald-300">Delivery Partner</p>
                      <p class="truncate text-sm font-black text-white">${esc(rdr.full_name)}</p>
                      <p class="truncate text-[11px] text-slate-400">${esc(rdr.vehicle_type || "Bike")} · ${esc(rdr.vehicle_number || "")}</p>
                    </div>
                  </div>
                  ${rdr.phone ? `<a href="tel:${esc(rdr.phone)}" class="shrink-0 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-black text-slate-950">📞 Call</a>` : ""}
                </div>
                <div class="rounded-2xl border border-slate-800 bg-slate-950 p-2.5 space-y-2">
                  <p class="text-[10px] font-black uppercase text-slate-400">🔒 In-App Privacy Chat</p>
                  <div class="max-h-32 overflow-y-auto space-y-1">
                    ${
                      msgs.length === 0
                        ? `<p class="text-center text-[10px] text-slate-500 py-2">Send delivery instructions securely — phone stays private</p>`
                        : msgs
                            .map((msg: any) => {
                              const mine = msg.sender_id === ao.customer_id;
                              return `<div class="flex ${mine ? "justify-end" : "justify-start"}"><span class="rounded-xl px-2.5 py-1 text-[11px] ${mine ? "bg-red-600 text-white font-bold" : "bg-slate-800 text-white"}">${esc(msg.message)}</span></div>`;
                            })
                            .join("")
                    }
                  </div>
                  <form data-apk-chat="${esc(ao.id)}" class="flex gap-1.5">
                    <input name="msg" placeholder="Message delivery partner..." class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"/>
                    <button type="submit" class="shrink-0 rounded-xl bg-red-600 px-3.5 text-xs font-black text-white">Send</button>
                  </form>
                </div>
              </div>`
            : `<div class="rounded-3xl border border-red-500/30 bg-slate-900 p-4 text-center space-y-2">
                <p class="text-xs font-bold text-red-300">⏳ Waiting for Kirana Store to pack &amp; assign nearby rider...</p>
                <div class="rounded-2xl border border-slate-800 bg-slate-950 p-2.5 space-y-2 text-left">
                  <p class="text-[10px] font-black uppercase text-slate-400">🔒 In-App Privacy Chat (Kirana Store)</p>
                  <div class="max-h-24 overflow-y-auto space-y-1">
                    ${
                      msgs.length === 0
                        ? `<p class="text-center text-[10px] text-slate-500 py-1.5">Send note to Kirana store...</p>`
                        : msgs.map((msg: any) => {
                            const mine = msg.sender_id === ao.customer_id;
                            return `<div class="flex ${mine ? "justify-end" : "justify-start"}"><span class="rounded-xl px-2.5 py-1 text-[11px] ${mine ? "bg-red-600 text-white font-bold" : "bg-slate-800 text-white"}">${esc(msg.message)}</span></div>`;
                          }).join("")
                    }
                  </div>
                  <form data-apk-chat="${esc(ao.id)}" class="flex gap-1.5">
                    <input name="msg" placeholder="Message Kirana store..." class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"/>
                    <button type="submit" class="shrink-0 rounded-xl bg-red-600 px-3.5 text-xs font-black text-white">Send</button>
                  </form>
                </div>
              </div>`
        }
        ${canCancel ? `<button type="button" data-apkcanc="${esc(ao.id)}" class="w-full rounded-2xl border ${cancMeta.locked ? "border-amber-500/45 bg-amber-950/30 text-amber-300" : "border-red-500/45 bg-red-950/35 text-red-300"} py-3 text-xs font-black">${esc(cancMeta.text)}</button>` : ""}
      </div>
    </div>`;
}

export function renderCustomerKiranaTabHtml(pickup: { lat: number; lng: number; address: string } | null): string {
  const s = custKiranaState;
  const refLat = s.dropLat ?? pickup?.lat ?? null;
  const refLng = s.dropLng ?? pickup?.lng ?? null;
  const activeOrders = s.orders.filter((o) => ACTIVE_STATUSES.includes(o.status));
  const liveOrder = activeOrders[0] || null;
  const showOverlay = liveOrder && s.overlayDismissedOrderId !== liveOrder.id;

  const cityMap: Record<string, string> = {};
  s.shops.forEach((m) => {
    const raw = resolveKiranaCity(m);
    if (raw) {
      const k = raw.toLowerCase();
      if (!cityMap[k]) cityMap[k] = raw;
    }
  });
  const savedGpsCity = getSavedDefaultGpsCityK();
  if (savedGpsCity && !cityMap[savedGpsCity.toLowerCase()]) {
    cityMap[savedGpsCity.toLowerCase()] = savedGpsCity;
  }
  const cities = Object.values(cityMap).sort((a, b) => a.localeCompare(b));

  let currentCityName = savedGpsCity;
  if (!currentCityName && refLat != null && refLng != null) {
    let bestD = Infinity;
    s.shops.forEach((m) => {
      const mc = resolveKiranaCity(m);
      if (mc && isValidLLK(m.shop_lat, m.shop_lng)) {
        const dd = hKm(refLat, refLng, m.shop_lat, m.shop_lng);
        if (dd <= 30 && dd < bestD) { bestD = dd; currentCityName = mc; }
      }
    });
  }
  if (!currentCityName && pickup?.address) {
    const pp = String(pickup.address).split(",").map((x) => x.trim()).filter(Boolean);
    if (pp.length >= 3) currentCityName = pp[pp.length - 3];
  }

  const shopItemsMap: Record<string, any[]> = {};
  s.allItems.forEach((it) => {
    if (!shopItemsMap[it.merchant_id]) shopItemsMap[it.merchant_id] = [];
    shopItemsMap[it.merchant_id].push(it);
  });

  const q = s.searchQ.trim().toLowerCase();
  const visibleShops = s.shops
    .filter((m) => {
      const mc = resolveKiranaCity(m);
      if (s.cityFilter === "auto") {
        if (refLat != null && refLng != null && isValidLLK(m.shop_lat, m.shop_lng)) {
          if (hKm(refLat, refLng, m.shop_lat, m.shop_lng) > 30) return false;
        } else if (currentCityName && mc && mc.toLowerCase() !== currentCityName.toLowerCase()) {
          return false;
        }
      } else if (s.cityFilter !== "all") {
        const target = s.cityFilter.trim().toLowerCase();
        const cityHit = mc && mc.toLowerCase() === target;
        const nearFallback = !mc && refLat != null && refLng != null && isValidLLK(m.shop_lat, m.shop_lng) && hKm(refLat, refLng, m.shop_lat, m.shop_lng) <= 25;
        if (!cityHit && !nearFallback) return false;
      }
      if (!q) return true;
      const hitShop = String(m.shop_name || "").toLowerCase().includes(q) || mc.toLowerCase().includes(q);
      const hitItem = (shopItemsMap[m.id] || []).some(
        (it) => String(it.name || "").toLowerCase().includes(q) || String(it.category || "").toLowerCase().includes(q)
      );
      return hitShop || hitItem;
    })
    .sort((a, b) => {
      const ao = isShopOpen(a) ? 1 : 0;
      const bo = isShopOpen(b) ? 1 : 0;
      if (ao !== bo) return bo - ao;
      if (refLat != null && refLng != null && a.shop_lat && b.shop_lat) {
        return hKm(refLat, refLng, a.shop_lat, a.shop_lng) - hKm(refLat, refLng, b.shop_lat, b.shop_lng);
      }
      return 0;
    });

  const selectedShop = s.shops.find((x) => x.id === s.selectedShopId) || null;
  const shopItems = selectedShop ? (shopItemsMap[selectedShop.id] || s.items) : [];
  const categories = Array.from(new Set(shopItems.map((it) => String(it.category || "Grocery").trim()).filter(Boolean)));
  const filteredItems = shopItems.filter((it) => {
    const okQ = !q || String(it.name || "").toLowerCase().includes(q) || String(it.description || "").toLowerCase().includes(q);
    const okC = s.categoryFilter === "all" || String(it.category || "Grocery").toLowerCase() === s.categoryFilter.toLowerCase();
    return okQ && okC;
  });

  const cartRows = shopItems.filter((it) => Number(s.cart[it.id] || 0) > 0);
  const itemsTotal = cartRows.reduce((sum, it) => sum + Number(it.price || 0) * Number(s.cart[it.id] || 0), 0);
  const distKm = selectedShop && refLat != null && refLng != null && selectedShop.shop_lat && selectedShop.shop_lng
    ? hKm(refLat, refLng, selectedShop.shop_lat, selectedShop.shop_lng)
    : 1.5;
  const custDelivFee = cartRows.length > 0 ? calcKiranaDeliveryFee(distKm) : 0;
  const grandTotal = itemsTotal + custDelivFee;
  const addrDisplay = s.dropAddr || pickup?.address || "";
  const upiUri = selectedShop?.upi_id
    ? `upi://pay?pa=${encodeURIComponent(selectedShop.upi_id)}&pn=${encodeURIComponent(selectedShop.shop_name || "Kirana")}&am=${grandTotal.toFixed(2)}&cu=INR&tn=CRWO+Kirana`
    : "";
  const upiManualUri = selectedShop?.upi_id
    ? `upi://pay?pa=${encodeURIComponent(selectedShop.upi_id)}&pn=${encodeURIComponent(selectedShop.shop_name || "Kirana")}&cu=INR`
    : "";
  const qrUrl = upiUri ? `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(upiUri)}` : "";

  const ratingMap: Record<string, { sum: number; cnt: number }> = {};
  s.orders.forEach((o) => {
    if (o.customer_rating && o.merchant_id) {
      if (!ratingMap[o.merchant_id]) ratingMap[o.merchant_id] = { sum: 0, cnt: 0 };
      ratingMap[o.merchant_id].sum += Number(o.customer_rating);
      ratingMap[o.merchant_id].cnt += 1;
    }
  });

  const liveBanner = liveOrder && !showOverlay
    ? `<button id="apk-open-live" type="button" class="flex w-full items-center justify-between gap-2 rounded-2xl border border-red-500/60 bg-gradient-to-r from-red-600/30 to-emerald-600/20 px-3.5 py-2.5 text-left text-xs shadow-lg">
        <div class="min-w-0">
          <p class="font-black text-white flex items-center gap-1.5"><span class="inline-block h-2 w-2 rounded-full bg-red-400 animate-pulse"></span> Live: ${esc(kiranaOrderCode(liveOrder))} · ${esc(String(liveOrder.status).replace(/_/g, " ").toUpperCase())}</p>
          <p class="text-[10px] font-bold text-emerald-300">Drop OTP: ${esc(liveOrder.drop_otp || "----")} · Tap to track &amp; chat</p>
        </div>
        <span class="shrink-0 rounded-xl bg-red-600 px-2.5 py-1 text-[10px] font-black text-white">Open →</span>
      </button>`
    : "";

  const topSearchRow = `
    <div class="flex items-center gap-1 flex-nowrap">
      <button id="apk-gps" type="button" title="Nearby Kirana stores" class="shrink-0 rounded-xl border border-red-500/40 bg-red-600/15 px-2 py-2 text-[11px] font-bold text-red-300">📍</button>
      <input id="apk-search" value="${esc(s.searchQ)}" placeholder="Search Kirana..." class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-[11px] text-white placeholder-slate-400"/>
      <select id="apk-city" class="shrink-0 max-w-[96px] rounded-xl border border-red-500/40 bg-slate-900 px-1.5 py-2 text-[10px] font-bold text-red-300">
        <option value="auto"${s.cityFilter === "auto" ? " selected" : ""}>${esc(currentCityName || "Nearby GPS")}</option>
        <option value="all"${s.cityFilter === "all" ? " selected" : ""}>All Cities</option>
        ${cities.map((c) => `<option value="${esc(c)}"${s.cityFilter.toLowerCase() === c.toLowerCase() ? " selected" : ""}>${esc(c)}</option>`).join("")}
      </select>
      <button id="apk-hist-btn" type="button" title="Kirana Order History" class="relative shrink-0 rounded-xl border px-2 py-2 text-[10px] font-black ${
        s.viewMode === "history"
          ? "border-red-500 bg-red-600 text-white"
          : "border-red-500/45 bg-red-600/15 text-red-300"
      }">🕒${activeOrders.length > 0 ? `<span class="ml-0.5 inline-block rounded-full bg-emerald-500 px-1 text-[8px] font-black text-slate-950">${activeOrders.length}</span>` : ""}</button>
    </div>`;

  if (showOverlay) {
    return `${renderKiranaRadarInlineCss()}${renderLiveKiranaOverlayHtml(liveOrder)}${renderKiranaCancelModalHtml()}`;
  }

  // History View (NO Pickup OTP! Store Record + Rider Card + Live Track & Privacy Chat!)
  if (s.viewMode === "history") {
    const steps = ["Received", "Packed", "Ready", "Way", "Drop", "Done"];
    const stepIdxMap: Record<string, number> = {
      placed: 0, received: 0, merchant_accepted: 0, preparing: 1, ready: 2, ready_for_pickup: 2,
      assigned: 2, rider_assigned: 2, picked_up: 3, out_for_delivery: 3, reached_drop: 4, delivered: 5, completed: 5,
    };
    return `
      ${renderKiranaRadarInlineCss()}
      <div class="mx-auto w-full max-w-xl px-3 py-3 pb-24 space-y-3">
        ${topSearchRow}
        ${liveBanner}
        <div class="flex items-center justify-between">
          <span class="text-xs font-black uppercase tracking-wider text-red-400">🕒 Kirana Order History (${s.orders.length})</span>
          <button id="apk-back-stores" type="button" class="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-black text-white">← Stores</button>
        </div>
        ${
          s.orders.length === 0
            ? `<div class="rounded-3xl border border-dashed border-red-500/30 bg-slate-900 p-8 text-center text-xs text-slate-400">No Kirana orders yet. Order fresh groceries from nearby stores!</div>`
            : s.orders
                .map((o) => {
                  const sh = s.shopMap[o.merchant_id];
                  const rr = s.riderMap[o.rider_id];
                  const isCanc = o.status === "cancelled";
                  const isDone = o.status === "delivered" || o.status === "completed";
                  const isAct = ACTIVE_STATUSES.includes(o.status);
                  const sIdx = stepIdxMap[o.status] ?? 0;
                  const ht = getKiranaCancelTiming(o);
                  const canCancel = ACTIVE_STATUSES.includes(o.status);
                  const hCancMeta = getKiranaCancelBtnMeta(o);
                  const dtStr = new Date(o.delivered_at || o.created_at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
                  return `
                    <div class="rounded-3xl border ${isCanc ? "border-red-500/35" : isDone ? "border-emerald-500/35" : "border-red-500/55"} bg-slate-900 p-4 text-xs space-y-2.5 shadow-lg">
                      <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-2.5 min-w-0">
                          ${sh?.shop_image_url ? `<img src="${esc(sh.shop_image_url)}" class="h-10 w-10 shrink-0 rounded-xl object-cover border border-red-500/35"/>` : `<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-950/50 text-lg">🛒</div>`}
                          <div class="min-w-0">
                            <span class="font-mono font-black text-red-400">${esc(kiranaOrderCode(o))}</span>
                            <p class="truncate text-[10px] text-slate-300 font-bold">${esc(sh?.shop_name || "Kirana Store")} · ${esc(dtStr)}</p>
                          </div>
                        </div>
                        <span class="shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${
                          isCanc ? "bg-red-500/20 text-red-300" : isDone ? "bg-emerald-500/20 text-emerald-300" : "bg-red-600/25 text-red-200 border border-red-500/40"
                        }">${esc(String(o.status).replace(/_/g, " "))}</span>
                      </div>
                      <p class="font-semibold text-white">${(Array.isArray(o.items_json) ? o.items_json : []).map((i: any) => `${esc(i.name)} ×${esc(i.qty)}`).join(", ")}</p>
                      ${
                        isCanc
                          ? `<p class="rounded-xl bg-red-950/40 px-3 py-1.5 text-[11px] font-bold text-red-300">Cancelled: ${esc(o.cancel_reason || "By store / customer")}</p>`
                          : `<div class="grid grid-cols-6 gap-1 text-center text-[9px] font-bold">${steps.map((st, idx) => `<div class="rounded-lg py-1 ${idx <= sIdx ? "bg-red-600/40 text-red-100" : "bg-slate-950 text-slate-500"}">${st}</div>`).join("")}</div>`
                      }
                      ${
                        !isCanc && !isDone
                          ? `<div class="rounded-xl border border-emerald-500/35 bg-slate-950 px-3 py-2 text-center font-mono text-[10px]">
                              <p class="text-slate-400 text-[9px]">DROP OTP (Give to Rider)</p>
                              <p class="text-base font-black tracking-[0.2em] text-emerald-400">${esc(o.drop_otp || "----")}</p>
                            </div>`
                          : ""
                      }
                      ${
                        rr
                          ? `<div class="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-slate-950 p-2.5">
                              <div class="flex items-center gap-2.5 min-w-0">
                                ${rr.avatar_url ? `<img src="${esc(rr.avatar_url)}" class="h-10 w-10 shrink-0 rounded-xl object-cover"/>` : `<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 font-black text-emerald-300">R</div>`}
                                <div class="min-w-0"><p class="truncate font-black text-white">${esc(rr.full_name)}</p><p class="text-[10px] text-slate-400">${esc(rr.vehicle_type || "bike")} · ${esc(rr.vehicle_number || "")}</p></div>
                              </div>
                              ${rr.phone && !isDone ? `<a href="tel:${esc(rr.phone)}" class="shrink-0 rounded-xl bg-emerald-500 px-3 py-1.5 text-[11px] font-black text-slate-950">📞 Call</a>` : ""}
                            </div>`
                          : ""
                      }
                      <div class="flex items-center justify-between border-t border-slate-800 pt-2">
                        <span class="text-slate-300">Items ₹${Number(o.items_total || 0).toFixed(0)} + Deliv ₹${Number(o.customer_delivery_fee || o.delivery_fee || 0).toFixed(0)} · ${esc(o.payment_mode === "online_paid" ? "ONLINE" : "COD")}</span>
                        <b class="font-mono text-sm text-emerald-400">₹${Number(o.total_amount || 0).toFixed(0)}</b>
                      </div>
                      ${
                        isDone && !o.customer_rating
                          ? `<div class="flex items-center justify-between rounded-xl border border-red-500/30 bg-red-950/20 px-3 py-2"><span>Rate Kirana Store:</span><div class="flex gap-1">${[1, 2, 3, 4, 5].map((st) => `<button type="button" data-apkrate="${esc(o.id)}" data-stars="${st}" class="rounded-lg bg-red-600/25 px-2 py-1 font-black text-red-300">${st}★</button>`).join("")}</div></div>`
                          : o.customer_rating
                          ? `<p class="text-[11px] font-bold text-amber-300">Your Rating: ${esc(o.customer_rating)} ★</p>`
                          : ""
                      }
                      ${!isCanc && !isDone ? `<p class="text-[10px] font-bold text-slate-400">⏱ Est. ~${ht.expectedMin} min (Pack ${ht.prepMin}m + Deliv ${ht.delivMin}m · ${ht.distKm.toFixed(1)} km) · 2× Cancel Unlock: ${ht.unlockMin}m</p>` : ""}
                      <div class="flex gap-2">
                        ${isAct ? `<button type="button" data-apktrack="${esc(o.id)}" class="flex-1 rounded-xl bg-red-600 py-2 font-black text-white">💬 Live Track &amp; Chat</button>` : ""}
                        ${canCancel ? `<button type="button" data-apkcanc="${esc(o.id)}" class="flex-1 rounded-xl border ${hCancMeta.locked ? "border-amber-500/40 bg-amber-950/30 text-amber-300" : "border-red-500/40 bg-red-950/35 text-red-300"} py-2 font-bold">${esc(hCancMeta.text)}</button>` : ""}
                        ${isDone ? `<button type="button" data-apkreorder="${esc(o.id)}" class="flex-1 rounded-xl bg-red-600 py-2 font-black text-white">↻ Reorder</button>` : ""}
                      </div>
                    </div>`;
                })
                .join("")
        }
      </div>${renderKiranaCancelModalHtml()}`;
  }

  // Big Full-Width Hero Store Cards
  if (!selectedShop) {
    return `
      ${renderKiranaRadarInlineCss()}
      <div class="mx-auto w-full max-w-xl px-3 py-3 pb-24 space-y-3">
        ${topSearchRow}
        ${liveBanner}
        <div class="flex items-center justify-between px-1">
          <span class="text-[11px] font-black uppercase tracking-wider text-red-400">🛒 Kirana Stores (${visibleShops.length})</span>
          <span class="text-[10px] font-bold text-slate-400">≤ ${s.settings.max_radius_km} km · Customer pays delivery</span>
        </div>
        ${
          visibleShops.length === 0
            ? `<div class="rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">${s.loaded ? "No online Kirana stores found for this filter." : "Loading Kirana stores..."}</div>`
            : visibleShops
                .map((m) => {
                  const cnt = (shopItemsMap[m.id] || []).length;
                  const distR = refLat != null && refLng != null && m.shop_lat && m.shop_lng ? hKm(refLat, refLng, m.shop_lat, m.shop_lng) : null;
                  const openNow = isShopOpen(m);
                  const rat = ratingMap[m.id];
                  const avgRat = rat ? (rat.sum / rat.cnt).toFixed(1) : "";
                  const delivFee = calcKiranaDeliveryFee(distR ?? 1.5);
                  const dispCity = resolveKiranaCity(m);
                  const closedLbl = getKiranaClosedLabel(m);
                  return `<button type="button" data-apkshop="${esc(m.id)}" class="w-full overflow-hidden rounded-3xl border ${openNow ? "border-slate-800 hover:border-red-500/50" : "border-red-500/50 opacity-80"} bg-slate-900 text-left shadow-lg transition active:scale-[0.99]">
                    <div class="relative">
                      ${
                        m.shop_image_url
                          ? `<img src="${esc(m.shop_image_url)}" alt="${esc(m.shop_name)}" class="h-48 w-full object-cover ${openNow ? "" : "grayscale-[65%] brightness-75"}"/>`
                          : `<div class="flex h-44 w-full items-center justify-center bg-gradient-to-br from-red-950/60 via-slate-900 to-slate-950 text-6xl ${openNow ? "" : "grayscale"}">🛒</div>`
                      }
                      ${!openNow ? `<div class="absolute inset-0 flex items-center justify-center bg-slate-950/45"><span class="rounded-2xl border-2 border-red-400 bg-red-600/95 px-4 py-1.5 text-sm font-black uppercase tracking-widest text-white shadow-2xl">CLOSED</span></div>` : ""}
                      <span class="absolute left-3 top-3 rounded-full px-2.5 py-0.5 text-[10px] font-black shadow ${openNow ? "bg-emerald-500 text-slate-950" : "bg-red-600 text-white"}">${openNow ? "● OPEN" : esc("● " + closedLbl)}</span>
                      ${avgRat ? `<span class="absolute right-3 top-3 rounded-full bg-slate-950/90 px-2.5 py-0.5 text-[10px] font-black text-amber-300 border border-amber-400/40">★ ${avgRat}</span>` : ""}
                      <span class="absolute bottom-2.5 left-3 rounded-full bg-slate-950/90 px-2.5 py-0.5 text-[10px] font-black text-red-300 border border-red-500/40">Deliv ₹${delivFee}</span>
                    </div>
                    <div class="flex items-center justify-between gap-3 p-4">
                      <div class="min-w-0 flex-1 space-y-1">
                        <p class="truncate text-base font-black text-white">${esc(m.shop_name)}</p>
                        <p class="truncate text-xs font-semibold ${openNow ? "text-emerald-400" : "text-red-300"}">${esc(dispCity)}${distR != null ? ` · ${distR} km` : ""}${m.open_time && m.close_time ? ` · ${esc(m.open_time)}–${esc(m.close_time)}` : ""}</p>
                      </div>
                      <div class="shrink-0 text-right space-y-1">
                        <span class="inline-block rounded-full bg-red-600/20 px-2.5 py-1 text-[10px] font-black text-red-300">${cnt} ${cnt === 1 ? "Item" : "Items"}</span>
                        <p class="text-[11px] font-black ${openNow ? "text-emerald-400" : "text-red-400"}">${openNow ? "View Store →" : "Closed"}</p>
                      </div>
                    </div>
                    ${q ? (() => {
                      const hits = (shopItemsMap[m.id] || []).filter((it) => String(it.name || "").toLowerCase().includes(q) || String(it.category || "").toLowerCase().includes(q)).slice(0, 4);
                      return hits.length > 0 ? `<div class="flex flex-wrap gap-1.5 px-4 pb-3.5">${hits.map((it) => `<span class="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">✓ ${esc(it.name)} · ₹${esc(it.price)}</span>`).join("")}</div>` : "";
                    })() : ""}
                  </button>`;
                })
                .join("")
        }
      </div>`;
  }

  // Inside Store View (Big Hero Cover Banner + Rich Product Cards + Checkout)
  return `
    ${renderKiranaRadarInlineCss()}
    <div class="mx-auto w-full max-w-xl px-3 py-3 pb-28 space-y-3">
      ${topSearchRow}
      ${liveBanner}
      <div class="flex items-center justify-between gap-2">
        <button id="apk-allshops" type="button" class="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-black text-white">← All Stores</button>
        <span class="text-[11px] font-bold text-red-300">${filteredItems.length} ${filteredItems.length === 1 ? "Item" : "Items"}</span>
      </div>
      ${(() => {
        const selOpen = isShopOpen(selectedShop);
        const selCity = resolveKiranaCity(selectedShop);
        return `<div class="overflow-hidden rounded-3xl border ${selOpen ? "border-red-500/45" : "border-red-500/75"} bg-slate-900 shadow-lg">
          <div class="relative">
            ${
              selectedShop.shop_image_url
                ? `<img src="${esc(selectedShop.shop_image_url)}" alt="${esc(selectedShop.shop_name)}" class="h-48 w-full object-cover ${selOpen ? "" : "grayscale brightness-75"}"/>`
                : `<div class="flex h-40 w-full items-center justify-center bg-gradient-to-br from-red-950/60 via-slate-900 to-slate-950 text-5xl ${selOpen ? "" : "grayscale"}">🛒</div>`
            }
            ${!selOpen ? `<div class="absolute inset-0 flex items-center justify-center bg-slate-950/55"><span class="rounded-2xl border-2 border-red-400 bg-red-600/95 px-5 py-2 text-sm font-black uppercase tracking-widest text-white shadow-2xl">${esc(getKiranaClosedLabel(selectedShop))}</span></div>` : ""}
          </div>
          <div class="flex items-center justify-between gap-2 p-3.5">
            <div class="min-w-0 space-y-0.5">
              <p class="truncate text-base font-black text-white">${esc(selectedShop.shop_name)}</p>
              <p class="truncate text-xs font-semibold ${selOpen ? "text-emerald-400" : "text-red-400"}">${selOpen ? "● Open Now" : esc("● " + getKiranaClosedLabel(selectedShop))} · ${esc(selCity)} · ${distKm} km · Deliv ₹${calcKiranaDeliveryFee(distKm)}</p>
              ${!selOpen ? `<p class="mt-1 rounded-xl border border-red-500/35 bg-red-950/35 px-2.5 py-1 text-[10px] font-bold text-red-200">🔒 Store is currently closed. Add to Cart is blocked.</p>` : ""}
            </div>
            ${selectedShop.phone ? `<a href="tel:${esc(selectedShop.phone)}" class="shrink-0 rounded-xl bg-red-600 px-3 py-2 text-[11px] font-black text-white">📞 Call</a>` : ""}
          </div>
        </div>`;
      })()}

      ${
        categories.length > 0
          ? `<div class="flex gap-1.5 overflow-x-auto pb-1">
              ${["all", ...categories].map((cat) => `<button type="button" data-apkcat="${esc(cat)}" class="shrink-0 rounded-full px-3 py-1.5 text-[11px] font-black ${s.categoryFilter.toLowerCase() === cat.toLowerCase() ? "bg-red-600 text-white" : "border border-slate-700 bg-slate-900 text-slate-300"}">${cat === "all" ? "All Items" : esc(cat)}</button>`).join("")}
            </div>`
          : ""
      }

      <div class="space-y-2.5">
        ${
          filteredItems.length === 0
            ? `<div class="rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">No Kirana items match this filter.</div>`
            : filteredItems
                .map((it) => {
                  const qn = Number(s.cart[it.id] || 0);
                  const minQ = Math.max(1, Number(it.min_qty || 1));
                  const oos = Boolean(it.is_out_of_stock);
                  return `
                    <div class="surface-card rounded-3xl border ${oos ? "border-red-500/30 opacity-75" : "border-slate-800"} bg-slate-900 p-3.5 space-y-2">
                      <div class="flex gap-3">
                        <div class="min-w-0 flex-1 space-y-1">
                          <div class="flex flex-wrap items-center gap-1.5">
                            ${it.category ? `<span class="rounded-full bg-red-600/20 px-2 py-0.5 text-[9px] font-black text-red-300">${esc(it.category)}</span>` : ""}
                            ${oos ? `<span class="rounded-full bg-red-500/20 px-2 py-0.5 text-[9px] font-black text-red-300">SOLD OUT</span>` : ""}
                          </div>
                          <p class="text-sm font-black text-white">${esc(it.name)}</p>
                          ${it.description ? `<p class="line-clamp-2 text-[10px] text-slate-400">${esc(it.description)}</p>` : ""}
                          <p class="text-[10px] text-slate-400">${esc(it.unit || "1 pack")} · Min Qty: ${minQ}</p>
                        </div>
                        ${it.image_url ? `<img src="${esc(it.image_url)}" class="h-20 w-20 shrink-0 rounded-2xl object-cover ${oos ? "grayscale" : ""}"/>` : `<div class="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-slate-800 text-2xl">🛍️</div>`}
                      </div>
                      <div class="flex items-center justify-between pt-1">
                        <span class="font-mono text-base font-black text-emerald-400">₹${esc(it.price)}</span>
                        ${
                          !isShopOpen(selectedShop)
                            ? `<button type="button" disabled class="cursor-not-allowed rounded-xl border border-red-500/40 bg-red-950/45 px-3 py-1.5 text-[10px] font-black text-red-300 opacity-85">CLOSED</button>`
                            : oos
                            ? `<span class="rounded-xl border border-red-500/35 bg-red-950/40 px-3 py-1.5 text-[10px] font-black text-red-300">Out of Stock</span>`
                            : qn > 0
                            ? `<div class="flex items-center gap-2 rounded-xl border border-red-500 bg-red-600/20 px-2.5 py-1 text-xs font-black text-red-200"><button type="button" data-apkdec="${esc(it.id)}" data-kmin="${minQ}">−</button><span>${qn}</span><button type="button" data-apkinc="${esc(it.id)}">+</button></div>`
                            : `<button type="button" data-apkadd="${esc(it.id)}" data-kmin="${minQ}" class="rounded-xl bg-red-600 px-4 py-1.5 text-xs font-black text-white">ADD +</button>`
                        }
                      </div>
                    </div>`;
                })
                .join("")
        }
      </div>

      ${
        cartRows.length > 0
          ? `<div class="rounded-3xl border-2 border-red-500/55 bg-slate-950 p-4 space-y-3 text-xs shadow-2xl">
              <div class="space-y-1">
                <div class="flex justify-between text-slate-300"><span>Items (${cartRows.length})</span><b class="text-white">₹${itemsTotal.toFixed(0)}</b></div>
                <div class="flex justify-between text-amber-300"><span>Delivery Fee (Customer Pays · ${distKm} km)</span><b>₹${custDelivFee.toFixed(0)}</b></div>
                ${(() => {
                  const pMin = 15;
                  const dMin = Math.max(10, Math.ceil(distKm * 4));
                  const totMin = pMin + dMin;
                  return `<div class="flex justify-between text-sky-300"><span>⏱ Est. Arrival (Pack ${pMin}m + Travel ${dMin}m)</span><b>~${totMin} min</b></div>`;
                })()}
                <div class="flex justify-between border-t border-slate-800 pt-2 text-sm font-black text-white"><span>Grand Total</span><span class="font-mono text-emerald-400">₹${grandTotal.toFixed(0)}</span></div>
              </div>
              <div class="space-y-1.5">
                <div class="flex items-center justify-between">
                  <label class="text-[10px] font-bold uppercase text-slate-400">Delivery Address *</label>
                  ${s.savedAddresses.length > 0 ? `<button type="button" id="apk-savedaddr-btn" class="text-[10px] font-black text-red-300">📍 Saved Addresses (${s.savedAddresses.length})</button>` : ""}
                </div>
                <input id="apk-addr" value="${esc(addrDisplay)}" placeholder="Full delivery address *" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white"/>
                <input id="apk-note" value="${esc(s.note)}" placeholder="Delivery instruction (optional)" class="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-[11px] text-white"/>
              </div>
              ${s.addrPickerOpen ? `<div class="space-y-1.5 rounded-2xl border border-red-500/40 bg-slate-900 p-2.5">${s.savedAddresses.map((a) => `<button type="button" data-apkpicksa="${esc(a.id)}" class="block w-full rounded-xl bg-slate-950 p-2 text-left text-[11px]"><b class="text-red-300">${esc(a.location_type || a.label || "Saved")} · ${esc(a.title_tag || a.recipient_name || "")}</b><br/><span class="text-slate-300">${esc(a.full_address)}</span></button>`).join("")}</div>` : ""}
              <div class="grid grid-cols-2 gap-2">
                <button type="button" data-apkpm="cod" class="rounded-xl py-2.5 font-black ${s.payMode === "cod" ? "bg-red-600 text-white" : "border border-slate-700 text-slate-300"}">Cash on Delivery</button>
                <button type="button" data-apkpm="online_paid" class="rounded-xl py-2.5 font-black ${s.payMode === "online_paid" ? "bg-emerald-500 text-slate-950" : "border border-slate-700 text-slate-300"}">Pay Online (UPI)</button>
              </div>
              ${
                s.payMode === "online_paid" && selectedShop.upi_id
                  ? `<div class="rounded-2xl border border-emerald-500/40 bg-emerald-950/25 p-3 text-center space-y-2">
                      ${qrUrl ? `<div class="mx-auto inline-block rounded-2xl bg-white p-2"><img src="${qrUrl}" class="h-36 w-36"/></div>` : ""}
                      <p class="text-[11px] text-emerald-300">Pay ₹${grandTotal.toFixed(0)} to <b class="font-mono text-white">${esc(selectedShop.upi_id)}</b></p>
                      <div class="grid grid-cols-2 gap-2">
                        <button type="button" id="apk-copyupi" class="rounded-lg border border-emerald-500/40 py-2 text-[10px] font-bold text-emerald-300">Copy UPI ID</button>
                        <a href="${upiManualUri}" class="rounded-lg bg-sky-500/20 border border-sky-500/40 py-2 text-[10px] font-bold text-sky-300">Enter Amt in UPI</a>
                      </div>
                      <input id="apk-utr" value="${esc(s.utr)}" placeholder="Enter 12-digit UTR Number *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-white"/>
                      <label class="flex cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-[11px]">
                        <span class="truncate ${s.proofFile ? "font-bold text-emerald-300" : "text-slate-400"}">${s.proofFile ? `✓ ${esc(s.proofFile.name)}` : "Upload Payment Screenshot (Optional)"}</span>
                        <span class="rounded bg-emerald-500 px-2 py-0.5 text-[10px] font-black text-slate-950">Browse</span>
                        <input id="apk-proof" type="file" accept="image/*" class="hidden"/>
                      </label>
                    </div>`
                  : ""
              }
              ${!isShopOpen(selectedShop)
                ? `<button type="button" disabled class="w-full cursor-not-allowed rounded-2xl border border-red-500/45 bg-red-950/50 py-3.5 text-sm font-black text-red-300">🔒 ${esc(getKiranaClosedLabel(selectedShop))} — Ordering Blocked</button>`
                : `<button id="apk-place" type="button" ${s.placing ? "disabled" : ""} class="w-full rounded-2xl bg-red-600 py-3.5 text-sm font-black text-white shadow-lg disabled:opacity-50">${s.placing ? "Placing Order..." : `Place Kirana Order · ₹${grandTotal.toFixed(0)}`}</button>`}
            </div>`
          : ""
      }
    </div>${renderKiranaCancelModalHtml()}`;
}

export function bindCustomerKiranaEvents(
  sb: SupabaseClient,
  profile: any,
  pickup: { lat: number; lng: number; address: string } | null,
  toast: (m: string) => void,
  render: () => void
) {
  const s = custKiranaState;
  document.getElementById("apk-ov-close")?.addEventListener("click", () => {
    const active = s.orders.find((o) => ACTIVE_STATUSES.includes(o.status));
    if (active) s.overlayDismissedOrderId = active.id;
    render();
  });
  document.getElementById("apk-open-live")?.addEventListener("click", () => {
    s.overlayDismissedOrderId = "";
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-apktrack]").forEach((b) => {
    b.onclick = () => {
      s.overlayDismissedOrderId = "";
      void refreshCustomerKirana(sb, profile.id).then(render);
    };
  });
  document.querySelectorAll<HTMLFormElement>("[data-apk-chat]").forEach((f) => {
    f.onsubmit = async (e) => {
      e.preventDefault();
      const oid = f.dataset.apkChat || "";
      const inp = f.querySelector<HTMLInputElement>('input[name="msg"]');
      const txt = inp?.value.trim() || "";
      if (!oid || !txt) return;
      if (inp) inp.value = "";
      const ins = await sb.from("food_messages").insert({ order_id: oid, sender_id: profile.id, message: txt });
      if (ins.error) { toast(ins.error.message); return; }
      await refreshCustomerKirana(sb, profile.id);
      render();
    };
  });
  const srch = document.getElementById("apk-search") as HTMLInputElement | null;
  if (srch) {
    srch.oninput = () => {
      const pos = srch.selectionStart || srch.value.length;
      s.searchQ = srch.value;
      render();
      const n = document.getElementById("apk-search") as HTMLInputElement | null;
      if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch {} }
    };
  }
  document.getElementById("apk-gps")?.addEventListener("click", () => {
    s.cityFilter = "auto";
    try { localStorage.setItem("crwo_kirana_city_v1", "auto"); } catch {}
    s.selectedShopId = "";
    toast("Refreshing nearby Kirana stores...");
    void refreshCustomerKirana(sb, profile.id).then(render);
  });
  document.getElementById("apk-city")?.addEventListener("change", (e) => {
    s.cityFilter = (e.target as HTMLSelectElement).value;
    try { localStorage.setItem("crwo_kirana_city_v1", s.cityFilter); } catch {}
    s.selectedShopId = "";
    render();
  });
  document.getElementById("apk-hist-btn")?.addEventListener("click", () => {
    s.viewMode = s.viewMode === "history" ? "store" : "history";
    render();
    if (s.viewMode === "history") void refreshCustomerKirana(sb, profile.id).then(render);
  });
  document.getElementById("apk-back-stores")?.addEventListener("click", () => { s.viewMode = "store"; render(); });
  document.getElementById("apk-allshops")?.addEventListener("click", () => { s.selectedShopId = ""; s.categoryFilter = "all"; s.cart = {}; render(); });
  document.querySelectorAll<HTMLElement>("[data-apkshop]").forEach((b) => {
    b.onclick = async () => {
      s.selectedShopId = b.dataset.apkshop || "";
      s.categoryFilter = "all";
      s.searchQ = "";
      s.cart = {};
      s.items = s.allItems.filter((it: any) => it.merchant_id === s.selectedShopId);
      render();
      await refreshCustomerKirana(sb, profile.id);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apkcat]").forEach((b) => { b.onclick = () => { s.categoryFilter = b.dataset.apkcat || "all"; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-apkadd]").forEach((b) => {
    b.onclick = () => {
      const sh = s.shops.find((x) => x.id === s.selectedShopId);
      if (!isShopOpen(sh)) { toast(`${sh?.shop_name || "Kirana store"} is currently CLOSED.`); return; }
      s.cart[b.dataset.apkadd || ""] = Number(b.dataset.kmin || 1);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apkinc]").forEach((b) => {
    b.onclick = () => {
      const sh = s.shops.find((x) => x.id === s.selectedShopId);
      if (!isShopOpen(sh)) { toast(`${sh?.shop_name || "Kirana store"} is currently CLOSED.`); return; }
      const id = b.dataset.apkinc || "";
      s.cart[id] = Number(s.cart[id] || 0) + 1;
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apkdec]").forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.apkdec || "";
      const minQ = Number(b.dataset.kmin || 1);
      const nxt = Number(s.cart[id] || 0) - 1;
      s.cart[id] = nxt < minQ ? 0 : nxt;
      render();
    };
  });
  document.getElementById("apk-savedaddr-btn")?.addEventListener("click", () => { s.addrPickerOpen = !s.addrPickerOpen; render(); });
  document.querySelectorAll<HTMLElement>("[data-apkpicksa]").forEach((b) => {
    b.onclick = () => {
      const sa = s.savedAddresses.find((x) => x.id === b.dataset.apkpicksa);
      if (sa) {
        s.dropAddr = sa.full_address || "";
        s.dropLat = sa.lat != null ? Number(sa.lat) : null;
        s.dropLng = sa.lng != null ? Number(sa.lng) : null;
        s.addrPickerOpen = false;
        render();
      }
    };
  });
  document.getElementById("apk-addr")?.addEventListener("input", (e) => { s.dropAddr = (e.target as HTMLInputElement).value; });
  document.getElementById("apk-note")?.addEventListener("input", (e) => { s.note = (e.target as HTMLInputElement).value; });
  document.getElementById("apk-utr")?.addEventListener("input", (e) => { s.utr = (e.target as HTMLInputElement).value; });
  document.getElementById("apk-proof")?.addEventListener("change", (e) => { s.proofFile = (e.target as HTMLInputElement).files?.[0] || null; render(); });
  document.querySelectorAll<HTMLElement>("[data-apkpm]").forEach((b) => { b.onclick = () => { s.payMode = b.dataset.apkpm as any; render(); }; });
  document.getElementById("apk-copyupi")?.addEventListener("click", () => {
    const sh = s.shops.find((x) => x.id === s.selectedShopId);
    if (sh?.upi_id) { void navigator.clipboard.writeText(sh.upi_id); toast(`UPI copied: ${sh.upi_id}`); }
  });
  document.getElementById("apk-place")?.addEventListener("click", async () => {
    if (s.placing) return;
    const sh = s.shops.find((x) => x.id === s.selectedShopId);
    if (!sh) return;
    if (!isShopOpen(sh)) {
      toast(`${sh.shop_name || "Kirana store"} is currently CLOSED — cannot place order.`);
      render();
      return;
    }
    const liveEx = s.orders.find((o) => ACTIVE_STATUSES.includes(o.status));
    if (liveEx) {
      toast("You already have an active Kirana order. Complete or cancel it first.");
      s.overlayDismissedOrderId = ""; render(); return;
    }
    const addr = (s.dropAddr || pickup?.address || "").trim();
    if (!addr) { toast("Please enter delivery address."); return; }
    if (s.payMode === "online_paid" && !s.utr.trim()) { toast("Enter 12-digit UTR number."); return; }
    const shopItems = s.allItems.filter((it) => it.merchant_id === sh.id);
    const cartRows = shopItems.filter((it) => Number(s.cart[it.id] || 0) > 0);
    if (cartRows.length === 0) return;
    s.placing = true; render();
    try {
      let payment_proof_path: string | null = null;
      if (s.payMode === "online_paid" && s.proofFile) {
        const sp = `${profile.id}/kirana-${Date.now()}.jpg`;
        const up = await sb.storage.from("payment-proofs").upload(sp, s.proofFile, { upsert: true });
        if (!up.error) payment_proof_path = sp;
      }
      const pLat = s.dropLat ?? pickup?.lat ?? null;
      const pLng = s.dropLng ?? pickup?.lng ?? null;
      const dKm = pLat != null && pLng != null && sh.shop_lat && sh.shop_lng ? hKm(pLat, pLng, sh.shop_lat, sh.shop_lng) : 1.5;
      const itemsTotal = cartRows.reduce((sum, it) => sum + Number(it.price || 0) * Number(s.cart[it.id]), 0);
      const dFee = calcKiranaDeliveryFee(dKm);
      const prepMin = 15;
      const delivMin = Math.max(10, Math.ceil(dKm * 4));
      const estDeliveryMin = prepMin + delivMin;
      const ins = await sb.from("commerce_orders").insert({
        order_type: "grocery",
        customer_id: profile.id,
        merchant_id: sh.id,
        items_json: cartRows.map((it) => ({ id: it.id, name: it.name, price: Number(it.price), qty: Number(s.cart[it.id]), unit: it.unit })),
        items_total: itemsTotal,
        delivery_fee: dFee,
        customer_delivery_fee: dFee,
        drop_fee: dFee,
        pickup_fee: Math.round(Number(s.settings.pickup_per_km || 5)),
        total_amount: itemsTotal + dFee,
        distance_km: dKm,
        expected_prep_min: prepMin,
        estimated_delivery_min: estDeliveryMin,
        pickup_address: [sh.shop_name, sh.city_village, sh.pin_code].filter(Boolean).join(", "),
        pickup_lat: sh.shop_lat || null,
        pickup_lng: sh.shop_lng || null,
        drop_address: addr,
        drop_lat: pLat,
        drop_lng: pLng,
        delivery_note: s.note.trim() || null,
        pickup_otp: String(Math.floor(1000 + Math.random() * 9000)),
        drop_otp: String(Math.floor(1000 + Math.random() * 9000)),
        payment_mode: s.payMode,
        payment_utr: s.payMode === "online_paid" ? s.utr.trim() : null,
        payment_proof_path,
        status: "received",
      });
      if (ins.error) { toast(ins.error.message); return; }
      s.cart = {}; s.utr = ""; s.note = ""; s.proofFile = null; s.overlayDismissedOrderId = ""; s.viewMode = "history";
      toast("Kirana order placed! 🛒");
      await refreshCustomerKirana(sb, profile.id);
    } finally {
      s.placing = false; render();
    }
  });
  document.querySelectorAll<HTMLElement>("[data-apkcanc]").forEach((b) => {
    b.onclick = () => {
      const oid = b.dataset.apkcanc || "";
      if (!oid) return;
      s.cancelModalOrderId = oid;
      const co = s.orders.find((o) => o.id === oid);
      if (co) {
        const t = getKiranaCancelTiming(co);
        s.cancelReason = t.phase === "instant" ? "Changed my mind" : t.phase === "delayed" ? "Order delayed (2x ETA exceeded)" : "";
      }
      render();
      stopKiranaCancelTicker();
      kiranaCancelTickTimer = window.setInterval(() => {
        if (!s.cancelModalOrderId) { stopKiranaCancelTicker(); return; }
        const cur = s.orders.find((o) => o.id === s.cancelModalOrderId);
        if (!cur) { stopKiranaCancelTicker(); return; }
        const tNow = getKiranaCancelTiming(cur);
        const cdEl = document.getElementById("apk-canc-countdown");
        const elEl = document.getElementById("apk-canc-elapsed");
        if (elEl) elEl.textContent = formatKiranaClock(tNow.elapsedSec);
        if (cdEl) {
          cdEl.textContent = tNow.phase === "instant"
            ? formatKiranaClock(tNow.graceRemSec)
            : tNow.phase === "locked"
              ? formatKiranaClock(tNow.unlockRemSec)
              : "₹0 FREE";
        }
        // Full re-render when crossing phase boundary (instant -> locked -> delayed)
        if ((tNow.phase === "locked" && tNow.elapsedSec === 60) || (tNow.phase === "delayed" && tNow.elapsedSec === tNow.unlockSec)) {
          render();
        }
      }, 1000);
    };
  });
  document.getElementById("apk-canc-close")?.addEventListener("click", () => {
    stopKiranaCancelTicker();
    s.cancelModalOrderId = "";
    s.cancelReason = "";
    render();
  });
  document.getElementById("apk-canc-no")?.addEventListener("click", () => {
    stopKiranaCancelTicker();
    s.cancelModalOrderId = "";
    s.cancelReason = "";
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-apk-canc-opt]").forEach((btn) => {
    btn.onclick = () => {
      if ((btn as HTMLButtonElement).disabled) return;
      s.cancelReason = btn.dataset.apkCancOpt || "";
      render();
    };
  });
  document.getElementById("apk-canc-yes")?.addEventListener("click", async () => {
    const oid = s.cancelModalOrderId;
    const co = s.orders.find((o) => o.id === oid);
    if (!oid || !co || s.cancelBusy) return;
    const t = getKiranaCancelTiming(co);
    const { all } = getKiranaCancelOptions(t);
    const validSel = all.find((o) => o.value === s.cancelReason && o.active);
    if (!validSel) {
      toast(t.phase === "locked" ? `Cancellation is locked — available after ${t.unlockMin} min.` : "Please select an active cancellation reason.");
      return;
    }
    s.cancelBusy = true;
    render();
    try {
      const r = await sb.rpc("customer_cancel_grocery_order", { p_order_id: oid, p_reason: validSel.value });
      if (r.error || (r.data && !r.data.ok)) {
        toast(r.error?.message || r.data?.error || "Could not cancel the order.");
        return;
      }
      stopKiranaCancelTicker();
      s.cancelModalOrderId = "";
      s.cancelReason = "";
      toast("Kirana order cancelled successfully — ₹0 fee!");
      await refreshCustomerKirana(sb, profile.id);
    } finally {
      s.cancelBusy = false;
      render();
    }
  });
  document.querySelectorAll<HTMLElement>("[data-apkrate]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("commerce_orders").update({ customer_rating: Number(b.dataset.stars || 5) }).eq("id", b.dataset.apkrate || "");
      toast("Thanks for rating! ★");
      await refreshCustomerKirana(sb, profile.id); render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apkreorder]").forEach((b) => {
    b.onclick = () => {
      const o = s.orders.find((x) => x.id === b.dataset.apkreorder);
      if (!o) return;
      const shRe = s.shops.find((x) => x.id === o.merchant_id);
      if (!isShopOpen(shRe)) { toast(`${shRe?.shop_name || "Kirana store"} is currently CLOSED.`); return; }
      s.selectedShopId = o.merchant_id;
      s.cart = {};
      (Array.isArray(o.items_json) ? o.items_json : []).forEach((it: any) => { if (it.id) s.cart[it.id] = Number(it.qty || 1); });
      s.viewMode = "store";
      toast("Items added to cart from previous order!");
      render();
    };
  });
}
