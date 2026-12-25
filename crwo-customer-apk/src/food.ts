import type { SupabaseClient } from "@supabase/supabase-js";

export const custFoodApkState = {
  loaded: false,
  vegFilter: "all" as "all" | "veg" | "nonveg",
  categoryFilter: "all",
  cityFilter: (() => { try { return localStorage.getItem("crwo_food_city_v1") || "auto"; } catch { return "auto"; } })(),
  selectedRestId: "",
  search: "",
  restaurants: [] as any[],
  items: [] as any[],
  foodSettings: { pickup_per_km: 5, drop_per_km: 10 },
  savedAddresses: [] as any[],
  selectedAddrId: "",
  cartMerchantId: "",
  cart: [] as Array<{ item_id: string; name: string; price: number; qty: number; is_veg: boolean; prep_time_min: number }>,
  dropAddr: "",
  cookingNote: "",
  payMode: "cod" as "cod" | "online",
  qrDataUrl: null as string | null,
  lastQrUri: "",
  utr: "",
  proofFile: null as File | null,
  busy: false,
  orders: [] as any[],
  riderMap: {} as Record<string, any>,
  chatMap: {} as Record<string, any[]>,
  overlayDismissedOrderId: "",
  pendingSwitchItemId: "",
  ratingBusyId: "",
  viewMode: "menu" as "menu" | "history" | "report",
  queryMap: {} as Record<string, any>,
  reportOrderId: "",
  reportReason: "Missing / Wrong item",
  reportDesc: "",
  reportFile: null as File | null,
  reportBusy: false,
  reopenOrderId: "",
  reopenNote: "",
  addrPickerOpen: false,
  cancellationPenalty: 0,
  cancelOrderId: "",
  cancelReason: "",
  cancelBusy: false,
};

let cancelTickTimer: number | null = null;

function stopCancelTimer() {
  if (cancelTickTimer !== null) {
    window.clearInterval(cancelTickTimer);
    cancelTickTimer = null;
  }
}

function getFoodCancelTiming(co: any) {
  const prepMin = Math.max(1, Number(co?.expected_prep_min || 25));
  const delivMin = Math.max(10, Math.ceil(Number(co?.distance_km || 2) * 4));
  const expectedMin = Math.max(1, Number(co?.estimated_delivery_min || 0) || prepMin + delivMin);
  const unlockMin = expectedMin * 2;
  const unlockSec = unlockMin * 60;
  const createdMs = new Date(co?.created_at || Date.now()).getTime();
  const elapsedSec = Math.max(0, Math.floor((Date.now() - createdMs) / 1000));
  const graceRemSec = Math.max(0, 60 - elapsedSec);
  const unlockRemSec = Math.max(0, unlockSec - elapsedSec);
  const phase: "instant" | "locked" | "delayed" =
    elapsedSec < 60 ? "instant" : elapsedSec < unlockSec ? "locked" : "delayed";
  return { prepMin, delivMin, expectedMin, unlockMin, unlockSec, elapsedSec, graceRemSec, unlockRemSec, phase };
}

function formatCancelClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

interface CancelOptionDef {
  value: string;
  label: string;
  hint: string;
  group: "instant" | "delayed";
  unlockAtSec: number;
  active: boolean;
  remSec: number;
}

function getFoodCancelOptions(t: ReturnType<typeof getFoodCancelTiming>): CancelOptionDef[] {
  const instantActive = t.phase === "instant";
  const instantOpts: CancelOptionDef[] = [
    { value: "Changed my mind", label: "Changed my mind", hint: "No longer needed", group: "instant", unlockAtSec: 0, active: instantActive, remSec: 0 },
    { value: "Wrong delivery address", label: "Wrong delivery address", hint: "Address entered incorrectly", group: "instant", unlockAtSec: 0, active: instantActive, remSec: 0 },
    { value: "Ordered by mistake", label: "Ordered by mistake", hint: "Placed accidentally", group: "instant", unlockAtSec: 0, active: instantActive, remSec: 0 },
  ];
  const delayedOpts: CancelOptionDef[] = [];
  if (t.unlockMin < 60) {
    delayedOpts.push({
      value: "Order delayed (2x ETA exceeded)",
      label: `Order delayed (2× ETA · ${t.unlockMin}m+)`,
      hint: "Delayed past 2× estimated time",
      group: "delayed",
      unlockAtSec: t.unlockSec,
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
      unlockAtSec: reqSec,
      active: t.elapsedSec >= reqSec,
      remSec: Math.max(0, reqSec - t.elapsedSec),
    });
  }
  return [...instantOpts, ...delayedOpts];
}

function getCancelBtnLabel(co: any): { text: string; locked: boolean } {
  const t = getFoodCancelTiming(co);
  if (t.phase === "instant") return { text: `Cancel Free (${formatCancelClock(t.graceRemSec)})`, locked: false };
  if (t.phase === "locked") return { text: `🔒 Cancel (${t.unlockMin}m)`, locked: true };
  return { text: "Cancel Order (₹0)", locked: false };
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function formatOrderDateTime(iso?: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

function getPostDeliveryStage(o: any): "active" | "cancelled" | "call" | "report" | "done" {
  const st = String(o?.status || "");
  if (st === "cancelled") return "cancelled";
  if (st !== "delivered" && st !== "completed") return "active";
  const refIso = o.delivered_at || o.created_at;
  const elapsed = Date.now() - new Date(refIso).getTime();
  if (!Number.isFinite(elapsed) || elapsed < HOUR_MS) return "call";
  if (elapsed < DAY_MS) return "report";
  return "done";
}

function isReplyVisible24h(q: any): boolean {
  if (!q || !q.admin_reply) return false;
  const ref = q.replied_at || q.created_at;
  const elapsed = Date.now() - new Date(ref).getTime();
  return Number.isFinite(elapsed) && elapsed < DAY_MS;
}

function calcFoodGst(sub: number, merc?: any | null): { rate: number; amount: number } {
  const hasGstin = Boolean(merc && String(merc.gstin || "").trim().length >= 5);
  return hasGstin ? { rate: 5, amount: Math.round(sub * 0.05) } : { rate: 0, amount: 0 };
}

function getIstMinutesNow(): number {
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

function isShopWithinHours(merc: any): boolean {
  const open = String(merc?.open_time || "").trim();
  const close = String(merc?.close_time || "").trim();
  if (!open || !close || !/^\d{2}:\d{2}$/.test(open) || !/^\d{2}:\d{2}$/.test(close)) return true;
  const cur = getIstMinutesNow();
  const [oh, om] = open.split(":").map(Number);
  const [ch, cm] = close.split(":").map(Number);
  const oMin = oh * 60 + om;
  const cMin = ch * 60 + cm;
  if (oMin <= cMin) return cur >= oMin && cur <= cMin;
  return cur >= oMin || cur <= cMin;
}

function isFoodMerchantOpenNow(merc: any): boolean {
  if (!merc) return false;
  if (merc.is_permanently_blocked) return false;
  if (merc.temp_block_until && new Date(merc.temp_block_until).getTime() > Date.now()) return false;
  if (!merc.is_online) return false;
  return isShopWithinHours(merc);
}

function getMerchantClosedLabel(merc: any): string {
  if (!merc) return "CLOSED";
  if (!merc.is_online) return "CLOSED · Offline";
  if (!isShopWithinHours(merc)) return merc.open_time ? `CLOSED · Opens ${merc.open_time}` : "CLOSED · Shift Ended";
  return "CLOSED";
}

function normCityName(c: unknown): string {
  return String(c ?? "").trim().replace(/\s+/g, " ");
}

function resolveMerchantCity(merc: any, allMercs: any[]): string {
  const direct = normCityName(merc?.city_village);
  if (direct) return direct;
  if (merc && isValidLatLng(merc.shop_lat, merc.shop_lng)) {
    let best = "";
    let bestD = Infinity;
    for (const o of allMercs) {
      const oc = normCityName(o?.city_village);
      if (!oc || !isValidLatLng(o?.shop_lat, o?.shop_lng)) continue;
      const dd = hKm(Number(merc.shop_lat), Number(merc.shop_lng), Number(o.shop_lat), Number(o.shop_lng));
      if (dd <= 15 && dd < bestD) { bestD = dd; best = oc; }
    }
    if (best) return best;
  }
  return "";
}

function getSavedDefaultGpsCity(): string {
  try {
    const raw = localStorage.getItem("crwo_default_gps_v1");
    if (!raw) return "";
    return normCityName(JSON.parse(raw)?.city);
  } catch { return ""; }
}

export function hydrateFoodCache() {
  try {
    const raw = localStorage.getItem("crwo_cached_food_v1");
    if (!raw) return;
    const j = JSON.parse(raw);
    if (Array.isArray(j?.restaurants)) custFoodApkState.restaurants = j.restaurants;
    if (Array.isArray(j?.items)) custFoodApkState.items = j.items;
    if (j?.foodSettings) custFoodApkState.foodSettings = j.foodSettings;
    if (custFoodApkState.restaurants.length > 0) custFoodApkState.loaded = true;
  } catch {}
}

async function autoDetectUtr12(file: File): Promise<string | null> {
  const match12 = (text: string): string | null => {
    const labeled = text.match(/(?:utr|ref|upi|txn|transaction|rrn)[^\d]{0,20}(\d{12})\b/i);
    if (labeled?.[1]) return labeled[1];
    const any12 = text.match(/\b(\d{12})\b/);
    return any12?.[1] || null;
  };
  try {
    const TD = (window as any).TextDetector;
    if (typeof TD === "function") {
      const bmp = await createImageBitmap(file);
      const det = new TD();
      const blocks = await det.detect(bmp);
      const full = (blocks || []).map((b: any) => b.rawValue || "").join(" ");
      const hit = match12(full);
      if (hit) return hit;
    }
  } catch {}
  try {
    if (!(window as any).Tesseract) {
      await new Promise<void>((res, rej) => {
        const s = document.createElement("script");
        s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
        s.onload = () => res();
        s.onerror = () => rej(new Error("OCR unavailable"));
        document.head.appendChild(s);
      });
    }
    const T = (window as any).Tesseract;
    if (T?.recognize) {
      const r = await T.recognize(file, "eng");
      return match12(String(r?.data?.text || ""));
    }
  } catch {}
  return null;
}

function foodOrderCode(order: any, merchantPhone?: string | null): string {
  if (order?.order_code) return String(order.order_code);
  const digits = String(merchantPhone || "").replace(/\D/g, "");
  const last4 = digits.length >= 4 ? digits.slice(-4) : "0000";
  const seq = Number(order?.food_order_num || 1);
  return `CF${last4}${String(seq).padStart(3, "0")}`;
}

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

async function compressFoodProof(file: File): Promise<Blob | File> {
  try {
    const bmp = await createImageBitmap(file);
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(bmp.width || 1, bmp.height || 1));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), "image/jpeg", 0.8)
    );
    return blob || file;
  } catch {
    return file;
  }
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
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export async function refreshCustomerFoodApk(sb: SupabaseClient, customerId?: string) {
  const tasks: Promise<any>[] = [
    sb.from("merchants").select("*").eq("service_type", "food").eq("is_approved", true).order("shop_name", { ascending: true }),
    sb.from("merchant_items").select("*").eq("service_type", "food").eq("is_published", true).order("created_at", { ascending: false }),
    sb.from("food_settings").select("pickup_per_km, drop_per_km").eq("id", "default").maybeSingle(),
  ];
  if (customerId) {
    tasks.push(sb.from("commerce_orders").select("*").eq("order_type", "food").eq("customer_id", customerId).order("created_at", { ascending: false }).limit(25));
    tasks.push(sb.from("customer_addresses").select("*").eq("customer_id", customerId).order("created_at", { ascending: false }));
    tasks.push(sb.from("support_messages").select("*").eq("user_id", customerId).eq("category", "food").order("created_at", { ascending: false }).limit(40));
    tasks.push(sb.from("profiles").select("food_cancellation_penalty").eq("id", customerId).maybeSingle());
  }
  const res = await Promise.all(tasks);
  custFoodApkState.restaurants = res[0]?.data || [];
  custFoodApkState.items = res[1]?.data || [];
  if (res[2]?.data) {
    custFoodApkState.foodSettings = {
      pickup_per_km: Number(res[2].data.pickup_per_km || 5),
      drop_per_km: Number(res[2].data.drop_per_km || 10),
    };
  }
  if (res[3]?.data) custFoodApkState.orders = res[3].data;
  if (res[4]?.data) custFoodApkState.savedAddresses = res[4].data;
  if (res[5]?.data) {
    const qMap: Record<string, any> = {};
    (res[5].data as any[]).forEach((q: any) => {
      if (q?.order_id && !qMap[q.order_id]) qMap[q.order_id] = q;
    });
    custFoodApkState.queryMap = qMap;
  }
  if (res[6]?.data) {
    custFoodApkState.cancellationPenalty = Math.max(0, Number(res[6].data.food_cancellation_penalty || 0));
  }

  const rIds = Array.from(new Set(custFoodApkState.orders.map((o) => o.rider_id).filter(Boolean)));
  if (rIds.length > 0) {
    const rp = await sb.from("profiles").select("id, full_name, phone, avatar_url, vehicle_type, vehicle_number").in("id", rIds);
    (rp.data || []).forEach((u: any) => {
      custFoodApkState.riderMap[u.id] = u;
    });
  }
  const activeOids = custFoodApkState.orders
    .filter((o) => o.rider_id && !["delivered", "completed", "cancelled"].includes(o.status))
    .map((o) => o.id);
  if (activeOids.length > 0) {
    const cm = await sb.from("food_messages").select("*").in("order_id", activeOids).order("created_at", { ascending: true });
    const nextMap: Record<string, any[]> = {};
    (cm.data || []).forEach((msg: any) => {
      (nextMap[msg.order_id] = nextMap[msg.order_id] || []).push(msg);
    });
    custFoodApkState.chatMap = nextMap;
  }
  custFoodApkState.loaded = true;
  try {
    localStorage.setItem("crwo_cached_food_v1", JSON.stringify({
      restaurants: custFoodApkState.restaurants,
      items: custFoodApkState.items,
      foodSettings: custFoodApkState.foodSettings,
    }));
  } catch {}
}

export function renderCustomerFoodTabHtml(pickup: { lat: number; lng: number; address?: string } | null): string {
  const mMap: Record<string, any> = {};
  custFoodApkState.restaurants.forEach((m) => {
    mMap[m.id] = m;
  });
  const cityMap: Record<string, string> = {};
  custFoodApkState.restaurants.forEach((m) => {
    const raw = resolveMerchantCity(m, custFoodApkState.restaurants);
    if (raw) {
      const key = raw.toLowerCase();
      if (!cityMap[key]) cityMap[key] = raw;
    }
  });
  const savedGpsCity = getSavedDefaultGpsCity();
  if (savedGpsCity && !cityMap[savedGpsCity.toLowerCase()]) {
    cityMap[savedGpsCity.toLowerCase()] = savedGpsCity;
  }
  const cities = Object.values(cityMap).sort((a, b) => a.localeCompare(b));

  const rawSelAddr = custFoodApkState.savedAddresses.find((a) => a.id === custFoodApkState.selectedAddrId) || null;
  const selAddr = rawSelAddr && isValidLatLng(rawSelAddr.lat, rawSelAddr.lng) ? rawSelAddr : null;
  const validPickup = pickup && isValidLatLng(pickup.lat, pickup.lng) ? pickup : null;
  const refLat = selAddr ? Number(selAddr.lat) : validPickup ? Number(validPickup.lat) : null;
  const refLng = selAddr ? Number(selAddr.lng) : validPickup ? Number(validPickup.lng) : null;

  let currentCityName = normCityName(selAddr?.city) || savedGpsCity;
  if (!currentCityName && refLat != null && refLng != null) {
    let bestDist = Infinity;
    custFoodApkState.restaurants.forEach((m) => {
      const mc = resolveMerchantCity(m, custFoodApkState.restaurants);
      if (mc && m.shop_lat && m.shop_lng) {
        const dd = hKm(refLat, refLng, m.shop_lat, m.shop_lng);
        if (dd <= 30 && dd < bestDist) {
          bestDist = dd;
          currentCityName = mc;
        }
      }
    });
  }
  if (!currentCityName && pickup?.address) {
    const pParts = String(pickup.address).split(",").map((x) => x.trim()).filter(Boolean);
    if (pParts.length >= 3) currentCityName = pParts[pParts.length - 3];
  }

  const onlineRests = custFoodApkState.restaurants.filter((mr) => {
    if (custFoodApkState.cityFilter === "auto") {
      if (refLat != null && refLng != null && isValidLatLng(mr.shop_lat, mr.shop_lng)) {
        return hKm(refLat, refLng, mr.shop_lat, mr.shop_lng) <= 30;
      }
      if (currentCityName) {
        const mc = resolveMerchantCity(mr, custFoodApkState.restaurants);
        return !mc || mc.toLowerCase() === currentCityName.toLowerCase();
      }
      return true;
    } else if (custFoodApkState.cityFilter !== "all") {
      const mc = resolveMerchantCity(mr, custFoodApkState.restaurants);
      if (mc && mc.toLowerCase() === custFoodApkState.cityFilter.trim().toLowerCase()) return true;
      if (!mc && refLat != null && refLng != null && isValidLatLng(mr.shop_lat, mr.shop_lng)) {
        return hKm(refLat, refLng, mr.shop_lat, mr.shop_lng) <= 25;
      }
      return false;
    }
    return true;
  });

  const q = custFoodApkState.search.trim().toLowerCase();
  const restItemsMap: Record<string, any[]> = {};
  custFoodApkState.items.forEach((it) => {
    if (custFoodApkState.vegFilter === "veg" && !it.is_veg) return;
    if (custFoodApkState.vegFilter === "nonveg" && it.is_veg) return;
    (restItemsMap[it.merchant_id] = restItemsMap[it.merchant_id] || []).push(it);
  });

  const visibleRests = onlineRests
    .filter((mr) => {
      const rItems = restItemsMap[mr.id] || [];
      if (custFoodApkState.vegFilter !== "all" && rItems.length === 0) return false;
      if (!q) return true;
      const restMatch =
        String(mr.shop_name || "").toLowerCase().includes(q) ||
        String(mr.city_village || "").toLowerCase().includes(q);
      if (restMatch) return true;
      return rItems.some((it) => String(it.name || "").toLowerCase().includes(q));
    })
    .sort((a, b) => {
      const ao = isFoodMerchantOpenNow(a) ? 1 : 0;
      const bo = isFoodMerchantOpenNow(b) ? 1 : 0;
      if (ao !== bo) return bo - ao;
      if (refLat != null && refLng != null && a.shop_lat && a.shop_lng && b.shop_lat && b.shop_lng) {
        return hKm(refLat, refLng, a.shop_lat, a.shop_lng) - hKm(refLat, refLng, b.shop_lat, b.shop_lng);
      }
      return String(a.shop_name || "").localeCompare(String(b.shop_name || ""));
    });

  const selectedRest = custFoodApkState.selectedRestId ? mMap[custFoodApkState.selectedRestId] || null : null;
  const restCategories = selectedRest
    ? Array.from(
        new Set(
          (restItemsMap[selectedRest.id] || [])
            .map((it) => String(it.category || "").trim())
            .filter(Boolean)
        )
      )
    : [];
  const list = selectedRest
    ? (restItemsMap[selectedRest.id] || []).filter((it) => {
        if (
          custFoodApkState.categoryFilter !== "all" &&
          String(it.category || "").trim().toLowerCase() !== custFoodApkState.categoryFilter.toLowerCase()
        ) {
          return false;
        }
        if (!q) return true;
        return (
          String(it.name || "").toLowerCase().includes(q) ||
          String(it.category || "").toLowerCase().includes(q) ||
          String(selectedRest.shop_name || "").toLowerCase().includes(q)
        );
      })
    : [];

  const myRestRatingMap: Record<string, { sum: number; cnt: number }> = {};
  custFoodApkState.orders.forEach((o) => {
    const rt = Number(o.customer_rating || 0);
    if (rt >= 1 && rt <= 5 && o.merchant_id) {
      const cur = (myRestRatingMap[o.merchant_id] = myRestRatingMap[o.merchant_id] || { sum: 0, cnt: 0 });
      cur.sum += rt;
      cur.cnt += 1;
    }
  });

  const qtyMap: Record<string, number> = {};
  custFoodApkState.cart.forEach((c) => {
    qtyMap[c.item_id] = c.qty;
  });
  const cartMerc = custFoodApkState.cartMerchantId ? mMap[custFoodApkState.cartMerchantId] : null;
  const sub = custFoodApkState.cart.reduce((s, x) => s + x.price * x.qty, 0);
  const validShopLoc = cartMerc && isValidLatLng(cartMerc.shop_lat, cartMerc.shop_lng);
  const dKm = refLat != null && refLng != null && validShopLoc ? Math.max(0.5, hKm(refLat, refLng, cartMerc.shop_lat, cartMerc.shop_lng)) : 2;
  const over30 = refLat != null && refLng != null && validShopLoc ? hKm(refLat, refLng, cartMerc.shop_lat, cartMerc.shop_lng) > 30 : false;
  const dropRate = Number(custFoodApkState.foodSettings?.drop_per_km || 10);
  const dFee = Math.max(15, Math.round(dKm * dropRate));
  const gstInfo = calcFoodGst(sub, cartMerc);
  const gst = gstInfo.amount;
  const penaltyDue = Math.max(0, Number(custFoodApkState.cancellationPenalty || 0));
  const grand = sub + gst + penaltyDue;

  if (custFoodApkState.payMode === "online" && cartMerc && cartMerc.upi_id) {
    const uri = `upi://pay?pa=${encodeURIComponent(cartMerc.upi_id)}&pn=${encodeURIComponent(cartMerc.shop_name || "Restaurant")}&am=${grand.toFixed(2)}&cu=INR&tn=CRWO+Food`;
    custFoodApkState.lastQrUri = uri;
    custFoodApkState.qrDataUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(uri)}`;
  }

  const activeFoodOrder = custFoodApkState.orders.find((o) =>
    ["received", "preparing", "ready", "assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"].includes(o.status)
  );
  const activeOrderCnt = activeFoodOrder ? 1 : 0;
  const openQueryCnt = Object.values(custFoodApkState.queryMap).filter((q: any) => q?.status === "open" || isReplyVisible24h(q)).length;

  const renderHistoryListHtml = () => {
    if (custFoodApkState.orders.length === 0) {
      return `<div class="rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center space-y-2">
        <div class="text-3xl">🍽️</div>
        <p class="text-sm font-black text-white">No Food Orders Yet</p>
        <p class="text-xs text-slate-400">Your food orders, delivery time &amp; support updates will appear here.</p>
      </div>`;
    }
    return `<div class="space-y-3">
      ${custFoodApkState.orders
        .map((o) => {
          const rdr = o.rider_id ? custFoodApkState.riderMap[o.rider_id] : null;
          const restO = mMap[o.merchant_id];
          const oCode = foodOrderCode(o, restO?.phone);
          const stage = getPostDeliveryStage(o);
          const isAct = stage === "active";
          const dtText = formatOrderDateTime(o.delivered_at || o.created_at);
          const q = custFoodApkState.queryMap[o.id] || null;
          const showReply = q && isReplyVisible24h(q);
          const isQueryOpen = q && q.status === "open";
          const isDone = o.status === "delivered" || o.status === "completed";
          const isCanc = o.status === "cancelled";
          const statusCls = isDone
            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
            : isCanc
              ? "bg-red-500/20 text-red-300 border border-red-500/35"
              : "bg-amber-500/20 text-amber-300 border border-amber-500/35";
          return `<div class="surface-card rounded-2xl border ${isAct ? "border-amber-400/50" : isCanc ? "border-red-500/35" : isDone ? "border-emerald-500/30" : "border-slate-800"} bg-slate-900 p-3.5 text-xs space-y-2.5">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-mono font-black text-amber-300">${esc(oCode)}</span>
                  <span class="rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${statusCls}">${esc(o.status.toUpperCase())}</span>
                </div>
                <p class="mt-0.5 truncate text-[11px] font-bold text-white">${esc(restO?.shop_name || "Restaurant")}</p>
                <p class="text-[10px] text-slate-400">🕒 ${esc(dtText)}${o.delivered_at ? " (Delivered)" : ""}</p>
              </div>
              <span class="shrink-0 font-mono text-sm font-black text-emerald-400">₹${esc(o.total_amount)}</span>
            </div>
            <p class="text-slate-200">${(o.items_json || []).map((i: any) => `${esc(i.name)} ×${esc(i.qty)}`).join(", ")}</p>
            <p class="text-[11px] text-slate-400">${o.payment_mode === "online_paid" ? "PAID ALREADY ✓" : "COD"} • Drop OTP: <b class="text-white">${esc(o.drop_otp)}</b></p>
            ${isCanc && o.cancel_reason ? `<p class="rounded-lg border border-red-500/35 bg-red-950/35 px-2.5 py-1.5 text-[10px] text-red-200"><b>Reason:</b> ${esc(o.cancel_reason)}</p>` : ""}
            ${o.cooking_note ? `<p class="rounded-lg bg-slate-950 px-2.5 py-1 text-[10px] text-amber-200">📝 ${esc(o.cooking_note)}</p>` : ""}
            ${isAct ? (() => {
              const cb = getCancelBtnLabel(o);
              return `<div class="grid grid-cols-2 gap-2"><button type="button" data-apf-track="${esc(o.id)}" class="rounded-xl bg-gradient-to-r from-amber-400 to-emerald-400 py-2 font-black text-slate-950">Track Live Order</button><button type="button" data-apf-open-cancel="${esc(o.id)}" class="rounded-xl border ${cb.locked ? "border-amber-500/40 bg-amber-950/30 text-amber-200" : "border-red-500/40 bg-red-950/35 text-red-300"} py-2 font-black">${esc(cb.text)}</button></div>`;
            })() : ""}

            ${
              o.status === "delivered" || o.status === "completed"
                ? `<div class="flex items-center justify-between gap-2 pt-0.5">
                    <div class="flex items-center gap-0.5">
                      ${[1, 2, 3, 4, 5]
                        .map(
                          (st) =>
                            `<button type="button" data-apf-rate="${esc(o.id)}" data-stars="${st}" class="text-base leading-none ${
                              Number(o.customer_rating || 0) >= st ? "text-amber-400" : "text-slate-600"
                            }">★</button>`
                        )
                        .join("")}
                    </div>
                    <button type="button" data-apf-reorder="${esc(o.id)}" class="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-[10px] font-black text-emerald-300">↻ Reorder</button>
                  </div>`
                : stage === "cancelled"
                ? `<button type="button" data-apf-reorder="${esc(o.id)}" class="w-full rounded-xl border border-slate-700 bg-slate-950 py-1.5 text-[10px] font-bold text-slate-300">↻ Order Again</button>`
                : ""
            }

            ${
              stage === "call" || stage === "active"
                ? rdr
                  ? `<div class="flex items-center justify-between rounded-xl bg-slate-950 p-2.5"><span class="font-bold text-white">🛵 ${esc(rdr.full_name)} ${rdr.vehicle_number ? `(${esc(rdr.vehicle_number)})` : ""}</span>${rdr.phone ? `<a href="tel:${esc(rdr.phone)}" class="rounded-lg bg-emerald-500 px-3 py-1 font-black text-slate-950">📞 Call</a>` : ""}</div>`
                  : ""
                : stage === "report"
                ? `<div class="flex items-center justify-between rounded-xl border border-amber-500/30 bg-slate-950 p-2.5 gap-2">
                    <span class="truncate text-[11px] font-semibold text-slate-300">🛵 ${esc(rdr?.full_name || "Delivery Partner")}</span>
                    ${
                      isQueryOpen
                        ? `<span class="shrink-0 rounded-lg bg-amber-500/20 px-2.5 py-1 text-[10px] font-black text-amber-300">⏳ ${Number(q.reopen_count || 0) > 0 ? "Reopened" : "Query Pending"}</span>`
                        : `<button type="button" data-apf-report="${esc(o.id)}" class="shrink-0 rounded-lg border border-red-500/45 bg-red-500/15 px-3 py-1.5 text-[10px] font-black text-red-300">⚠ Help / Report</button>`
                    }
                  </div>`
                : stage === "done"
                ? `<div class="rounded-xl border border-emerald-500/20 bg-emerald-950/20 px-3 py-2 text-center text-[11px] font-semibold text-emerald-300">🙏 Thank you for your order!</div>`
                : ""
            }

            ${
              isQueryOpen && !showReply && stage !== "report"
                ? `<div class="rounded-xl border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-[10px] text-amber-200">⏳ <b>Support Query ${Number(q.reopen_count || 0) > 0 ? "Reopened" : "Pending"}:</b> ${esc(q.reason || "Under review")}</div>`
                : ""
            }

            ${
              showReply
                ? `<div class="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3 space-y-2">
                    <div class="flex items-center justify-between gap-2">
                      <p class="text-[10px] font-black uppercase text-emerald-300">✓ CRWO Admin Reply (Verified)</p>
                      <span class="text-[9px] text-slate-400">${esc(formatOrderDateTime(q.replied_at))}</span>
                    </div>
                    <p class="text-xs text-white font-semibold">${esc(q.admin_reply)}</p>
                    ${
                      custFoodApkState.reopenOrderId === o.id
                        ? `<div class="space-y-1.5 pt-1">
                            <input id="apf-reopen-note" value="${esc(custFoodApkState.reopenNote)}" placeholder="Not satisfied? Write why to reopen..." class="w-full rounded-lg border border-amber-400/50 bg-slate-950 px-2.5 py-2 text-[11px] text-white"/>
                            <div class="flex gap-1.5">
                              <button type="button" id="apf-reopen-cancel" class="flex-1 rounded-lg border border-slate-700 bg-slate-900 py-1.5 text-[10px] font-bold text-slate-300">Cancel</button>
                              <button type="button" data-apf-reopen-send="${esc(o.id)}" class="flex-1 rounded-lg bg-amber-400 py-1.5 text-[10px] font-black text-slate-950">Send Reopen</button>
                            </div>
                          </div>`
                        : `<button type="button" data-apf-reopen="${esc(o.id)}" class="rounded-lg border border-amber-400/45 bg-amber-500/15 px-3 py-1 text-[10px] font-black text-amber-300">↺ Not satisfied? Reopen</button>`
                    }
                  </div>`
                : ""
            }
          </div>`;
        })
        .join("")}
    </div>`;
  };

  const renderReportPageHtml = () => {
    const o = custFoodApkState.orders.find((x) => x.id === custFoodApkState.reportOrderId);
    if (!o) return renderHistoryListHtml();
    const restO = mMap[o.merchant_id];
    const rdr = o.rider_id ? custFoodApkState.riderMap[o.rider_id] : null;
    const oCode = foodOrderCode(o, restO?.phone);
    const reasons = [
      "Missing / Wrong item",
      "Cold / Damaged food",
      "Late delivery",
      "Payment / Overcharge issue",
      "Rider behaviour",
      "Other",
    ];
    return `<form id="apf-report-form" class="space-y-3 rounded-3xl border border-red-500/35 bg-slate-900 p-4 text-xs shadow-xl">
      <div class="flex items-center justify-between">
        <div>
          <p class="text-[10px] font-black uppercase tracking-wider text-red-300">⚠ Help / Report Issue</p>
          <h3 class="text-sm font-black text-white">Submit Food Order Query</h3>
        </div>
        <button id="apf-rep-back" type="button" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-[11px] font-bold text-slate-200">← Back</button>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="mb-1 block text-[10px] font-bold uppercase text-slate-400">Order ID</label>
          <input value="${esc(oCode)}" readonly class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono font-black text-amber-300"/>
        </div>
        <div>
          <label class="mb-1 block text-[10px] font-bold uppercase text-slate-400">Rider Name</label>
          <input value="${esc(rdr?.full_name || "Unassigned")}" readonly class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-bold text-white"/>
        </div>
      </div>
      <div>
        <label class="mb-1 block text-[10px] font-bold uppercase text-slate-400">Restaurant</label>
        <input value="${esc(restO?.shop_name || "Restaurant")}${restO?.phone ? ` (${esc(restO.phone)})` : ""}" readonly class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-bold text-emerald-300"/>
      </div>
      <div>
        <label class="mb-1 block text-[10px] font-bold uppercase text-slate-400">Reason *</label>
        <select id="apf-rep-reason" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-bold text-white">
          ${reasons.map((r) => `<option value="${esc(r)}"${custFoodApkState.reportReason === r ? " selected" : ""}>${esc(r)}</option>`).join("")}
        </select>
      </div>
      <div>
        <label class="mb-1 block text-[10px] font-bold uppercase text-slate-400">Description *</label>
        <textarea id="apf-rep-desc" rows="3" required placeholder="Describe the issue clearly..." class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white">${esc(custFoodApkState.reportDesc)}</textarea>
      </div>
      <label class="flex cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-[11px]">
        <span class="truncate text-slate-300">${custFoodApkState.reportFile ? `✓ ${esc(custFoodApkState.reportFile.name)}` : "📷 Upload Photo Proof (Optional)"}</span>
        <span class="rounded-lg bg-amber-400 px-2.5 py-1 text-[10px] font-black text-slate-950">Browse</span>
        <input id="apf-rep-file" type="file" accept="image/*" class="hidden"/>
      </label>
      <button type="submit" ${custFoodApkState.reportBusy ? "disabled" : ""} class="w-full rounded-xl bg-red-500 py-3 text-sm font-black text-white disabled:opacity-50">${custFoodApkState.reportBusy ? "Submitting..." : "Submit Request"}</button>
    </form>`;
  };

  return `
    <div class="mx-auto w-full max-w-xl px-3 py-4 space-y-4">
      <div class="flex items-center gap-1 flex-nowrap">
        <button id="apf-nearby" type="button" title="Nearby 30 km" class="shrink-0 rounded-xl border border-sky-500/40 bg-sky-500/15 px-2 py-2 text-[11px] font-bold text-sky-300">📍</button>
        <input id="apf-search" value="${esc(custFoodApkState.search)}" placeholder="Search..." class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-[11px] text-white placeholder-slate-400"/>
        <select id="apf-city" class="shrink-0 max-w-[96px] rounded-xl border border-emerald-500/40 bg-slate-900 px-1 py-2 text-[10px] font-bold text-emerald-300">
          <option value="auto"${custFoodApkState.cityFilter === "auto" ? " selected" : ""}>${esc(currentCityName || "Nearby GPS")}</option>
          <option value="all"${custFoodApkState.cityFilter === "all" ? " selected" : ""}>All Cities</option>
          ${cities.map((c) => `<option value="${esc(c)}"${custFoodApkState.cityFilter.toLowerCase() === c.toLowerCase() ? " selected" : ""}>${esc(c)}</option>`).join("")}
        </select>
        <div class="flex shrink-0 rounded-xl border border-slate-800 bg-slate-900 p-0.5 text-[9px] font-bold">
          ${(["all", "veg", "nonveg"] as const)
            .map(
              (v) =>
                `<button type="button" data-apfveg="${v}" class="rounded-lg px-1.5 py-1.5 ${
                  custFoodApkState.vegFilter === v
                    ? v === "veg"
                      ? "bg-emerald-500 text-slate-950"
                      : v === "nonveg"
                      ? "bg-red-500 text-white"
                      : "bg-amber-400 text-slate-950"
                    : "text-slate-400"
                }">${v === "nonveg" ? "Non" : v === "veg" ? "Veg" : "All"}</button>`
            )
            .join("")}
        </div>
        <button id="apf-hist-btn" type="button" title="Food Order History" class="relative shrink-0 rounded-xl border px-2 py-2 text-[10px] font-black ${
          custFoodApkState.viewMode !== "menu"
            ? "border-amber-400 bg-amber-400 text-slate-950"
            : "border-amber-500/40 bg-amber-500/15 text-amber-300"
        }">🕒${
          activeOrderCnt + openQueryCnt > 0
            ? `<span class="ml-0.5 inline-block rounded-full bg-red-500 px-1 text-[8px] font-black text-white">${activeOrderCnt + openQueryCnt}</span>`
            : ""
        }</button>
      </div>

      ${
        custFoodApkState.viewMode === "report"
          ? renderReportPageHtml()
          : custFoodApkState.viewMode === "history"
          ? `<div class="space-y-3">
              <div class="flex items-center justify-between">
                <span class="text-xs font-black uppercase tracking-wider text-amber-300">🕒 Food Order History (${custFoodApkState.orders.length})</span>
                <button id="apf-back-menu" type="button" class="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-black text-white">← Menu</button>
              </div>
              ${renderHistoryListHtml()}
            </div>`
          : !selectedRest
          ? `<div class="space-y-3">
              <div class="flex items-center justify-between px-1">
                <span class="text-[11px] font-black uppercase tracking-wider text-amber-300">🍽️ Restaurants (${visibleRests.length})</span>
              </div>
              ${
                visibleRests.length === 0
                  ? `<div class="rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">${custFoodApkState.loaded ? "No online restaurants found for this filter." : "Loading restaurants..."}</div>`
                  : visibleRests
                      .map((r) => {
                        const rCount = (restItemsMap[r.id] || []).length;
                        const distR = refLat != null && refLng != null && r.shop_lat && r.shop_lng ? hKm(refLat, refLng, r.shop_lat, r.shop_lng) : null;
                        const openNow = isFoodMerchantOpenNow(r);
                        const closedLbl = getMerchantClosedLabel(r);
                        const dispCity = resolveMerchantCity(r, custFoodApkState.restaurants);
                        const rat = myRestRatingMap[r.id];
                        const avgRat = rat ? (rat.sum / rat.cnt).toFixed(1) : "";
                        return `<button type="button" data-apfrest="${esc(r.id)}" class="w-full overflow-hidden rounded-3xl border ${openNow ? "border-slate-800 hover:border-emerald-500/40" : "border-red-500/45 opacity-80"} bg-slate-900 text-left shadow-lg transition active:scale-[0.99]">
                          <div class="relative">
                            ${
                              r.shop_image_url
                                ? `<img src="${esc(r.shop_image_url)}" alt="${esc(r.shop_name)}" class="h-44 w-full object-cover ${openNow ? "" : "grayscale-[65%] brightness-75"}"/>`
                                : `<div class="flex h-40 w-full items-center justify-center bg-gradient-to-br from-slate-800 to-slate-900 text-5xl ${openNow ? "" : "grayscale"}">🏪</div>`
                            }
                            ${!openNow ? `<div class="absolute inset-0 flex items-center justify-center bg-slate-950/45"><span class="rounded-2xl border-2 border-red-400 bg-red-600/95 px-4 py-1.5 text-sm font-black uppercase tracking-widest text-white shadow-2xl">CLOSED</span></div>` : ""}
                            <span class="absolute left-3 top-3 rounded-full px-2.5 py-0.5 text-[10px] font-black shadow ${openNow ? "bg-emerald-500 text-slate-950" : "bg-red-600 text-white"}">${openNow ? "● OPEN" : esc("● " + closedLbl)}</span>
                            ${avgRat ? `<span class="absolute right-3 top-3 rounded-full bg-slate-950/90 px-2.5 py-0.5 text-[10px] font-black text-amber-300 border border-amber-400/40">★ ${avgRat}</span>` : ""}
                            ${!r.gstin ? `<span class="absolute bottom-2 left-3 rounded-full bg-slate-950/85 px-2.5 py-0.5 text-[9px] font-bold text-emerald-300 border border-emerald-500/30">0% GST</span>` : ""}
                          </div>
                          <div class="flex items-center justify-between gap-3 p-4">
                            <div class="min-w-0 flex-1 space-y-1">
                              <p class="truncate text-base font-black text-white">${esc(r.shop_name)}</p>
                              <p class="truncate text-xs font-semibold ${openNow ? "text-emerald-400" : "text-red-300"}">${esc(dispCity)}${distR != null ? ` · ${distR} km` : ""}${r.open_time && r.close_time ? ` · ${esc(r.open_time)}–${esc(r.close_time)}` : ""}</p>
                            </div>
                            <div class="shrink-0 text-right space-y-1">
                              <span class="inline-block rounded-full bg-amber-400/15 px-2.5 py-1 text-[10px] font-black text-amber-300">${rCount} ${rCount === 1 ? "Dish" : "Dishes"}</span>
                              <p class="text-[11px] font-black ${openNow ? "text-emerald-400" : "text-red-400"}">${openNow ? "View Menu →" : "Closed"}</p>
                            </div>
                          </div>
                        </button>`;
                      })
                      .join("")
              }
            </div>`
          : `<div class="space-y-3">
              <div class="flex items-center justify-between gap-2">
                <button id="apf-allr" type="button" class="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-black text-white">← All Restaurants</button>
                <span class="text-[11px] font-bold text-amber-300">${list.length} ${list.length === 1 ? "Item" : "Items"}</span>
              </div>
              ${(() => {
                const selOpen = isFoodMerchantOpenNow(selectedRest);
                const selCity = resolveMerchantCity(selectedRest, custFoodApkState.restaurants);
                return `<div class="overflow-hidden rounded-3xl border ${selOpen ? "border-amber-400/40" : "border-red-500/55"} bg-slate-900 shadow-lg">
                  <div class="relative">
                    ${
                      selectedRest.shop_image_url
                        ? `<img src="${esc(selectedRest.shop_image_url)}" alt="${esc(selectedRest.shop_name)}" class="h-44 w-full object-cover ${selOpen ? "" : "grayscale brightness-75"}"/>`
                        : `<div class="flex h-36 w-full items-center justify-center bg-slate-800 text-4xl ${selOpen ? "" : "grayscale"}">🏪</div>`
                    }
                    ${!selOpen ? `<div class="absolute inset-0 flex items-center justify-center bg-slate-950/55"><span class="rounded-2xl border-2 border-red-400 bg-red-600/95 px-5 py-2 text-sm font-black uppercase tracking-widest text-white shadow-2xl">${esc(getMerchantClosedLabel(selectedRest))}</span></div>` : ""}
                  </div>
                  <div class="p-3.5 space-y-0.5">
                    <p class="text-base font-black text-white">${esc(selectedRest.shop_name)}</p>
                    <p class="text-xs font-semibold ${selOpen ? "text-emerald-400" : "text-red-400"}">${selOpen ? "● Open Now" : esc("● " + getMerchantClosedLabel(selectedRest))} · ${esc(selCity)}${refLat != null && refLng != null && selectedRest.shop_lat && selectedRest.shop_lng ? ` · ${hKm(refLat, refLng, selectedRest.shop_lat, selectedRest.shop_lng)} km` : ""}${selectedRest.open_time && selectedRest.close_time ? ` · ${esc(selectedRest.open_time)}–${esc(selectedRest.close_time)}` : ""}</p>
                    ${!selOpen ? `<p class="mt-1 rounded-xl border border-red-500/35 bg-red-950/35 px-2.5 py-1.5 text-[11px] font-bold text-red-200">🔒 This restaurant is currently closed. Ordering is blocked until it opens.</p>` : ""}
                  </div>
                </div>`;
              })()}
              ${
                restCategories.length > 0
                  ? `<div class="flex gap-1.5 overflow-x-auto pb-1">
                      ${["all", ...restCategories]
                        .map(
                          (cat) =>
                            `<button type="button" data-apfcat="${esc(cat)}" class="shrink-0 rounded-full px-3 py-1.5 text-[11px] font-black ${
                              custFoodApkState.categoryFilter.toLowerCase() === cat.toLowerCase()
                                ? "bg-amber-400 text-slate-950"
                                : "border border-slate-700 bg-slate-900 text-slate-300"
                            }">${cat === "all" ? "All Items" : esc(cat)}</button>`
                        )
                        .join("")}
                    </div>`
                  : ""
              }
              <div class="space-y-2.5">
                ${
                  list.length === 0
                    ? `<div class="rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">No menu items match this filter.</div>`
                    : list
                        .map((it) => {
                          const qn = qtyMap[it.id] || 0;
                          const oos = Boolean(it.is_out_of_stock);
                          return `
                            <div class="surface-card rounded-3xl border ${oos ? "border-red-500/30 opacity-75" : "border-slate-800"} bg-slate-900 p-3.5 space-y-2">
                              <div class="flex gap-3">
                                <div class="min-w-0 flex-1 space-y-1">
                                  <div class="flex flex-wrap items-center gap-1.5">
                                    <span class="text-[10px] font-bold ${it.is_veg ? "text-emerald-400" : "text-red-400"}">● ${it.is_veg ? "VEG" : "NON-VEG"} · ⏱ ${esc(it.prep_time_min || 20)}m</span>
                                    ${it.category ? `<span class="rounded-full bg-slate-800 px-2 py-0.5 text-[9px] font-bold text-amber-300">${esc(it.category)}</span>` : ""}
                                    ${oos ? `<span class="rounded-full bg-red-500/20 px-2 py-0.5 text-[9px] font-black text-red-300">SOLD OUT</span>` : ""}
                                  </div>
                                  <p class="text-sm font-black text-white">${esc(it.name)}</p>
                                  ${it.description ? `<p class="line-clamp-2 text-[10px] text-slate-400">${esc(it.description)}</p>` : ""}
                                  <p class="text-[10px] text-slate-400">${esc(it.unit || "1 plate")} · Min ${esc(it.min_qty || 1)}</p>
                                </div>
                                ${it.image_url ? `<img src="${esc(it.image_url)}" class="h-20 w-20 shrink-0 rounded-2xl object-cover ${oos ? "grayscale" : ""}"/>` : `<div class="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-slate-800 text-2xl">🍛</div>`}
                              </div>
                              <div class="flex items-center justify-between pt-1">
                                <span class="font-mono text-base font-black text-emerald-400">₹${esc(it.price)}</span>
                                ${
                                  !isFoodMerchantOpenNow(selectedRest)
                                    ? `<button type="button" disabled class="cursor-not-allowed rounded-xl border border-red-500/40 bg-red-950/40 px-3 py-1.5 text-[10px] font-black text-red-300 opacity-85">CLOSED</button>`
                                    : oos
                                    ? `<span class="rounded-xl border border-red-500/35 bg-red-950/40 px-3 py-1.5 text-[10px] font-black text-red-300">Out of Stock</span>`
                                    : qn > 0
                                    ? `<div class="flex items-center gap-2 rounded-xl border border-emerald-500 bg-emerald-500/15 px-2.5 py-1 text-xs font-black text-emerald-300"><button type="button" data-apfdec="${esc(it.id)}">−</button><span>${qn}</span><button type="button" data-apfadd="${esc(it.id)}">+</button></div>`
                                    : `<button type="button" data-apfadd="${esc(it.id)}" class="rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-black text-slate-950">ADD +</button>`
                                }
                              </div>
                            </div>`;
                        })
                        .join("")
                }
              </div>
            </div>`
      }

      ${
        custFoodApkState.viewMode === "menu" && custFoodApkState.cart.length > 0 && cartMerc
          ? `<div class="surface-card space-y-3 rounded-3xl border-2 border-amber-400/55 bg-slate-900 p-4 text-xs">
              <div class="flex items-center justify-between"><h3 class="text-sm font-black text-white">🛒 Cart — ${esc(cartMerc.shop_name)}</h3><button id="apf-clear" type="button" class="font-bold text-red-300">Clear</button></div>
              ${custFoodApkState.cart.map((c) => `<div class="flex justify-between"><span>${esc(c.name)} × ${c.qty}</span><span class="font-mono font-bold text-emerald-300">₹${c.price * c.qty}</span></div>`).join("")}
              <div class="border-t border-slate-800 pt-2 space-y-1">
                <div class="flex justify-between text-slate-300"><span>Food Bill</span><span>₹${sub}</span></div>
                <div class="flex justify-between text-slate-300"><span>GST (${gstInfo.rate}%)${gstInfo.rate === 0 ? " • Non-GST Shop" : ""}</span><span>₹${gst}</span></div>
                <div class="flex justify-between text-[11px] text-emerald-400"><span>Delivery Charge</span><span>Free for Customer</span></div>
                ${penaltyDue > 0 ? `<div class="flex justify-between text-[11px] font-bold text-amber-300"><span>⚠️ Previous Cancellation Penalty</span><span>+₹${penaltyDue.toFixed(0)}</span></div>` : ""}
                <div class="flex justify-between text-sm font-black text-emerald-400"><span>Total</span><span>₹${grand}</span></div>
              </div>
              <div class="space-y-1.5">
                <div class="flex items-center justify-between">
                  <span class="text-[10px] font-black uppercase text-emerald-300">📍 Delivery Address</span>
                  <button id="apf-open-addr-picker" type="button" class="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-black text-emerald-300">Saved (${custFoodApkState.savedAddresses.length}) ▾</button>
                </div>
                <button id="apf-addr-bar" type="button" class="w-full rounded-xl border border-emerald-500/35 bg-slate-950 px-3 py-2.5 text-left text-xs text-white flex items-center justify-between gap-2">
                  <span class="min-w-0 truncate">${
                    selAddr
                      ? `<b class="text-emerald-300">${esc(selAddr.location_type || selAddr.label || "Home")} (${esc(selAddr.title_tag || "Self")}):</b> ${esc(isCoordLikeText(selAddr.full_address) ? "Pinned Address" : selAddr.full_address)}`
                      : esc(
                          !isCoordLikeText(custFoodApkState.dropAddr)
                            ? custFoodApkState.dropAddr
                            : validPickup && !isCoordLikeText(validPickup.address)
                              ? validPickup.address
                              : "Tap to choose saved address or type below"
                        )
                  }</span>
                  <span class="shrink-0 text-emerald-400 font-black">▾</span>
                </button>
                <input id="apf-drop" value="${esc(
                  selAddr
                    ? isCoordLikeText(selAddr.full_address)
                      ? ""
                      : selAddr.full_address
                    : !isCoordLikeText(custFoodApkState.dropAddr)
                      ? custFoodApkState.dropAddr
                      : validPickup && !isCoordLikeText(validPickup.address)
                        ? validPickup.address
                        : ""
                )}" placeholder="Enter delivery house, landmark, area..." class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
              </div>
              ${
                custFoodApkState.addrPickerOpen
                  ? `<div class="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-slate-950/85 p-3 backdrop-blur-sm">
                      <div class="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-3xl border border-emerald-500/40 bg-slate-900 p-4 space-y-2.5 shadow-2xl">
                        <div class="flex items-center justify-between">
                          <h3 class="text-sm font-black text-white">📍 Choose Saved Address</h3>
                          <button id="apf-addr-x" type="button" class="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[10px] font-bold text-slate-300">Close</button>
                        </div>
                        <button id="apf-addr-use-gps" type="button" class="w-full rounded-2xl border border-sky-500/40 bg-sky-500/15 p-3 text-left text-xs font-bold text-sky-300">
                          📡 Use Current Live GPS ${validPickup ? `(${Number(validPickup.lat).toFixed(4)}, ${Number(validPickup.lng).toFixed(4)})` : "(Detecting...)"}
                        </button>
                        ${
                          custFoodApkState.savedAddresses.length === 0
                            ? `<p class="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-center text-xs text-slate-400">No saved addresses yet. Save one from Profile or Book tab!</p>`
                            : custFoodApkState.savedAddresses
                                .map((a) => {
                                  const active = custFoodApkState.selectedAddrId === a.id;
                                  return `<button type="button" data-apf-pickaddr="${esc(a.id)}" class="w-full rounded-2xl border ${active ? "border-emerald-400 bg-emerald-500/15" : "border-slate-800 bg-slate-950"} p-3 text-left text-xs space-y-1">
                                    <div class="flex items-center justify-between gap-2">
                                      <div class="flex items-center gap-1.5">
                                        <span class="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[9px] font-black uppercase text-emerald-300">${esc(a.location_type || a.label || "Home")}</span>
                                        <span class="rounded-full bg-amber-500/20 px-2 py-0.5 text-[9px] font-black text-amber-300">${esc(a.title_tag || "Self")}</span>
                                      </div>
                                      <span class="font-mono text-[9px] text-slate-500">🔒 ${Number(a.lat).toFixed(4)}, ${Number(a.lng).toFixed(4)}</span>
                                    </div>
                                    <p class="font-bold text-white">${esc(a.recipient_name || "")}${a.phone ? ` · ${esc(a.phone)}` : ""}</p>
                                    <p class="text-[11px] text-slate-300">${esc(a.full_address || "")}</p>
                                    ${[a.road_colony, a.city, a.state].filter(Boolean).length > 0 ? `<p class="text-[10px] text-slate-400">${[a.road_colony, a.city, a.state].filter(Boolean).map(esc).join(", ")}</p>` : ""}
                                  </button>`;
                                })
                                .join("")
                        }
                      </div>
                    </div>`
                  : ""
              }
              <input id="apf-note" value="${esc(custFoodApkState.cookingNote)}" placeholder="Cooking / Delivery Note (e.g. Less spicy, extra chutney)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
              ${over30 ? `<p class="rounded-xl bg-red-950/40 px-3 py-2 text-red-300 font-bold">⚠️ Exceeds 30 km max range!</p>` : ""}
              <div class="grid grid-cols-2 gap-2 font-bold">
                <button id="apf-pm-cod" type="button" class="rounded-xl py-2.5 ${custFoodApkState.payMode === "cod" ? "bg-amber-400 text-slate-950" : "border border-slate-700 bg-slate-950 text-slate-300"}">COD</button>
                <button id="apf-pm-on" type="button" class="rounded-xl py-2.5 ${custFoodApkState.payMode === "online" ? "bg-emerald-500 text-slate-950" : "border border-slate-700 bg-slate-950 text-slate-300"}">Online UPI</button>
              </div>
              ${
                custFoodApkState.payMode === "online"
                  ? `<div class="space-y-2.5 rounded-2xl border border-emerald-500/35 bg-slate-950 p-3 text-center">
                      <p class="font-bold text-emerald-300">Scan Merchant QR to Pay ₹${grand}</p>
                      <div class="mx-auto inline-block rounded-2xl bg-white p-2"><img id="apf-qr-img" src="${custFoodApkState.qrDataUrl || ""}" onerror="this.style.display='none';document.getElementById('apf-qr-fb')?.classList.remove('hidden');" class="h-40 w-40 rounded-lg"/><p id="apf-qr-fb" class="hidden px-2 py-6 text-[10px] font-bold text-slate-800">QR unavailable — use Open UPI App below</p></div>
                      <p class="font-mono text-xs text-white">UPI: ${esc(cartMerc.upi_id)}</p>
                      <a href="${esc(custFoodApkState.lastQrUri)}" class="block w-full rounded-xl bg-sky-500 py-2 font-black text-slate-950">Open UPI App</a>
                      <input id="apf-utr" value="${esc(custFoodApkState.utr)}" placeholder="UTR Number (Mandatory)" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"/>
                      <label class="flex cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px]"><span class="truncate text-slate-300">${custFoodApkState.proofFile ? `✓ ${esc(custFoodApkState.proofFile.name)}` : "Payment Screenshot (Mandatory)"}</span><span class="rounded-lg bg-emerald-500 px-2 py-0.5 text-[10px] font-black text-slate-950">Browse</span><input id="apf-proof" type="file" accept="image/*" class="hidden"/></label>
                    </div>`
                  : ""
              }
              ${
                activeFoodOrder
                  ? `<div class="rounded-2xl border border-amber-400/50 bg-amber-950/35 p-3 text-center space-y-2">
                      <p class="text-[11px] font-black text-amber-300">⏳ You already have 1 active Food order. Complete it before ordering again! (You can still book a Ride or Parcel from Book tab.)</p>
                      <button type="button" data-apf-track="${esc(activeFoodOrder.id)}" class="w-full rounded-xl bg-amber-400 py-2 text-xs font-black text-slate-950">Track Ongoing Food Order</button>
                    </div>`
                  : !isFoodMerchantOpenNow(cartMerc)
                  ? `<button type="button" disabled class="w-full cursor-not-allowed rounded-xl border border-red-500/45 bg-red-950/50 py-3 text-sm font-black text-red-300">🔒 ${esc(getMerchantClosedLabel(cartMerc))} — Ordering Blocked</button>`
                  : `<button id="apf-place" type="button" ${custFoodApkState.busy || over30 ? "disabled" : ""} class="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950 disabled:opacity-50">${custFoodApkState.busy ? "Placing..." : `Place Order (₹${grand})`}</button>`
              }
            </div>`
          : ""
      }

      ${(() => {
        const ao = custFoodApkState.orders.find(
          (o) =>
            ["preparing", "ready", "assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"].includes(o.status) &&
            custFoodApkState.overlayDismissedOrderId !== o.id
        );
        if (!ao) return "";
        const rest = mMap[ao.merchant_id] || null;
        const rdr = ao.rider_id ? custFoodApkState.riderMap[ao.rider_id] : null;
        const msgs = custFoodApkState.chatMap[ao.id] || [];
        const elMin = Math.max(0, Math.round((Date.now() - new Date(ao.created_at).getTime()) / 60000));
        const etaTotal = Number(ao.expected_prep_min || 30);
        const remMin = Math.max(1, etaTotal - elMin);
        const stepOrder = ["preparing", "ready", "assigned", "picked_up", "reached_drop"];
        const normStatus = ao.status === "rider_assigned" ? "assigned" : ao.status === "out_for_delivery" ? "picked_up" : ao.status;
        const sIdx = Math.max(0, stepOrder.indexOf(normStatus));
        const mLat = Number(ao.pickup_lat || rest?.shop_lat || 28.36);
        const mLng = Number(ao.pickup_lng || rest?.shop_lng || 76.91);
        const dLat = Number(ao.drop_lat || mLat);
        const dLng = Number(ao.drop_lng || mLng);
        const pad = 0.012;
        const bbox = `${Math.min(mLng, dLng) - pad},${Math.min(mLat, dLat) - pad},${Math.max(mLng, dLng) + pad},${Math.max(mLat, dLat) + pad}`;
        const mapSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${mLat},${mLng}`;
        const gMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${mLat},${mLng}&destination=${dLat},${dLng}`;
        const isCod = ao.payment_mode !== "online_paid";
        return `
          <div class="fixed inset-0 z-[9995] overflow-y-auto bg-slate-950/98 px-3 pb-10 backdrop-blur-md" style="padding-top:max(env(safe-area-inset-top,0px),36px)">
            <div class="mx-auto max-w-md space-y-3">
              <!-- Top ETA Banner -->
              <div class="rounded-3xl bg-gradient-to-r from-amber-500 via-orange-500 to-emerald-500 p-[2px] shadow-2xl">
                <div class="rounded-[22px] bg-slate-950 p-4 space-y-3">
                  <div class="flex items-center justify-between">
                    <div>
                      <p class="text-[10px] font-black uppercase tracking-widest text-amber-300">Live Order • ${esc(foodOrderCode(ao, rest?.phone))}</p>
                      <h2 class="text-2xl font-black text-white">~${remMin} min <span class="text-xs font-bold text-slate-400">(${elMin}m elapsed)</span></h2>
                    </div>
                    <button id="apf-ov-close" type="button" class="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-black text-slate-200">Minimize ✕</button>
                  </div>
                  <div class="grid grid-cols-5 gap-1 text-center text-[9px] font-black">
                    ${["Accepted", "Ready", "Rider", "On Way", "Drop"]
                      .map((lbl, i) => `<div class="rounded-lg py-1.5 ${i <= sIdx ? "bg-emerald-500 text-slate-950" : "bg-slate-800 text-slate-400"}">${lbl}</div>`)
                      .join("")}
                  </div>
                  <p class="text-center text-xs font-bold text-emerald-300">Status: ${esc(ao.status.replace(/_/g, " ").toUpperCase())} • Drop OTP: <span class="font-mono text-white">${esc(ao.drop_otp)}</span></p>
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
              <div class="rounded-3xl border border-emerald-500/40 bg-gradient-to-br from-emerald-950/50 via-slate-900 to-amber-950/30 p-4 space-y-2 text-xs shadow-lg">
                <div class="flex items-center justify-between">
                  <p class="text-xs font-black uppercase tracking-wider text-emerald-300">🧾 Billing Details</p>
                  <span class="rounded-full px-2.5 py-0.5 text-[10px] font-black ${isCod ? "bg-amber-400 text-slate-950" : "bg-emerald-500 text-slate-950"}">${isCod ? "CASH ON DELIVERY" : "PAID ONLINE ✓"}</span>
                </div>
                <p class="text-slate-200 font-semibold">${(ao.items_json || []).map((i: any) => `${esc(i.name)} × ${esc(i.qty)}`).join(" • ")}</p>
                <div class="space-y-1 border-t border-slate-800 pt-2">
                  <div class="flex justify-between text-slate-300"><span>Food Bill</span><span class="font-mono font-bold text-white">₹${esc(ao.items_total || 0)}</span></div>
                  <div class="flex justify-between text-slate-300"><span>GST ${Number(ao.gst_amount ?? 0) > 0 ? "(5%)" : "(0%)"}</span><span class="font-mono font-bold text-white">₹${esc(ao.gst_amount ?? 0)}</span></div>
                  <div class="flex justify-between text-[11px] text-emerald-400"><span>Delivery Charge</span><span class="font-bold">Free</span></div>
                  <div class="flex justify-between text-base font-black text-emerald-400"><span>Grand Total</span><span class="font-mono">₹${esc(ao.total_amount || 0)}</span></div>
                </div>
                ${
                  isCod
                    ? `<div class="mt-2 rounded-2xl border border-amber-400/35 bg-amber-950/30 px-3 py-2.5 text-center text-[11px] font-bold leading-snug text-amber-200">
                        ⏳ Waiting for your order delivery — for Online Payment, pay directly to the Rider at doorstep (confirming in Rider App).
                      </div>`
                    : `<div class="mt-2 rounded-2xl border ${ao.payment_verified_by_merchant ? "border-emerald-400/45 bg-emerald-950/35 text-emerald-200" : "border-sky-400/40 bg-sky-950/30 text-sky-200"} px-3 py-2.5 text-center text-[11px] font-bold leading-snug">
                        ${ao.payment_verified_by_merchant ? "✅ Online Payment Confirmed by Restaurant" : "⏳ Paid Online (QR + UTR submitted) — Restaurant will confirm after accepting"}
                      </div>`
                }
              </div>

              <!-- Restaurant Card -->
              ${
                rest
                  ? `<div class="flex items-center justify-between gap-3 rounded-3xl border border-amber-500/40 bg-slate-900 p-3.5 shadow-lg">
                      <div class="flex min-w-0 items-center gap-3">
                        ${rest.shop_image_url ? `<img src="${esc(rest.shop_image_url)}" class="h-14 w-14 shrink-0 rounded-2xl object-cover border border-amber-400/40"/>` : `<div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-slate-800 text-2xl">🏪</div>`}
                        <div class="min-w-0">
                          <p class="text-[10px] font-bold uppercase text-amber-300">Restaurant</p>
                          <p class="truncate text-sm font-black text-white">${esc(rest.shop_name)}</p>
                          <p class="truncate text-[11px] text-slate-400">${esc(rest.city_village || "")}</p>
                        </div>
                      </div>
                      ${rest.phone ? `<a href="tel:${esc(rest.phone)}" class="shrink-0 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-black text-slate-950">📞 Call</a>` : ""}
                    </div>`
                  : ""
              }

              <!-- Assigned Delivery Rider + In-App Privacy Chat -->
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
                        <div class="max-h-28 overflow-y-auto space-y-1">
                          ${
                            msgs.length === 0
                              ? `<p class="text-center text-[10px] text-slate-500 py-2">Send delivery instructions to your rider</p>`
                              : msgs
                                  .map((msg) => {
                                    const mine = msg.sender_id === ao.customer_id;
                                    return `<div class="flex ${mine ? "justify-end" : "justify-start"}"><span class="rounded-xl px-2.5 py-1 text-[11px] ${mine ? "bg-emerald-500 text-slate-950 font-bold" : "bg-slate-800 text-white"}">${esc(msg.message)}</span></div>`;
                                  })
                                  .join("")
                          }
                        </div>
                        <form data-apf-chat="${esc(ao.id)}" class="flex gap-1.5">
                          <input name="msg" placeholder="Message delivery partner..." class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"/>
                          <button type="submit" class="shrink-0 rounded-xl bg-emerald-500 px-3.5 text-xs font-black text-slate-950">Send</button>
                        </form>
                      </div>
                    </div>`
                  : `<div class="rounded-3xl border border-slate-800 bg-slate-900 p-3.5 text-center text-xs text-amber-300 font-bold">⏳ Waiting for restaurant to mark ready &amp; assign nearby rider...</div>`
              }
              ${(() => {
                const cb = getCancelBtnLabel(ao);
                return `<button type="button" data-apf-open-cancel="${esc(ao.id)}" class="w-full rounded-2xl border ${cb.locked ? "border-amber-500/40 bg-amber-950/30 text-amber-200" : "border-red-500/45 bg-red-950/35 text-red-300"} py-3 text-xs font-black">${esc(cb.text)}</button>`;
              })()}
            </div>
          </div>`;
      })()}
      ${(() => {
        if (!custFoodApkState.cancelOrderId) return "";
        const co = custFoodApkState.orders.find((x) => x.id === custFoodApkState.cancelOrderId);
        if (!co) return "";
        const t = getFoodCancelTiming(co);
        const opts = getFoodCancelOptions(t);
        const instantOpts = opts.filter((o) => o.group === "instant");
        const delayedOpts = opts.filter((o) => o.group === "delayed");
        const selectedOpt = opts.find((o) => o.value === custFoodApkState.cancelReason && o.active) || null;
        if (!selectedOpt && custFoodApkState.cancelReason) {
          const firstAct = opts.find((o) => o.active);
          if (firstAct) custFoodApkState.cancelReason = firstAct.value;
        }
        const activeSel = opts.find((o) => o.value === custFoodApkState.cancelReason && o.active) || null;
        const pct = Math.min(100, Math.max(2, Math.round((t.elapsedSec / Math.max(1, t.unlockSec)) * 100)));
        const renderOptCard = (o: CancelOptionDef) => {
          const isSel = activeSel?.value === o.value;
          const badgeHtml = o.active
            ? `<span class="ccm-badge ccm-badge-ok">ACTIVE · ₹0</span>`
            : o.group === "instant"
              ? `<span class="ccm-badge ccm-badge-lock">🔒 1 min expired</span>`
              : `<span class="ccm-badge ccm-badge-lock" data-apf-opt-rem="${o.unlockAtSec}">🔒 ${formatCancelClock(o.remSec)}</span>`;
          return `<button type="button" data-apf-canc-opt="${esc(o.value)}" ${o.active ? "" : "disabled"} class="ccm-opt ${isSel ? "ccm-opt-selected" : ""} ${o.active ? "" : "ccm-opt-locked"}">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              <span class="ccm-dot ${isSel ? "ccm-dot-on" : ""}"></span>
              <div style="min-width:0;">
                <div style="font-size:12px;font-weight:800;color:${o.active ? "#f8fafc" : "#94a3b8"};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(o.label)}</div>
                <div style="font-size:10px;color:#64748b;">${esc(o.hint)}</div>
              </div>
            </div>
            ${badgeHtml}
          </button>`;
        };
        const confirmDisabled = custFoodApkState.cancelBusy || !activeSel;
        const confirmLabel = custFoodApkState.cancelBusy
          ? "Cancelling..."
          : t.phase === "locked"
            ? `🔒 Locked (${formatCancelClock(t.unlockRemSec)})`
            : activeSel
              ? "Confirm Cancel (₹0)"
              : "Select Active Reason";
        return `<div class="ccm-overlay" id="apf-canc-overlay">
          <div class="ccm-sheet" data-apf-canc-phase="${t.phase}" data-apf-canc-oid="${esc(co.id)}">
            <div class="ccm-header">
              <div>
                <div class="ccm-title">Cancel Food Order</div>
                <div class="ccm-sub">Prep ${t.prepMin}m + Delivery ${t.delivMin}m = ${t.expectedMin}m · 2× Unlock = ${t.unlockMin}m</div>
              </div>
              <button id="apf-canc-close" type="button" class="ccm-close" aria-label="Close">✕</button>
            </div>

            <div class="ccm-stats">
              <div class="ccm-stat">
                <div class="ccm-stat-lbl">Total ETA</div>
                <div class="ccm-stat-val">${t.expectedMin} min</div>
              </div>
              <div class="ccm-stat">
                <div class="ccm-stat-lbl">2× Unlock</div>
                <div class="ccm-stat-val" style="color:#fcd34d;">${t.unlockMin} min</div>
              </div>
              <div class="ccm-stat">
                <div class="ccm-stat-lbl">Elapsed</div>
                <div class="ccm-stat-val" id="apf-canc-elapsed" style="color:${t.phase === "delayed" ? "#6ee7b7" : "#38bdf8"};">${formatCancelClock(t.elapsedSec)}</div>
              </div>
            </div>

            ${
              t.phase === "instant"
                ? `<div class="ccm-banner ccm-banner-free">
                    <div style="font-size:11px;font-weight:700;color:#d1fae5;line-height:1.35;">
                      <div style="font-weight:900;color:#6ee7b7;">⚡ 1-Minute Instant Cancel Window Active</div>
                      <div style="font-size:10px;opacity:0.9;">Cancel now with zero fee (₹0)</div>
                    </div>
                    <div class="ccm-timer-pill ccm-timer-free" id="apf-canc-countdown">${formatCancelClock(t.graceRemSec)}</div>
                  </div>`
                : t.phase === "locked"
                  ? `<div class="ccm-banner ccm-banner-lock">
                      <div style="font-size:11px;font-weight:700;color:#fef3c7;line-height:1.35;">
                        <div style="font-weight:900;color:#fcd34d;">🔒 Order Cancellation Temporarily Locked</div>
                        <div style="font-size:10px;opacity:0.9;">Free cancellation unlocks after 2× prep + delivery time (${t.unlockMin} min).</div>
                      </div>
                      <div class="ccm-timer-pill ccm-timer-lock" id="apf-canc-countdown">${formatCancelClock(t.unlockRemSec)}</div>
                    </div>`
                  : `<div class="ccm-banner ccm-banner-free">
                      <div style="font-size:11px;font-weight:700;color:#d1fae5;line-height:1.35;">
                        <div style="font-weight:900;color:#6ee7b7;">✅ 2× Wait Time Exceeded</div>
                        <div style="font-size:10px;opacity:0.9;">You can cancel now with ₹0 fee due to delay.</div>
                      </div>
                      <div class="ccm-timer-pill ccm-timer-free" id="apf-canc-countdown">₹0 FREE</div>
                    </div>`
            }

            <div class="ccm-bar-track">
              <div class="ccm-bar-fill" id="apf-canc-progress" style="width:${pct}%;"></div>
            </div>

            <div class="ccm-group-lbl">
              <span>⚡ Instant Cancel (First 1 min)</span>
              <span style="color:${t.phase === "instant" ? "#6ee7b7" : "#94a3b8"};">${t.phase === "instant" ? "ACTIVE" : "LOCKED"}</span>
            </div>
            ${instantOpts.map(renderOptCard).join("")}

            <div class="ccm-group-lbl" style="margin-top:12px;">
              <span>⏳ Delayed Cancel (After 2× ETA)</span>
              <span style="color:${t.phase === "delayed" ? "#6ee7b7" : "#fcd34d"};">${t.phase === "delayed" ? "UNLOCKED" : `LOCKED · ${t.unlockMin}m`}</span>
            </div>
            ${delayedOpts.map(renderOptCard).join("")}

            <div class="ccm-footer">
              <button id="apf-canc-no" type="button" class="ccm-btn-keep">Keep Order</button>
              <button id="apf-canc-yes" type="button" ${confirmDisabled ? "disabled" : ""} class="ccm-btn-confirm">
                <span id="apf-canc-yes-lbl">${esc(confirmLabel)}</span>
              </button>
            </div>
          </div>
        </div>`;
      })()}
      ${
        custFoodApkState.pendingSwitchItemId
          ? `<div class="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/85 p-5 backdrop-blur-sm">
              <div class="w-full max-w-xs rounded-3xl border border-amber-400/50 bg-slate-900 p-5 text-center space-y-3 shadow-2xl">
                <p class="text-sm font-black text-white">Switch Restaurant?</p>
                <p class="text-xs text-slate-300">Your cart has items from another restaurant. Clear cart and add this dish?</p>
                <div class="flex gap-2">
                  <button id="apf-sw-cancel" type="button" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-300">Keep Cart</button>
                  <button id="apf-sw-ok" type="button" class="flex-1 rounded-xl bg-amber-400 py-2.5 text-xs font-black text-slate-950">Clear &amp; Add</button>
                </div>
              </div>
            </div>`
          : ""
      }
    </div>`;
}

export function bindCustomerFoodApkEvents(
  sb: SupabaseClient,
  profile: any,
  pickup: { lat: number; lng: number; address?: string } | null,
  toast: (m: string) => void,
  render: () => void
) {
  document.getElementById("apf-search")?.addEventListener("input", (e) => {
    const inp = e.target as HTMLInputElement;
    custFoodApkState.search = inp.value;
    const pos = inp.selectionStart ?? inp.value.length;
    render();
    const ns = document.getElementById("apf-search") as HTMLInputElement | null;
    if (ns) {
      ns.focus();
      try {
        ns.setSelectionRange(pos, pos);
      } catch {}
    }
  });
  document.getElementById("apf-city")?.addEventListener("change", (e) => {
    custFoodApkState.cityFilter = (e.target as HTMLSelectElement).value;
    try { localStorage.setItem("crwo_food_city_v1", custFoodApkState.cityFilter); } catch {}
    custFoodApkState.selectedRestId = "";
    render();
  });
  document.getElementById("apf-nearby")?.addEventListener("click", () => {
    custFoodApkState.cityFilter = "auto";
    try { localStorage.setItem("crwo_food_city_v1", "auto"); } catch {}
    custFoodApkState.selectedRestId = "";
    toast("Refreshing nearby restaurants (30 km)...");
    void refreshCustomerFoodApk(sb, profile?.id).then(render);
  });
  document.getElementById("apf-allr")?.addEventListener("click", () => {
    custFoodApkState.selectedRestId = "";
    custFoodApkState.categoryFilter = "all";
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-apfcat]").forEach((b) => {
    b.onclick = () => {
      custFoodApkState.categoryFilter = b.dataset.apfcat || "all";
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apfveg]").forEach((b) => {
    b.onclick = () => {
      custFoodApkState.vegFilter = (b.dataset.apfveg as any) || "all";
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apfrest]").forEach((b) => {
    b.onclick = () => {
      const rid = b.dataset.apfrest || "";
      custFoodApkState.selectedRestId = custFoodApkState.selectedRestId === rid ? "" : rid;
      custFoodApkState.categoryFilter = "all";
      render();
    };
  });
  const addItemToCart = (it: any) => {
    custFoodApkState.cartMerchantId = it.merchant_id;
    const ex = custFoodApkState.cart.find((c) => c.item_id === it.id);
    if (ex) ex.qty += 1;
    else custFoodApkState.cart.push({ item_id: it.id, name: it.name, price: Number(it.price), qty: Number(it.min_qty || 1), is_veg: Boolean(it.is_veg), prep_time_min: Number(it.prep_time_min || 20) });
    toast(`Added ${it.name}`);
  };
  document.querySelectorAll<HTMLElement>("[data-apfadd]").forEach((b) => {
    b.onclick = () => {
      const it = custFoodApkState.items.find((x) => x.id === b.dataset.apfadd);
      if (!it || it.is_out_of_stock) return;
      const mercChk = custFoodApkState.restaurants.find((x) => x.id === it.merchant_id);
      if (!isFoodMerchantOpenNow(mercChk)) {
        toast(`${mercChk?.shop_name || "Restaurant"} is currently CLOSED.`);
        return;
      }
      if (custFoodApkState.cartMerchantId && custFoodApkState.cartMerchantId !== it.merchant_id && custFoodApkState.cart.length > 0) {
        custFoodApkState.pendingSwitchItemId = it.id;
        render();
        return;
      }
      addItemToCart(it);
      render();
    };
  });
  document.getElementById("apf-sw-cancel")?.addEventListener("click", () => {
    custFoodApkState.pendingSwitchItemId = "";
    render();
  });
  document.getElementById("apf-sw-ok")?.addEventListener("click", () => {
    const it = custFoodApkState.items.find((x) => x.id === custFoodApkState.pendingSwitchItemId);
    custFoodApkState.pendingSwitchItemId = "";
    if (it) {
      custFoodApkState.cart = [];
      addItemToCart(it);
    }
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-apf-rate]").forEach((b) => {
    b.onclick = async () => {
      const oid = b.dataset.apfRate || "";
      const stars = Number(b.dataset.stars || 0);
      if (!oid || stars < 1 || stars > 5) return;
      const ord = custFoodApkState.orders.find((x) => x.id === oid);
      if (ord) ord.customer_rating = stars;
      render();
      const up = await sb.from("commerce_orders").update({ customer_rating: stars }).eq("id", oid);
      if (up.error) toast("Rating failed: " + up.error.message);
      else toast(`Thanks! Rated ${stars} ★`);
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apf-reorder]").forEach((b) => {
    b.onclick = () => {
      const oid = b.dataset.apfReorder || "";
      const ord = custFoodApkState.orders.find((x) => x.id === oid);
      if (!ord || !Array.isArray(ord.items_json) || ord.items_json.length === 0) return;
      const mercRe = custFoodApkState.restaurants.find((x) => x.id === ord.merchant_id);
      if (!isFoodMerchantOpenNow(mercRe)) {
        toast(`${mercRe?.shop_name || "Restaurant"} is currently CLOSED.`);
        return;
      }
      custFoodApkState.cart = ord.items_json.map((i: any) => ({
        item_id: i.item_id,
        name: i.name,
        price: Number(i.price || 0),
        qty: Math.max(1, Number(i.qty || 1)),
        is_veg: Boolean(i.is_veg),
        prep_time_min: Number(i.prep_time_min || 20),
      }));
      custFoodApkState.cartMerchantId = ord.merchant_id;
      custFoodApkState.selectedRestId = ord.merchant_id;
      toast("Order items added to cart!");
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apfdec]").forEach((b) => {
    b.onclick = () => {
      const iid = b.dataset.apfdec;
      custFoodApkState.cart = custFoodApkState.cart
        .map((c) => (c.item_id === iid ? { ...c, qty: c.qty - 1 } : c))
        .filter((c) => c.qty > 0);
      if (custFoodApkState.cart.length === 0) custFoodApkState.cartMerchantId = "";
      render();
    };
  });
  document.getElementById("apf-ov-close")?.addEventListener("click", () => {
    const ao = custFoodApkState.orders.find((o) =>
      ["preparing", "ready", "assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"].includes(o.status)
    );
    if (ao) custFoodApkState.overlayDismissedOrderId = ao.id;
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-apf-track]").forEach((b) => {
    b.onclick = () => {
      custFoodApkState.overlayDismissedOrderId = "";
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apf-copyupi]").forEach((b) => {
    b.onclick = async () => {
      const upi = b.dataset.apfCopyupi || "";
      if (!upi) return;
      try {
        await navigator.clipboard.writeText(upi);
        toast(`Copied UPI: ${upi} ✓`);
      } catch {
        toast(`UPI ID: ${upi}`);
      }
    };
  });
  document.querySelectorAll<HTMLFormElement>("[data-apf-chat]").forEach((f) => {
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (!profile?.id) return;
      const oid = f.dataset.apfChat || "";
      const inp = f.querySelector("input[name='msg']") as HTMLInputElement | null;
      const txt = (inp?.value || "").trim();
      if (!txt || !oid) return;
      if (inp) inp.value = "";
      await sb.from("food_messages").insert({ order_id: oid, sender_id: profile.id, message: txt });
      await refreshCustomerFoodApk(sb, profile.id);
      render();
    };
  });
  document.getElementById("apf-clear")?.addEventListener("click", () => {
    custFoodApkState.cart = [];
    custFoodApkState.cartMerchantId = "";
    render();
  });
  document.getElementById("apf-open-addr-picker")?.addEventListener("click", () => {
    custFoodApkState.addrPickerOpen = true;
    render();
  });
  document.getElementById("apf-addr-bar")?.addEventListener("click", () => {
    custFoodApkState.addrPickerOpen = true;
    render();
  });
  document.getElementById("apf-addr-x")?.addEventListener("click", () => {
    custFoodApkState.addrPickerOpen = false;
    render();
  });
  document.getElementById("apf-addr-use-gps")?.addEventListener("click", () => {
    if (!pickup || !isValidLatLng(pickup.lat, pickup.lng)) {
      toast("Valid GPS not locked yet — go to Book tab and tap Refresh GPS.");
      return;
    }
    custFoodApkState.selectedAddrId = "";
    custFoodApkState.dropAddr = isCoordLikeText(pickup.address) ? "Current Location" : String(pickup.address || "");
    custFoodApkState.addrPickerOpen = false;
    toast("Using current live GPS.");
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-apf-pickaddr]").forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.apfPickaddr || "";
      const f = custFoodApkState.savedAddresses.find((a) => a.id === id);
      if (f && isValidLatLng(f.lat, f.lng)) {
        custFoodApkState.selectedAddrId = f.id;
        custFoodApkState.dropAddr = isCoordLikeText(f.full_address) ? "Pinned Address" : String(f.full_address || "");
        custFoodApkState.addrPickerOpen = false;
        toast(`Selected ${f.location_type || f.label || "Address"} (${f.title_tag || "Self"})`);
      } else {
        toast("Saved address GPS invalid — re-save this address.");
      }
      render();
    };
  });
  document.getElementById("apf-drop")?.addEventListener("input", (e) => {
    custFoodApkState.dropAddr = (e.target as HTMLInputElement).value;
  });
  document.getElementById("apf-note")?.addEventListener("input", (e) => {
    custFoodApkState.cookingNote = (e.target as HTMLInputElement).value;
  });
  document.getElementById("apf-pm-cod")?.addEventListener("click", () => {
    custFoodApkState.payMode = "cod";
    render();
  });
  document.getElementById("apf-pm-on")?.addEventListener("click", () => {
    custFoodApkState.payMode = "online";
    render();
  });
  document.getElementById("apf-utr")?.addEventListener("input", (e) => {
    custFoodApkState.utr = (e.target as HTMLInputElement).value;
  });
  document.getElementById("apf-proof")?.addEventListener("change", async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0] || null;
    custFoodApkState.proofFile = file;
    render();
    if (file && !custFoodApkState.utr.trim()) {
      toast("Scanning screenshot for 12-digit UTR...");
      const utr = await autoDetectUtr12(file);
      if (utr) {
        custFoodApkState.utr = utr;
        toast(`UTR auto-detected: ${utr} ✓`);
        render();
      } else {
        toast("Could not detect UTR automatically — enter manually.");
      }
    }
  });
  document.getElementById("apf-place")?.addEventListener("click", async () => {
    if (!profile || custFoodApkState.busy) return;
    const mr = custFoodApkState.restaurants.find((x) => x.id === custFoodApkState.cartMerchantId);
    if (!mr || custFoodApkState.cart.length === 0) return;
    if (!isFoodMerchantOpenNow(mr)) {
      toast(`${mr.shop_name || "Restaurant"} is currently CLOSED — cannot place order.`);
      render();
      return;
    }
    const selA = custFoodApkState.savedAddresses.find((a) => a.id === custFoodApkState.selectedAddrId) || null;
    const da = (selA ? selA.full_address : custFoodApkState.dropAddr || pickup?.address || "").trim();
    if (!da) { toast("Enter delivery address."); return; }
    if (custFoodApkState.payMode === "online" && (!custFoodApkState.utr.trim() || !custFoodApkState.proofFile)) {
      toast("Online pay requires BOTH UTR & Screenshot!");
      return;
    }
    const validSelA = selA && isValidLatLng(selA.lat, selA.lng) ? selA : null;
    const validPk = pickup && isValidLatLng(pickup.lat, pickup.lng) ? pickup : null;
    if (!validSelA && !validPk) {
      toast("Valid GPS not locked yet — select a saved address or enable GPS!");
      return;
    }
    const dLat = validSelA ? Number(validSelA.lat) : Number(validPk!.lat);
    const dLng = validSelA ? Number(validSelA.lng) : Number(validPk!.lng);
    const dKm = Math.max(0.5, hKm(dLat, dLng, mr.shop_lat, mr.shop_lng));
    if (isValidLatLng(mr.shop_lat, mr.shop_lng) && dKm > 30) {
      toast("Delivery location exceeds 30 km range from restaurant.");
      return;
    }
    custFoodApkState.busy = true;
    render();
    try {
      // Food concurrency lock: only 1 active Food order at a time (Ride/Parcel can run in parallel!)
      const exFood = await sb
        .from("commerce_orders")
        .select("id")
        .eq("order_type", "food")
        .eq("customer_id", profile.id)
        .in("status", ["received", "preparing", "ready", "assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"])
        .limit(1)
        .maybeSingle();
      if (exFood.data) {
        toast("Complete your active Food order before placing another!");
        void refreshCustomerFoodApk(sb, profile.id).then(render);
        return;
      }
      let proofPath: string | null = null;
      if (custFoodApkState.payMode === "online" && custFoodApkState.proofFile) {
        proofPath = `${profile.id}/order-${Date.now()}.jpg`;
        const compressed = await compressFoodProof(custFoodApkState.proofFile);
        const up = await sb.storage
          .from("payment-proofs")
          .upload(proofPath, compressed, { upsert: true, contentType: "image/jpeg" });
        if (up.error) { toast(up.error.message); return; }
      }
      const dropRate = Number(custFoodApkState.foodSettings?.drop_per_km || 10);
      const dFee = Math.max(15, Math.round(dKm * dropRate));
      const sub = custFoodApkState.cart.reduce((s, x) => s + x.price * x.qty, 0);
      const gst = calcFoodGst(sub, mr).amount;
      const penaltyApplied = Math.max(0, Number(custFoodApkState.cancellationPenalty || 0));
      const prepMax = Math.max(20, ...custFoodApkState.cart.map((c) => Number(c.prep_time_min || 20)));
      const estDeliveryMin = prepMax + Math.max(10, Math.ceil(dKm * 4));
      const ins = await sb
        .from("commerce_orders")
        .insert({
          order_type: "food",
          customer_id: profile.id,
          merchant_id: mr.id,
          items_json: custFoodApkState.cart,
          items_total: sub,
          gst_amount: gst,
          cancellation_penalty_applied: penaltyApplied,
          delivery_fee: dFee,
          drop_fee: dFee,
          pickup_fee: 0,
          distance_km: dKm,
          total_amount: sub + gst + penaltyApplied,
          pickup_address: `${mr.shop_name}, ${mr.city_village}`,
          pickup_lat: mr.shop_lat,
          pickup_lng: mr.shop_lng,
          drop_address: da,
          drop_lat: dLat,
          drop_lng: dLng,
          cooking_note: custFoodApkState.cookingNote.trim() || null,
          pickup_otp: String(Math.floor(1000 + Math.random() * 9000)),
          drop_otp: String(Math.floor(1000 + Math.random() * 9000)),
          status: "received",
          payment_mode: custFoodApkState.payMode === "online" ? "online_paid" : "cod",
          payment_utr: custFoodApkState.payMode === "online" ? custFoodApkState.utr.trim() : null,
          payment_proof_path: proofPath,
          expected_prep_min: prepMax,
          estimated_delivery_min: estDeliveryMin,
        })
        .select("*")
        .maybeSingle();
      if (ins.error) { toast(ins.error.message); return; }
      if (penaltyApplied > 0) {
        await sb.from("profiles").update({ food_cancellation_penalty: 0 }).eq("id", profile.id);
        custFoodApkState.cancellationPenalty = 0;
      }
      if (ins.data) {
        custFoodApkState.orders = [ins.data, ...custFoodApkState.orders.filter((x) => x.id !== ins.data.id)];
      }
      custFoodApkState.cart = [];
      custFoodApkState.cartMerchantId = "";
      custFoodApkState.cookingNote = "";
      custFoodApkState.utr = "";
      custFoodApkState.proofFile = null;
      custFoodApkState.viewMode = "history";
      toast("Order placed! Restaurant has received it.");
      void refreshCustomerFoodApk(sb, profile.id).then(render);
    } finally {
      custFoodApkState.busy = false;
      render();
    }
  });

  stopCancelTimer();
  if (custFoodApkState.cancelOrderId) {
    const startOid = custFoodApkState.cancelOrderId;
    const initCo = custFoodApkState.orders.find((x) => x.id === startOid);
    if (initCo) {
      let lastKey = "";
      const initT = getFoodCancelTiming(initCo);
      const initOpts = getFoodCancelOptions(initT);
      lastKey = `${initT.phase}|${initOpts.filter((x) => x.active).length}`;
      cancelTickTimer = window.setInterval(() => {
        if (custFoodApkState.cancelOrderId !== startOid || !document.getElementById("apf-canc-overlay")) {
          stopCancelTimer();
          return;
        }
        const curCo = custFoodApkState.orders.find((x) => x.id === startOid);
        if (!curCo) {
          stopCancelTimer();
          return;
        }
        const t = getFoodCancelTiming(curCo);
        const curOpts = getFoodCancelOptions(t);
        const curKey = `${t.phase}|${curOpts.filter((x) => x.active).length}`;
        if (curKey !== lastKey) {
          lastKey = curKey;
          const firstAct = curOpts.find((x) => x.active);
          if (!curOpts.some((x) => x.active && x.value === custFoodApkState.cancelReason)) {
            custFoodApkState.cancelReason = firstAct ? firstAct.value : "";
          }
          render();
          return;
        }
        const elEl = document.getElementById("apf-canc-elapsed");
        if (elEl) elEl.textContent = formatCancelClock(t.elapsedSec);
        const cdEl = document.getElementById("apf-canc-countdown");
        if (cdEl) {
          cdEl.textContent =
            t.phase === "instant"
              ? formatCancelClock(t.graceRemSec)
              : t.phase === "locked"
                ? formatCancelClock(t.unlockRemSec)
                : "₹0 FREE";
        }
        const barEl = document.getElementById("apf-canc-progress");
        if (barEl) {
          const pct = Math.min(100, Math.max(2, Math.round((t.elapsedSec / Math.max(1, t.unlockSec)) * 100)));
          barEl.style.width = `${pct}%`;
        }
        const yesLbl = document.getElementById("apf-canc-yes-lbl");
        if (yesLbl && !custFoodApkState.cancelBusy && t.phase === "locked") {
          yesLbl.textContent = `🔒 Locked (${formatCancelClock(t.unlockRemSec)})`;
        }
        document.querySelectorAll<HTMLElement>("[data-apf-opt-rem]").forEach((pill) => {
          const reqSec = Number(pill.dataset.apfOptRem || 0);
          if (reqSec > 0) {
            const rem = Math.max(0, reqSec - t.elapsedSec);
            pill.textContent = rem > 0 ? `🔒 ${formatCancelClock(rem)}` : "ACTIVE · ₹0";
          }
        });
      }, 1000);
    }
  }

  document.querySelectorAll<HTMLElement>("[data-apf-open-cancel]").forEach((b) => {
    b.onclick = () => {
      const oid = b.dataset.apfOpenCancel || "";
      custFoodApkState.cancelOrderId = oid;
      const co = custFoodApkState.orders.find((x) => x.id === oid);
      if (co) {
        const opts = getFoodCancelOptions(getFoodCancelTiming(co));
        const firstAct = opts.find((x) => x.active);
        custFoodApkState.cancelReason = firstAct ? firstAct.value : "";
      } else {
        custFoodApkState.cancelReason = "";
      }
      render();
    };
  });
  document.getElementById("apf-canc-close")?.addEventListener("click", () => {
    stopCancelTimer();
    custFoodApkState.cancelOrderId = "";
    render();
  });
  document.getElementById("apf-canc-no")?.addEventListener("click", () => {
    stopCancelTimer();
    custFoodApkState.cancelOrderId = "";
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-apf-canc-opt]").forEach((b) => {
    b.onclick = () => {
      if ((b as HTMLButtonElement).disabled) return;
      custFoodApkState.cancelReason = b.dataset.apfCancOpt || "";
      render();
    };
  });
  document.getElementById("apf-canc-yes")?.addEventListener("click", async () => {
    const oid = custFoodApkState.cancelOrderId;
    if (!oid || !profile || custFoodApkState.cancelBusy) return;
    const co = custFoodApkState.orders.find((x) => x.id === oid);
    if (!co) return;
    const t = getFoodCancelTiming(co);
    const opts = getFoodCancelOptions(t);
    const validSel = opts.find((x) => x.value === custFoodApkState.cancelReason && x.active);
    if (!validSel) {
      toast(
        t.phase === "locked"
          ? `Cancellation is locked — available after ${t.unlockMin} min.`
          : "Please select an active cancellation reason."
      );
      return;
    }
    custFoodApkState.cancelBusy = true;
    render();
    try {
      const rpc = await sb.rpc("customer_cancel_food_order", {
        p_order_id: oid,
        p_reason: validSel.value,
      });
      if (rpc.error || !rpc.data?.ok) {
        toast(rpc.error?.message || rpc.data?.error || "Could not cancel the order.");
        return;
      }
      stopCancelTimer();
      custFoodApkState.cancelOrderId = "";
      custFoodApkState.overlayDismissedOrderId = "";
      await refreshCustomerFoodApk(sb, profile.id);
      toast("Order cancelled successfully — ₹0 fee!");
    } finally {
      custFoodApkState.cancelBusy = false;
      render();
    }
  });

  document.getElementById("apf-hist-btn")?.addEventListener("click", () => {
    custFoodApkState.viewMode = custFoodApkState.viewMode === "menu" ? "history" : "menu";
    custFoodApkState.reportOrderId = "";
    render();
    if (custFoodApkState.viewMode === "history") {
      void refreshCustomerFoodApk(sb, profile?.id).then(render);
    }
  });
  document.getElementById("apf-back-menu")?.addEventListener("click", () => {
    custFoodApkState.viewMode = "menu";
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-apf-report]").forEach((b) => {
    b.onclick = () => {
      custFoodApkState.reportOrderId = b.dataset.apfReport || "";
      custFoodApkState.reportReason = "Missing / Wrong item";
      custFoodApkState.reportDesc = "";
      custFoodApkState.reportFile = null;
      custFoodApkState.viewMode = "report";
      render();
    };
  });
  document.getElementById("apf-rep-back")?.addEventListener("click", () => {
    custFoodApkState.viewMode = "history";
    custFoodApkState.reportOrderId = "";
    render();
  });
  document.getElementById("apf-rep-reason")?.addEventListener("change", (e) => {
    custFoodApkState.reportReason = (e.target as HTMLSelectElement).value;
  });
  document.getElementById("apf-rep-desc")?.addEventListener("input", (e) => {
    custFoodApkState.reportDesc = (e.target as HTMLTextAreaElement).value;
  });
  document.getElementById("apf-rep-file")?.addEventListener("change", (e) => {
    custFoodApkState.reportFile = (e.target as HTMLInputElement).files?.[0] || null;
    render();
  });
  document.getElementById("apf-report-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!profile) return;
    const o = custFoodApkState.orders.find((x) => x.id === custFoodApkState.reportOrderId);
    if (!o) return;
    const desc = custFoodApkState.reportDesc.trim();
    if (!desc) { toast("Please describe the issue."); return; }
    custFoodApkState.reportBusy = true;
    render();
    try {
      let imageUrl: string | null = null;
      if (custFoodApkState.reportFile) {
        const ext = (custFoodApkState.reportFile.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
        const fPath = `queries/${profile.id}/${Date.now()}.${ext}`;
        const up = await sb.storage.from("food-images").upload(fPath, custFoodApkState.reportFile, { upsert: true });
        if (!up.error) {
          const pub = sb.storage.from("food-images").getPublicUrl(fPath);
          imageUrl = pub.data?.publicUrl || null;
        }
      }
      const restO = custFoodApkState.restaurants.find((m) => m.id === o.merchant_id) || null;
      const rdr = o.rider_id ? custFoodApkState.riderMap[o.rider_id] : null;
      const oCode = foodOrderCode(o, restO?.phone);
      const ins = await sb.from("support_messages").insert({
        user_id: profile.id,
        sender_role: "customer",
        name: profile.full_name || "Customer",
        email: profile.email || "customer@crwo.in",
        customer_phone: profile.phone || null,
        category: "food",
        topic: `Food Query • ${oCode}`,
        reason: custFoodApkState.reportReason,
        message: desc,
        image_url: imageUrl,
        order_id: o.id,
        order_code: oCode,
        rider_id: o.rider_id || null,
        rider_name: rdr?.full_name || null,
        rider_phone: rdr?.phone || null,
        merchant_id: o.merchant_id || null,
        restaurant_name: restO?.shop_name || null,
        restaurant_phone: restO?.phone || null,
        status: "open",
        verified_by_admin: false,
      });
      if (ins.error) { toast(ins.error.message); return; }
      toast("Query submitted! Admin will verify & reply shortly.");
      custFoodApkState.viewMode = "history";
      custFoodApkState.reportOrderId = "";
      custFoodApkState.reportDesc = "";
      custFoodApkState.reportFile = null;
      await refreshCustomerFoodApk(sb, profile.id);
    } finally {
      custFoodApkState.reportBusy = false;
      render();
    }
  });
  document.querySelectorAll<HTMLElement>("[data-apf-reopen]").forEach((b) => {
    b.onclick = () => {
      custFoodApkState.reopenOrderId = b.dataset.apfReopen || "";
      custFoodApkState.reopenNote = "";
      render();
    };
  });
  document.getElementById("apf-reopen-cancel")?.addEventListener("click", () => {
    custFoodApkState.reopenOrderId = "";
    custFoodApkState.reopenNote = "";
    render();
  });
  document.getElementById("apf-reopen-note")?.addEventListener("input", (e) => {
    custFoodApkState.reopenNote = (e.target as HTMLInputElement).value;
  });
  document.querySelectorAll<HTMLElement>("[data-apf-reopen-send]").forEach((b) => {
    b.onclick = async () => {
      const oid = b.dataset.apfReopenSend || "";
      const q = custFoodApkState.queryMap[oid];
      if (!q) return;
      const note = custFoodApkState.reopenNote.trim() || "Customer not satisfied — reopened for review.";
      const up = await sb
        .from("support_messages")
        .update({
          status: "open",
          reopen_count: Number(q.reopen_count || 0) + 1,
          reopened_at: new Date().toISOString(),
          reopen_note: note,
          verified_by_admin: false,
        })
        .eq("id", q.id);
      if (up.error) { toast(up.error.message); return; }
      custFoodApkState.reopenOrderId = "";
      custFoodApkState.reopenNote = "";
      toast("Query reopened! Sent back to Admin.");
      await refreshCustomerFoodApk(sb, profile?.id);
      render();
    };
  });
}