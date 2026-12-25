import { startLiveHelpWidget } from "./liveHelpWidget";
import { initCrwoAutoTranslator, renderCrwoLangSelectHtml, setCrwoLanguage } from "./autoTranslator";
import "./style.css";
import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { Geolocation } from "@capacitor/geolocation";
import { LocalNotifications } from "@capacitor/local-notifications";
import { StatusBar, Style } from "@capacitor/status-bar";
import { checkAppUpdate as runUpdaterCheck, notifyUpdaterReady } from "./updater";
import { startNetworkGuard, verifyInternetNow } from "./networkGuard";
import {
  startOrderSiren,
  stopOrderSiren,
  unlockSirenAudio,
} from "./siren";
import { registerFoodFcmPush } from "./fcmPush";
import {
  bindBillingTabEvents,
  loadCaptainPaymentHistory,
  renderBillingTabHtml,
  startBillingRealtimeSync,
} from "./billingTabs";
import { generateKotPdfBlob } from "./kotPdf";

const APP_VERSION = (import.meta as any).env?.VITE_APP_VERSION || "1.0.0";
const VERSION_MANIFEST_URL = "https://undercoverking360-svg.github.io/CRWO-RIDE/version.json";
const CONFIG = {
  SUPABASE_URL: "https://fkwncejhcahnqfmvbban.supabase.co",
  SUPABASE_KEY: "sb_publishable_ougFJF3b3r8NXwn3b53LxQ_jcjZwPpW",
};

const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});
try { startLiveHelpWidget({ sb, appRole: "kirana" }); } catch {}

const isNative = Capacitor.isNativePlatform();
type TabId = "orders" | "delivery" | "menu" | "wallet" | "history" | "shop" | "support" | "payments";

const state = {
  theme: (localStorage.getItem("crwo_food_theme") === "light" ? "light" : "dark") as "dark" | "light",
  authLoaded: false,
  authMode: "signin" as "signin" | "signup",
  authBusy: false,
  profile: null as any | null,
  merchant: null as any | null,
  tab: "orders" as TabId,
  orders: [] as any[],
  menu: [] as any[],
  ledger: [] as any[],
  codSettlementMap: {} as Record<string, any>,
  rtLive: false,
  rtPanelOpen: false,
  rtSyncing: false,
  rtLastUpdatedAt: null as number | null,
  rtPrevPending: null as number | null,
  rtDisplayPending: null as number | null,
  rtSettledFlash: null as { diff: number; until: number } | null,
  rtAnimTimer: null as number | null,
  proofSignedUrls: {} as Record<string, string>,
  proofZoomUrl: "",
  proofZoomTitle: "",
  proofZoomUtr: "",
  ledgerSearch: "",
  ledgerShowCancelled: false,
  historyTab: "all" as "all" | "delivered" | "cancelled",
  historyRange: "all" as "all" | "day" | "week" | "month" | "year",
  codCollectedByDraft: {} as Record<string, string>,
  codBusyId: "",
  verifyBusyId: "",
  partyMap: {} as Record<string, any>,
  sirenOrder: null as any | null,
  detailOrderId: "",
  deliveryFilter: "all" as "all" | "paid" | "pending",
  deliverySearch: "",
  deliveryUtrMap: {} as Record<string, string>,
  deliveryFileMap: {} as Record<string, File>,
  deliveryPreviewMap: {} as Record<string, string>,
  deliveryQrModalUri: "",
  deliveryQrModalLabel: "",
  deliveryBusyId: "",
  seenOrderIds: new Set<string>(),
  busy: false,
  dishFile: null as File | null,
  dishPreview: "",
  dishDraft: { name: "", price: "", is_veg: "true", category: "Atta, Rice & Grains", unit: "1 pack", description: "" },
  shopImgFile: null as File | null,
  fssaiDocFile: null as File | null,
  panDocFile: null as File | null,
  aadhaarDocFile: null as File | null,
  obShopFile: null as File | null,
  obShopPreview: "",
  obAutoGpsDone: false,
  obLat: "",
  obLng: "",
  obDraft: {
    owner_name: "",
    phone: "",
    shop_name: "",
    state: "",
    district: "",
    city_village: "",
    area_locality: "",
    pin_code: "",
    upi_id: "",
    fssai_fci_cert: "",
    pan_number: "",
    aadhaar_number: "",
    gstin: "",
  },
  riderPayProofFile: null as File | null,
  gpsStatus: "",
  toastMsg: "",
  toastTimer: 0,
  rejectOrderId: "",
  rejectReasonCustom: "",
  deleteDishId: "",
  editDishId: "",
  kotOrderId: "",
  kotPdfUrl: "",
  kotPdfBusy: false,
  pendingCodConfirmId: "",
};

let ordersChannel: RealtimeChannel | null = null;
let fallbackTimer: number | null = null;

function applyTheme() {
  const root = document.documentElement;
  if (state.theme === "light") {
    root.classList.remove("dark");
    root.classList.add("light");
    document.body.classList.remove("bg-slate-950", "text-slate-100");
    document.body.classList.add("bg-slate-50", "text-slate-900");
  } else {
    root.classList.remove("light");
    root.classList.add("dark");
    document.body.classList.remove("bg-slate-50", "text-slate-900");
    document.body.classList.add("bg-slate-950", "text-slate-100");
  }
  localStorage.setItem("crwo_food_theme", state.theme);
  if (isNative) {
    StatusBar.setBackgroundColor({ color: state.theme === "light" ? "#ffffff" : "#020617" }).catch(() => {});
    StatusBar.setStyle({ style: state.theme === "light" ? Style.Light : Style.Dark }).catch(() => {});
  }
}

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c)
  );
}

function toast(msg: string) {
  state.toastMsg = msg;
  const el = document.getElementById("food-toast");
  if (el) {
    el.textContent = msg;
    el.classList.remove("opacity-0", "pointer-events-none");
  }
  if (state.toastTimer) window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => {
    state.toastMsg = "";
    const cur = document.getElementById("food-toast");
    if (cur) cur.classList.add("opacity-0", "pointer-events-none");
  }, 2800);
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

function foodOrderCode(order: any): string {
  if (order?.order_code) return String(order.order_code);
  const digits = String(state.merchant?.phone || "").replace(/\D/g, "");
  const last4 = digits.length >= 4 ? digits.slice(-4) : "0000";
  const seq = Number(order?.food_order_num || 1);
  return `CF${last4}${String(seq).padStart(3, "0")}`;
}

function formatTime(iso?: string): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function compressImage(file: File, maxDim = 900, quality = 0.78): Promise<Blob> {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      ctx?.drawImage(img, 0, 0, w, h);
      c.toBlob((b) => resolve(b || file), "image/jpeg", quality);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

async function uploadFoodImage(file: File, folder: string): Promise<string | null> {
  try {
    const blob = await compressImage(file, 900, 0.78);
    const path = `${state.profile?.id || "shop"}/${folder}/${Date.now()}.jpg`;
    const up = await sb.storage.from("food-images").upload(path, blob, {
      contentType: "image/jpeg",
      upsert: true,
    });
    if (up.error) throw up.error;
    return sb.storage.from("food-images").getPublicUrl(path).data.publicUrl;
  } catch (e: any) {
    toast(e?.message || "Image upload failed.");
    return null;
  }
}

function computeMerchantFloatingStats() {
  let totalCollected = 0;
  let totalSettled = 0;
  const byMedium = { razorpay: 0, direct: 0, company: 0, auto: 0 };
  const byRiderMap: Record<string, { rider_id: string; delta: number }> = {};
  for (const r of state.ledger || []) {
    if (r.entry_type === "company_merchant_payout") continue;
    const amt = Number(r.amount || 0);
    const isAdd = r.entry_type === "cod_collected";
    const delta = isAdd ? amt : -amt;
    if (isAdd) {
      totalCollected += amt;
    } else {
      totalSettled += amt;
      const utrStr = String(r.utr_no || "").toLowerCase();
      const noteStr = String(r.note || "").toLowerCase();
      if (utrStr.startsWith("pay_") || utrStr.startsWith("cf_") || noteStr.includes("razorpay") || noteStr.includes("cashfree") || r.entry_type === "razorpay_deposit") {
        byMedium.razorpay += amt;
      } else if (r.entry_type === "merchant_direct_settle") {
        byMedium.direct += amt;
      } else if (r.entry_type === "delivery_auto_settle" || r.entry_type === "overdue_delivery_deduct") {
        byMedium.auto += amt;
      } else {
        byMedium.company += amt;
      }
    }
    const rid = r.rider_id || "";
    if (rid) {
      if (!byRiderMap[rid]) byRiderMap[rid] = { rider_id: rid, delta: 0 };
      byRiderMap[rid].delta += delta;
    }
  }
  const pending = Math.max(0, totalCollected - totalSettled);
  const byRider = Object.values(byRiderMap)
    .map((x) => ({
      rider_id: x.rider_id,
      name: state.partyMap[x.rider_id]?.full_name || "Rider",
      phone: state.partyMap[x.rider_id]?.phone || "",
      due: Math.max(0, x.delta),
    }))
    .filter((x) => x.due > 0)
    .sort((a, b) => b.due - a.due);
  const clearedPct = totalCollected > 0 ? Math.min(100, Math.round(((totalCollected - pending) / totalCollected) * 100)) : 100;
  return { totalCollected, totalSettled, pending, clearedPct, byMedium, byRider };
}

function animateMerchantCountdown(fromVal: number, toVal: number) {
  const diff = Math.max(0, fromVal - toVal);
  if (diff <= 0) {
    state.rtDisplayPending = toVal;
    return;
  }
  if (state.rtAnimTimer !== null) {
    window.clearInterval(state.rtAnimTimer);
    state.rtAnimTimer = null;
  }
  state.rtSettledFlash = { diff, until: Date.now() + 6500 };
  const steps = 22;
  let step = 0;
  state.rtDisplayPending = fromVal;
  state.rtAnimTimer = window.setInterval(() => {
    step += 1;
    const t = Math.min(1, step / steps);
    const eased = 1 - (1 - t) ** 3;
    const cur = Math.max(toVal, fromVal - diff * eased);
    state.rtDisplayPending = cur;
    const txt = cur <= 0.5 ? "₹0" : `₹${cur.toFixed(0)}`;
    const btnBal = document.getElementById("m-rt-btn-bal");
    if (btnBal) btnBal.textContent = cur <= 0.5 ? "₹0 Pending" : `${txt} Pending`;
    const panelBal = document.getElementById("m-rt-panel-bal");
    if (panelBal) panelBal.textContent = txt;
    if (t >= 1) {
      if (state.rtAnimTimer !== null) window.clearInterval(state.rtAnimTimer);
      state.rtAnimTimer = null;
      state.rtDisplayPending = toVal;
    }
  }, 45);
}

async function loadAllData(triggerSirenForNew = false) {
  if (!state.profile) return;
  const mr = await sb.from("merchants").select("*").eq("id", state.profile.id).eq("service_type", "grocery").maybeSingle();
  state.merchant = mr.data || null;
  if (!state.merchant) return;

  const [mRes, oRes, lRes, codRes] = await Promise.all([
    sb.from("merchant_items").select("*").eq("merchant_id", state.merchant.id).order("created_at", { ascending: false }),
    sb.from("commerce_orders").select("*").eq("order_type", "grocery").eq("merchant_id", state.merchant.id).order("created_at", { ascending: false }).limit(150),
    sb.from("food_floating_cash_ledger").select("*").eq("merchant_id", state.merchant.id).order("created_at", { ascending: false }).limit(500),
    sb.rpc("get_merchant_cod_settlements", { p_merchant_id: state.merchant.id }),
  ]);

  state.menu = mRes.data || [];
  state.orders = oRes.data || [];
  const _prevPending = state.rtPrevPending;
  state.ledger = lRes.data || [];
  state.rtLastUpdatedAt = Date.now();
  const _nextPending = computeMerchantFloatingStats().pending;
  if (_prevPending !== null && _nextPending < _prevPending) {
    animateMerchantCountdown(_prevPending, _nextPending);
  } else if (state.rtAnimTimer === null) {
    state.rtDisplayPending = _nextPending;
  }
  state.rtPrevPending = _nextPending;
  const nextCodMap: Record<string, any> = {};
  if (!codRes.error && Array.isArray(codRes.data)) {
    codRes.data.forEach((row: any) => {
      if (row?.order_id) nextCodMap[row.order_id] = row;
    });
  }
  state.codSettlementMap = nextCodMap;

  // Generate signed URLs for customer & doorstep payment screenshots in private bucket
  const proofPaths = Array.from(
    new Set(
      state.orders
        .flatMap((o) => [o.payment_proof_path, o.doorstep_proof_path])
        .filter((p): p is string => typeof p === "string" && p.trim().length > 0 && !p.startsWith("http"))
    )
  ).filter((p) => !state.proofSignedUrls[p]);
  if (proofPaths.length > 0) {
    try {
      const sRes = await sb.storage.from("payment-proofs").createSignedUrls(proofPaths, 3600);
      if (!sRes.error && Array.isArray(sRes.data)) {
        sRes.data.forEach((item: any) => {
          if (item?.path && item?.signedUrl) {
            state.proofSignedUrls[item.path] = item.signedUrl;
          }
        });
      }
    } catch {}
  }

  const uIds = Array.from(
    new Set(
      state.orders.flatMap((o) => [o.customer_id, o.rider_id].filter(Boolean))
    )
  );
  if (uIds.length > 0) {
    const pr = await sb.from("profiles").select("id, full_name, phone, upi_id, avatar_url").in("id", uIds);
    (pr.data || []).forEach((u: any) => {
      state.partyMap[u.id] = u;
    });
  }

  // Detect brand-new incoming order -> TRIGGER LOUD ALARM + FULL-SCREEN RED OVERLAY!
  const pendingNew = state.orders.filter((o) => o.status === "received");
  if (state.sirenOrder && !pendingNew.some((o) => o.id === state.sirenOrder.id)) {
    state.sirenOrder = null;
    stopOrderSiren();
  }
  state.orders.forEach((o) => {
    if (o.status !== "received") state.seenOrderIds.add(o.id);
  });
  for (const o of pendingNew) {
    if (!state.seenOrderIds.has(o.id)) {
      state.seenOrderIds.add(o.id);
      state.sirenOrder = o;
      state.tab = "orders";
      const itemsText = (o.items_json || []).map((i: any) => `${i.name} x${i.qty}`).join(", ");
      startOrderSiren(
        `NEW KIRANA ORDER • ₹${o.total_amount}`,
        `${itemsText || "Customer order"} (${o.payment_mode === "online_paid" ? "PAID" : "COD"})`,
        o.id
      );
      break;
    }
  }
  void triggerSirenForNew;
}

function subscribeMerchantOrders() {
  if (ordersChannel) {
    try {
      sb.removeChannel(ordersChannel);
    } catch {}
    ordersChannel = null;
  }
  if (!state.merchant?.id) return;
  void registerFoodFcmPush(sb, state.merchant.id, () => {
    void loadAllData(true).then(render);
  });
  ordersChannel = sb
    .channel(`kirana-merchant-orders-${state.merchant.id}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "commerce_orders",
        filter: `merchant_id=eq.${state.merchant.id}`,
      },
      async () => {
        await loadAllData(true);
        render();
      }
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "food_floating_cash_ledger",
        filter: `merchant_id=eq.${state.merchant.id}`,
      },
      async () => {
        const before = state.rtPrevPending;
        await loadAllData(false);
        const after = state.rtPrevPending ?? 0;
        if (before !== null && after < before) {
          const d = before - after;
          toast(`✓ Floating Cash settled -₹${d.toFixed(0)} (${after <= 0 ? "₹0 Pending" : `₹${after.toFixed(0)} left`})`);
        }
        render();
      }
    )
    .subscribe((status: string) => {
      state.rtLive = status === "SUBSCRIBED";
      if (state.tab === "wallet") render();
    });

  if (fallbackTimer) window.clearInterval(fallbackTimer);
  fallbackTimer = window.setInterval(async () => {
    if (!state.merchant?.id) return;
    const activeEl = document.activeElement as HTMLElement | null;
    const isTypingInForm = Boolean(
      activeEl &&
        (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA" || activeEl.tagName === "SELECT") &&
        (state.tab === "shop" || state.tab === "menu" || state.editDishId || state.rejectOrderId)
    );
    await loadAllData(true);
    // Never wipe user's typed form inputs (UPI ID, Shop Profile, Dish Editor) during background refresh!
    if (state.tab === "shop" || state.tab === "menu" || isTypingInForm || state.editDishId || state.rejectOrderId) {
      if (state.sirenOrder) render();
      return;
    }
    render();
  }, 5000);
}

async function lockCurrentGps(): Promise<{ lat: number; lng: number } | null> {
  state.gpsStatus = "Locking GPS...";
  render();
  try {
    const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
    const coords = { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) };
    state.gpsStatus = `Locked: ${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`;
    return coords;
  } catch {
    state.gpsStatus = "Enable GPS & retry";
    return null;
  }
}


async function reverseGeocodeToDraft(lat: number, lng: number): Promise<void> {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`, {
      headers: { "Accept-Language": "en" },
    });
    if (!res.ok) return;
    const data = await res.json();
    const a = data?.address || {};
    const stateVal = String(a.state || "").trim();
    const distVal = String(a.state_district || a.county || a.city || "").trim();
    const cityVal = String(a.city || a.town || a.village || a.suburb || a.municipality || "").trim();
    const pinVal = String(a.postcode || "").trim();
    const areaVal = String(
      [a.road, a.neighbourhood, a.suburb, a.residential, a.quarter].filter(Boolean).join(", ") ||
        data?.display_name ||
        ""
    ).trim();
    if (stateVal && !state.obDraft.state.trim()) state.obDraft.state = stateVal;
    if (distVal && !state.obDraft.district.trim()) state.obDraft.district = distVal;
    if (cityVal && !state.obDraft.city_village.trim()) state.obDraft.city_village = cityVal;
    if (pinVal && !state.obDraft.pin_code.trim()) state.obDraft.pin_code = pinVal;
    if (areaVal && !state.obDraft.area_locality.trim()) state.obDraft.area_locality = areaVal;
  } catch {}
}

function renderAuthScreen(): string {
  return `
    <div class="min-h-screen flex flex-col justify-center bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 px-5 py-10">
      <div class="mx-auto w-full max-w-sm space-y-6">
        <div class="text-center space-y-3">
          <div class="mx-auto h-24 w-24 overflow-hidden rounded-3xl border border-red-500/40 bg-slate-900 shadow-2xl shadow-amber-500/15">
            <img src="/crwo-kirana-logo.png" alt="CRWO Kirana" class="h-full w-full object-cover"/>
          </div>
          <div>
            <span class="inline-block rounded-full border border-red-500/40 bg-red-600/20 px-3 py-0.5 text-[10px] font-black uppercase tracking-widest text-red-300">Kirana Store Partner App</span>
            <h1 class="mt-2 text-2xl font-black text-white">CRWO <span class="text-red-400">Kirana</span></h1>
            <p class="mt-1 text-xs text-slate-400">0% Commission • Instant Siren Alerts • Live Rider Dispatch</p>
          </div>
        </div>

        <div class="rounded-3xl border border-slate-800 bg-slate-900/90 p-5 shadow-2xl space-y-4">
          <div class="grid grid-cols-2 gap-1 rounded-2xl bg-slate-950 p-1 text-xs font-bold">
            <button type="button" data-amode="signin" class="rounded-xl py-2 ${state.authMode === "signin" ? "bg-red-600 text-white" : "text-slate-400"}">Sign In</button>
            <button type="button" data-amode="signup" class="rounded-xl py-2 ${state.authMode === "signup" ? "bg-red-600 text-white" : "text-slate-400"}">Register</button>
          </div>

          <form id="auth-form" class="space-y-3 text-xs">
            ${
              state.authMode === "signup"
                ? `<input name="full_name" required placeholder="Owner Full Name" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-white placeholder-slate-500"/>
                   <input name="phone" required placeholder="Mobile Number" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-white placeholder-slate-500"/>`
                : ""
            }
            <input name="email" type="email" required placeholder="Kirana Store Email" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-white placeholder-slate-500"/>
            <input name="password" type="password" required minlength="6" placeholder="Password" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-white placeholder-slate-500"/>
            <button type="submit" ${state.authBusy ? "disabled" : ""} class="w-full rounded-2xl bg-gradient-to-r from-red-600 to-rose-500 py-3.5 text-sm font-black text-white shadow-lg disabled:opacity-60">
              ${state.authBusy ? "Please wait..." : state.authMode === "signin" ? "Sign In to Kirana Store" : "Create Partner Account"}
            </button>
          </form>
        </div>

        <p class="text-center text-[10px] text-slate-500">CRWO Kirana Partner v${APP_VERSION}</p>
      </div>
    </div>`;
}

function renderOnboarding(): string {
  const d = state.obDraft;
  return `
    <div class="min-h-screen bg-slate-950 px-3.5 py-6">
      <div class="mx-auto max-w-md space-y-4">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-3">
            <img src="/crwo-kirana-logo.png" class="h-11 w-11 rounded-2xl border border-red-500/45"/>
            <div>
              <h1 class="text-lg font-black text-white">Setup Your Kirana Store</h1>
              <p class="text-[11px] text-slate-400">One-time registration for CRWO Kirana</p>
            </div>
          </div>
          <button id="btn-logout" class="rounded-xl border border-slate-700 px-3 py-1.5 text-[11px] font-bold text-slate-300">Logout</button>
        </div>

        <form id="onboard-form" class="space-y-3 rounded-3xl border border-slate-800 bg-slate-900 p-4 text-xs">
          <!-- Shop / Restaurant Photo Upload RIGHT AT TOP -->
          <div class="flex items-center gap-3 rounded-2xl border-2 border-dashed border-red-500/45 bg-slate-950 p-3">
            ${state.obShopPreview ? `<img src="${state.obShopPreview}" alt="Shop" class="h-16 w-16 shrink-0 rounded-2xl object-cover border border-red-500/45"/>` : `<div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-slate-900 text-2xl">🛒</div>`}
            <div class="min-w-0 flex-1">
              <p class="font-black text-white">Kirana Shop Photo / Nameplate</p>
              <p class="truncate text-[10px] text-slate-400">${state.obShopFile ? "✓ " + esc(state.obShopFile.name) : "Shown to customers in Kirana tab"}</p>
            </div>
            <label class="shrink-0 cursor-pointer rounded-xl bg-red-600 text-white px-3 py-2 text-[11px] font-black">
              Browse
              <input id="ob-shop-file" type="file" accept="image/*" class="hidden"/>
            </label>
          </div>

          <!-- Owner Name & Phone -->
          <div class="grid grid-cols-2 gap-2">
            <input name="owner_name" required value="${esc(d.owner_name || state.profile?.full_name || "")}" placeholder="Owner Name *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
            <input name="phone" required value="${esc(d.phone || state.profile?.phone || "")}" placeholder="Phone No *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
          </div>

          <input name="shop_name" required value="${esc(d.shop_name)}" placeholder="Kirana Store / Shop Name *" class="w-full rounded-xl border border-red-500/45 bg-slate-950 px-3.5 py-3 font-semibold text-white"/>

          <!-- Exact GPS Auto-Detect Box -->
          <div class="space-y-2 rounded-2xl border border-emerald-500/35 bg-slate-950 p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-black text-emerald-300">Exact Shop GPS Location *</span>
              <button id="ob-btn-gps" type="button" class="rounded-xl bg-emerald-500 px-3 py-1.5 text-[10px] font-black text-slate-950">📍 Detect GPS</button>
            </div>
            ${state.gpsStatus ? `<p class="text-[10px] text-emerald-400">${esc(state.gpsStatus)}</p>` : `<p class="text-[10px] text-slate-400">Tap Detect GPS to auto-lock live coordinates.</p>`}
            <div class="grid grid-cols-2 gap-2">
              <input id="ob-lat" name="shop_lat" required value="${esc(state.obLat)}" placeholder="Latitude *" class="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-[11px] text-white"/>
              <input id="ob-lng" name="shop_lng" required value="${esc(state.obLng)}" placeholder="Longitude *" class="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-[11px] text-white"/>
            </div>
          </div>

          <!-- Full Address Fields (Exact Web Parity) -->
          <div class="grid grid-cols-2 gap-2">
            <input name="state" required value="${esc(d.state)}" placeholder="State *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
            <input name="district" required value="${esc(d.district)}" placeholder="District *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
            <input name="city_village" required value="${esc(d.city_village)}" placeholder="City / Village *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
            <input name="pin_code" required value="${esc(d.pin_code)}" placeholder="Pin Code *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-white"/>
          </div>
          <textarea name="area_locality" required rows="2" placeholder="Area / Colony / Full Shop Address *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-white">${esc(d.area_locality)}</textarea>

          <input name="upi_id" required value="${esc(d.upi_id)}" placeholder="Merchant UPI ID (for auto QR) *" class="w-full rounded-xl border border-red-500/45 bg-slate-950 px-3.5 py-3 font-mono text-white"/>

          <!-- Optional 12-Month Documents with Real Image/PDF Uploads -->
          <div class="space-y-2.5 rounded-2xl border border-red-500/45 bg-slate-950 p-3.5">
            <p class="text-[11px] font-black text-red-300">Documents (Optional — 12-Month Grace Period)</p>
            <p class="text-[10px] text-slate-400">Optional for now — you can upload these anytime from the Shop Profile tab.</p>
            <div class="space-y-1.5">
              <input name="fssai_fci_cert" value="${esc(d.fssai_fci_cert)}" placeholder="FSSAI / Trade License (Optional)" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"/>
              <label class="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px]">
                <span class="truncate ${state.fssaiDocFile ? "font-bold text-emerald-300" : "text-slate-400"}">${state.fssaiDocFile ? `✓ ${esc(state.fssaiDocFile.name)}` : "Upload License / FSSAI (Img/PDF)"}</span>
                <span class="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] font-black text-red-300">Browse</span>
                <input id="ob-fssai-file" type="file" accept="image/*,.pdf" class="hidden"/>
              </label>
            </div>
            <div class="space-y-1.5">
              <input name="pan_number" value="${esc(d.pan_number)}" placeholder="PAN Card No (Optional · 12m)" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 uppercase text-white"/>
              <label class="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px]">
                <span class="truncate ${state.panDocFile ? "font-bold text-emerald-300" : "text-slate-400"}">${state.panDocFile ? `✓ ${esc(state.panDocFile.name)}` : "Upload PAN (Image / PDF)"}</span>
                <span class="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] font-black text-red-300">Browse</span>
                <input id="ob-pan-file" type="file" accept="image/*,.pdf" class="hidden"/>
              </label>
            </div>
            <div class="space-y-1.5">
              <input name="aadhaar_number" value="${esc(d.aadhaar_number)}" placeholder="Aadhaar Card No (Optional · 12m)" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"/>
              <label class="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px]">
                <span class="truncate ${state.aadhaarDocFile ? "font-bold text-emerald-300" : "text-slate-400"}">${state.aadhaarDocFile ? `✓ ${esc(state.aadhaarDocFile.name)}` : "Upload Aadhaar (Image / PDF)"}</span>
                <span class="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] font-black text-red-300">Browse</span>
                <input id="ob-aadhaar-file" type="file" accept="image/*,.pdf" class="hidden"/>
              </label>
            </div>
            <input name="gstin" value="${esc(d.gstin)}" placeholder="GSTIN No (Optional)" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono uppercase text-white"/>
          </div>

          <button type="submit" ${state.busy ? "disabled" : ""} class="w-full rounded-2xl bg-gradient-to-r from-red-600 to-rose-500 text-white py-3.5 text-sm font-black shadow-lg disabled:opacity-60">
            ${state.busy ? "Saving & Uploading..." : "Submit Kirana Store Profile"}
          </button>
        </form>
      </div>
    </div>`;
}

function renderSirenOverlay(): string {
  // Non-blocking: new incoming orders appear cleanly right below the radar counters (alarm still rings loudly!)
  return "";
}

function resolveProofUrl(pathOrUrl?: string | null): string {
  const raw = String(pathOrUrl || "").trim();
  if (!raw) return "";
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  return state.proofSignedUrls[raw] || "";
}

function renderOrdersTab(): string {
  const newOrds = state.orders.filter((o) => o.status === "received");
  const prepOrds = state.orders.filter((o) => o.status === "preparing");
  const readyOrds = state.orders.filter((o) => ["ready", "assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"].includes(o.status));

  const todayStr = new Date().toDateString();
  const todayOrds = state.orders.filter((o) => o.status !== "cancelled" && new Date(o.created_at).toDateString() === todayStr);
  const todayRev = todayOrds.reduce((s, o) => s + Number(o.total_amount || 0), 0);
  const todayCod = todayOrds.filter((o) => o.payment_mode !== "online_paid").length;
  const todayOnl = todayOrds.filter((o) => o.payment_mode === "online_paid").length;
  const ratedOrds = state.orders.filter((o) => Number(o.customer_rating || 0) >= 1);
  const avgRating = ratedOrds.length > 0 ? (ratedOrds.reduce((s, o) => s + Number(o.customer_rating || 0), 0) / ratedOrds.length).toFixed(1) : "—";

  const card = (o: any, badge: string, badgeCls: string) => {
    const cust = o.customer_id ? state.partyMap[o.customer_id] : null;
    const rdr = o.rider_id ? state.partyMap[o.rider_id] : null;
    const oCode = foodOrderCode(o);
    const showPickupOtp = ["ready", "assigned", "rider_assigned"].includes(o.status) && o.pickup_otp;
    const items = (o.items_json || []).map((i: any) => `<span class="rounded-lg bg-slate-950 px-2 py-1 text-[11px] font-bold text-white">${esc(i.name)} × ${esc(i.qty)}</span>`).join("");
    return `
      <div class="rounded-3xl border border-slate-800 bg-slate-900 p-4 space-y-3 shadow-lg">
        <div class="flex items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${badgeCls}">${badge}</span>
            <span class="font-mono text-xs font-black text-red-300">${esc(oCode)}</span>
            <span class="text-[10px] text-slate-400">· ${formatTime(o.created_at)}</span>
          </div>
          ${
            showPickupOtp
              ? `<span class="shrink-0 rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-black text-emerald-300">OTP: ${esc(o.pickup_otp)}</span>`
              : `<span class="font-mono text-lg font-black text-emerald-400">₹${esc(o.total_amount)}</span>`
          }
        </div>
        <button type="button" data-odetail="${esc(o.id)}" class="w-full text-left space-y-2">
          <div class="flex flex-wrap gap-1.5">${items}</div>
          <div class="flex items-center justify-between text-[11px] text-slate-300">
            <span>${o.payment_mode === "online_paid" ? (o.payment_verified_by_merchant ? "PAID ONLINE ✓ (Verified)" : "PAID ONLINE • Verify Proof") : "COD"} • ₹${esc(o.total_amount)}</span>
            <span class="font-bold text-sky-300">${cust ? esc(cust.full_name) : "Customer"} · View Details →</span>
          </div>
          <p class="truncate text-[11px] text-slate-400">📍 ${esc(o.drop_address || "")}</p>
          ${o.return_to_restaurant ? `<p class="rounded-xl border border-red-500/60 bg-red-950/50 px-2.5 py-1.5 text-[11px] font-black text-red-200">↩ RETURN IN PROGRESS • Share Return OTP: <span class="font-mono text-white">${esc(o.return_otp || "----")}</span></p>` : ""}
          ${o.cooking_note ? `<p class="rounded-xl border border-red-500/30 bg-red-950/30 px-2.5 py-1 text-[11px] font-bold text-amber-200">📝 Note: ${esc(o.cooking_note)}</p>` : ""}
        </button>
        ${
          o.payment_mode === "online_paid"
            ? (() => {
                const pUrl = resolveProofUrl(o.payment_proof_path);
                return `<div class="flex items-center justify-between gap-2 rounded-2xl border ${o.payment_verified_by_merchant ? "border-emerald-500/35 bg-emerald-950/20" : "border-red-500/50 bg-red-950/25"} px-3 py-2 text-[11px]">
                  <div class="min-w-0">
                    <p class="text-[9px] font-black uppercase ${o.payment_verified_by_merchant ? "text-emerald-300" : "text-red-300"}">${o.payment_verified_by_merchant ? "✓ Payment Verified" : "⚠ Verify UTR & Proof"}</p>
                    <p class="truncate font-mono font-bold text-white">UTR: ${esc(o.payment_utr || "Missing")}</p>
                  </div>
                  ${
                    pUrl
                      ? `<button type="button" data-zoomproof="${esc(pUrl)}" data-zoomtitle="${esc(oCode + " • ₹" + o.total_amount)}" data-zoomutr="${esc(o.payment_utr || "")}" class="flex shrink-0 items-center gap-1.5 rounded-xl border border-sky-400/50 bg-sky-500/15 px-2.5 py-1.5 text-[10px] font-black text-sky-300"><img src="${esc(pUrl)}" class="h-6 w-6 rounded object-cover"/>Proof</button>`
                      : `<span class="shrink-0 rounded-lg bg-red-500/20 px-2 py-1 text-[9px] font-black text-red-300">No Image</span>`
                  }
                </div>`;
              })()
            : ""
        }
        ${
          rdr
            ? `<div class="flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-xs">
                <span class="font-bold text-emerald-300">🛵 Rider: ${esc(rdr.full_name)}</span>
                ${rdr.phone ? `<a href="tel:${esc(rdr.phone)}" class="rounded-xl bg-emerald-500 px-3 py-1 font-black text-slate-950">Call</a>` : ""}
              </div>`
            : o.status === "ready"
            ? `<p class="rounded-xl bg-amber-500/10 px-3 py-2 text-[11px] font-bold text-red-300">⏳ Searching nearby CRWO Rider for pickup...</p>`
            : ""
        }
        <div class="flex gap-2">
          ${
            o.status === "received"
              ? `<button data-ocanc="${esc(o.id)}" class="rounded-xl border border-red-500/40 bg-red-950/40 px-3 py-2.5 text-xs font-bold text-red-300">Reject</button>
                 <button data-oprep="${esc(o.id)}" class="flex-1 rounded-xl bg-red-600 py-2.5 text-xs font-black text-white shadow-lg shadow-red-600/30">${o.payment_mode === "online_paid" && !o.payment_verified_by_merchant ? "Verify Proof & Accept" : "Accept"}</button>`
              : o.status === "preparing"
              ? `<button data-oready="${esc(o.id)}" class="w-full rounded-xl bg-emerald-500 py-3 text-xs font-black text-slate-950 shadow">Mark Ready &amp; Dispatch to Riders</button>`
              : ""
          }
          ${cust?.phone ? `<a href="tel:${esc(cust.phone)}" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-bold text-sky-300">📞</a>` : ""}
          <button type="button" data-kot="${esc(o.id)}" title="Print KOT / Bill" class="rounded-xl border border-red-500/40 bg-amber-500/10 px-3 py-2.5 text-xs font-black text-red-300">🖨️</button>
        </div>
      </div>`;
  };

  return `
    <div class="space-y-4">
      <div class="rounded-3xl border border-red-500/30 bg-gradient-to-br from-amber-950/30 via-slate-900 to-emerald-950/25 p-3.5 shadow-lg">
        <div class="flex items-center justify-between mb-2">
          <p class="text-[10px] font-black uppercase tracking-wider text-red-300">📊 Today's Kirana Store</p>
          <span class="rounded-full bg-slate-950/80 px-2.5 py-0.5 text-[10px] font-black text-red-300 border border-red-500/30">★ ${avgRating}</span>
        </div>
        <div class="grid grid-cols-3 gap-2 text-center">
          <div class="rounded-2xl bg-slate-950/80 p-2.5">
            <p class="font-mono text-base font-black text-white">${todayOrds.length}</p>
            <p class="text-[9px] font-bold uppercase text-slate-400">Orders</p>
          </div>
          <div class="rounded-2xl bg-slate-950/80 p-2.5">
            <p class="font-mono text-base font-black text-emerald-400">₹${todayRev}</p>
            <p class="text-[9px] font-bold uppercase text-slate-400">Sales</p>
          </div>
          <div class="rounded-2xl bg-slate-950/80 p-2.5">
            <p class="font-mono text-[11px] font-black text-sky-300 pt-1">${todayCod} COD · ${todayOnl} UPI</p>
            <p class="text-[9px] font-bold uppercase text-slate-400">Split</p>
          </div>
        </div>
      </div>
      <div class="grid grid-cols-3 gap-2 text-center">
        <div class="rounded-2xl border-2 p-3 ${newOrds.length > 0 ? "crwo-red-badge-pulse border-red-500 bg-red-600/30 shadow-lg shadow-red-600/30" : "border-red-500/35 bg-red-950/25"}">
          <p class="font-mono text-xl font-black ${newOrds.length > 0 ? "text-white" : "text-red-400"}">${newOrds.length}</p>
          <p class="text-[10px] font-black uppercase ${newOrds.length > 0 ? "text-red-100" : "text-red-300"}">${newOrds.length > 0 ? "● NEW" : "New"}</p>
        </div>
        <div class="rounded-2xl border border-sky-500/30 bg-sky-500/10 p-3">
          <p class="font-mono text-xl font-black text-sky-400">${prepOrds.length}</p>
          <p class="text-[10px] font-bold uppercase text-sky-200">Packing</p>
        </div>
        <div class="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3">
          <p class="font-mono text-xl font-black text-emerald-400">${readyOrds.length}</p>
          <p class="text-[10px] font-bold uppercase text-emerald-200">Dispatch</p>
        </div>
      </div>

      ${
        newOrds.length > 0
          ? `<div class="space-y-3">
              <div class="flex items-center justify-between rounded-2xl border border-red-500/60 bg-red-600/20 px-3.5 py-2 text-xs">
                <span class="font-black text-red-300">🔔 ${newOrds.length} New ${newOrds.length === 1 ? "Order" : "Orders"} Waiting!</span>
                <button id="btn-mute-siren" type="button" class="rounded-lg bg-slate-950 px-2.5 py-1 text-[10px] font-black text-red-300 border border-red-500/40">🔇 Mute Siren</button>
              </div>
              ${newOrds
                .map((o) => {
                  const cust = o.customer_id ? state.partyMap[o.customer_id] : null;
                  const oCode = foodOrderCode(o);
                  const items = (o.items_json || []).map((i: any) => `${esc(i.name)} × ${esc(i.qty)}`).join(" • ");
                  return `
                    <div class="crwo-red-badge-pulse rounded-3xl border-4 border-red-500 bg-gradient-to-b from-red-950/80 via-slate-900 to-slate-950 p-5 text-center shadow-2xl shadow-red-600/35 space-y-3.5">
                      <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-2xl text-white shadow-lg shadow-red-600/50 ring-4 ring-red-500/35">🔔</div>
                      <div>
                        <span class="rounded-full bg-red-500 px-3 py-0.5 text-[10px] font-black uppercase tracking-widest text-white">New Order • ${esc(oCode)}</span>
                        <h2 class="mt-2 font-mono text-3xl font-black text-emerald-400">₹${esc(o.total_amount)}</h2>
                        <p class="mt-0.5 text-[11px] font-bold text-amber-200">${o.payment_mode === "online_paid" ? "PAID ONLINE ✓" : "CASH ON DELIVERY (COD)"}</p>
                      </div>
                      <button type="button" data-odetail="${esc(o.id)}" class="block w-full rounded-2xl border border-slate-700 bg-slate-950/90 p-3 text-left text-xs space-y-1">
                        <p class="font-black text-white">${items || "Kirana Items"}</p>
                        ${cust ? `<p class="text-slate-300">Customer: <b>${esc(cust.full_name || "Guest")}</b></p>` : ""}
                        <p class="truncate text-slate-400">📍 ${esc(o.drop_address || "Delivery Address")}</p>
                        ${o.cooking_note ? `<p class="rounded-lg bg-red-950/50 px-2 py-1 text-[11px] font-bold text-amber-200">📝 ${esc(o.cooking_note)}</p>` : ""}
                      </button>
                      ${
                        o.payment_mode === "online_paid"
                          ? (() => {
                              const pUrl = resolveProofUrl(o.payment_proof_path);
                              return `<div class="rounded-2xl border border-emerald-400/50 bg-slate-950/95 p-3 text-left text-xs space-y-2">
                                <div class="flex items-center justify-between gap-2">
                                  <div class="min-w-0">
                                    <p class="text-[9px] font-black uppercase text-emerald-300">Mandatory Payment Verification</p>
                                    <p class="truncate font-mono text-xs font-black text-white">UTR: ${esc(o.payment_utr || "Missing")}</p>
                                  </div>
                                  <span class="shrink-0 rounded-full px-2 py-0.5 text-[9px] font-black ${o.payment_verified_by_merchant ? "bg-emerald-500 text-slate-950" : "bg-red-600 text-white"}">${o.payment_verified_by_merchant ? "VERIFIED" : "VERIFY FIRST"}</span>
                                </div>
                                ${
                                  pUrl
                                    ? `<button type="button" data-zoomproof="${esc(pUrl)}" data-zoomtitle="${esc(oCode + " • ₹" + o.total_amount)}" data-zoomutr="${esc(o.payment_utr || "")}" class="block w-full overflow-hidden rounded-xl border border-sky-400/40 bg-slate-900">
                                        <img src="${esc(pUrl)}" alt="Payment Proof" class="h-36 w-full object-contain bg-slate-950"/>
                                        <span class="block bg-sky-500/20 py-1.5 text-center text-[10px] font-black text-sky-300">🔍 Tap to Zoom Payment Screenshot</span>
                                      </button>`
                                    : `<p class="rounded-xl bg-red-950/50 py-2 text-center text-[10px] font-bold text-red-300">No screenshot uploaded yet — verify carefully!</p>`
                                }
                              </div>`;
                            })()
                          : ""
                      }
                      <div class="grid grid-cols-2 gap-2.5">
                        <button data-ocanc="${esc(o.id)}" type="button" class="rounded-2xl border border-red-500/50 bg-red-950/50 py-3 text-xs font-black text-red-300">REJECT</button>
                        <button data-oprep="${esc(o.id)}" type="button" class="rounded-2xl bg-gradient-to-r from-red-600 to-rose-500 py-3 text-xs font-black text-white shadow-lg shadow-red-600/35">${o.payment_mode === "online_paid" && !o.payment_verified_by_merchant ? "VERIFY &amp; ACCEPT" : "ACCEPT"}</button>
                      </div>
                    </div>`;
                })
                .join("")}
            </div>`
          : ""
      }
      ${!state.merchant.is_approved ? `<div class="rounded-2xl border border-red-500/40 bg-red-950/30 p-3.5 text-xs font-bold text-amber-200">Pending admin approval. Once approved, customers can see your kirana store live.</div>` : ""}

      ${
        newOrds.length + prepOrds.length + readyOrds.length === 0
          ? `<div class="rounded-3xl border border-red-500/35 bg-gradient-to-b from-red-950/30 via-slate-900 to-slate-950 px-5 py-8 text-center space-y-3 shadow-xl">
              <div class="crwo-radar-wrap">
                <span class="crwo-radar-ring r1"></span>
                <span class="crwo-radar-ring r2"></span>
                <span class="crwo-radar-ring r3"></span>
                <span class="crwo-radar-ring r4"></span>
                <span class="crwo-radar-core">🛒</span>
              </div>
              <div class="inline-flex items-center gap-1.5 rounded-full border border-red-500/45 bg-red-600/20 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-red-300">
                <span class="inline-block h-2 w-2 rounded-full bg-red-500 animate-pulse"></span>
                ${state.merchant.is_online ? "KIRANA RADAR LIVE • 10 KM" : "STORE OFFLINE"}
              </div>
              <p class="text-sm font-black text-white">No Live Orders Right Now</p>
              <p class="text-xs text-slate-400">${state.merchant.is_online ? "Scanning nearby customers — new orders ring loudly with red alert badge." : "Toggle ON above to activate your Kirana radar."}</p>
            </div>`
          : `
            ${prepOrds.map((o) => card(o, "PACKING", "bg-sky-500/20 text-sky-300")).join("")}
            ${readyOrds.map((o) => card(o, o.status.replace(/_/g, " "), "bg-emerald-500/20 text-emerald-300")).join("")}
          `
      }
    </div>`;
}

const KIRANA_CATEGORIES = [
  "Atta, Rice & Grains",
  "Dal & Pulses",
  "Oil, Ghee & Masala",
  "Dairy, Bread & Eggs",
  "Snacks, Biscuits & Namkeen",
  "Cold Drinks & Juices",
  "Tea, Coffee & Beverages",
  "Dry Fruits & Nuts",
  "Noodles, Pasta & Instant Food",
  "Sauces, Jams & Spreads",
  "Sugar, Salt & Baking",
  "Breakfast & Cereals",
  "Fruits & Vegetables",
  "Frozen & Ice Cream",
  "Personal Care & Bath",
  "Hair & Skin Care",
  "Oral Care",
  "Home Care & Detergents",
  "Cleaning Supplies",
  "Pooja Needs",
  "Baby Care",
  "Pet Care",
  "Stationery & Batteries",
  "Grocery",
];

function renderMenuTab(): string {
  const dd = state.dishDraft;
  return `
    <div class="space-y-4">
      <form id="dish-form" class="rounded-3xl border border-red-500/35 bg-slate-900 p-4 space-y-3 text-xs">
        <p class="text-xs font-black uppercase tracking-wider text-red-400">+ Add New Product</p>
        <input name="name" required value="${esc(dd.name)}" placeholder="Product Name (e.g. Aashirvaad Atta 5kg) *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
        <div class="grid grid-cols-2 gap-2">
          <input name="price" type="number" required min="1" value="${esc(dd.price)}" placeholder="Price ₹ *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
          <select name="is_veg" class="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2.5 text-white">
            <option value="true"${dd.is_veg !== "false" ? " selected" : ""}>Veg / General</option>
            <option value="false"${dd.is_veg === "false" ? " selected" : ""}>Non-Veg</option>
          </select>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <select name="category" class="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2.5 text-white">
            ${KIRANA_CATEGORIES.map((c) => `<option value="${esc(c)}"${dd.category === c ? " selected" : ""}>${esc(c)}</option>`).join("")}
          </select>
          <input name="unit" list="kirana-unit-list" value="${esc(dd.unit || "1 pack")}" placeholder="Unit (1 kg, 1 pack)" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
          <datalist id="kirana-unit-list">
            <option value="1 pack"/><option value="1 kg"/><option value="2 kg"/><option value="5 kg"/><option value="10 kg"/>
            <option value="500 g"/><option value="250 g"/><option value="100 g"/><option value="1 L"/><option value="500 ml"/>
            <option value="1 pc"/><option value="1 dozen"/><option value="1 box"/>
          </datalist>
        </div>
        <div class="flex items-center gap-2">
          <input name="description" value="${esc(dd.description)}" placeholder="Brand / short description (optional)" class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
          <label class="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-red-500/45 bg-red-600/15 px-3 py-2 text-[11px] font-bold text-red-300">
            ${state.dishPreview ? `<img src="${state.dishPreview}" class="h-6 w-6 rounded object-cover"/>` : ""}
            <span id="dish-file-lbl" class="max-w-[100px] truncate">${state.dishFile ? `✓ ${esc(state.dishFile.name)}` : "📷 Photo"}</span>
            <input id="dish-file" type="file" accept="image/*" class="hidden"/>
          </label>
        </div>
        <button type="submit" ${state.busy ? "disabled" : ""} class="w-full rounded-xl bg-red-600 py-3 text-xs font-black text-white shadow-lg disabled:opacity-60">
          ${state.busy ? "Uploading & Publishing..." : "Publish Product"}
        </button>
      </form>

      <div class="space-y-2.5">
        <p class="px-1 text-[11px] font-black uppercase text-slate-400">Your Products (${state.menu.length})</p>
        ${
          state.menu.length === 0
            ? `<div class="rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">No products yet. Add your first Kirana product above.</div>`
            : state.menu
                .map(
                  (it) => `
                  <div class="flex items-center gap-3 rounded-3xl border ${it.is_out_of_stock ? "border-red-500/35" : "border-slate-800"} bg-slate-900 p-3">
                    ${it.image_url ? `<img src="${esc(it.image_url)}" class="h-16 w-16 shrink-0 rounded-2xl object-cover ${it.is_out_of_stock ? "grayscale opacity-60" : ""}"/>` : `<div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-slate-800 text-2xl">🛒</div>`}
                    <div class="min-w-0 flex-1 space-y-0.5">
                      <p class="truncate text-sm font-black text-white">${esc(it.name)}</p>
                      <p class="text-[11px] font-bold ${it.is_veg ? "text-emerald-400" : "text-red-400"}">● ${it.is_veg ? "VEG" : "NON-VEG"} · ₹${esc(it.price)}${it.unit ? ` / ${esc(it.unit)}` : ""}${it.category ? ` · ${esc(it.category)}` : ""}</p>
                      <div class="flex flex-wrap gap-1.5 pt-1">
                        <button data-dtog="${esc(it.id)}" data-pub="${it.is_published ? "1" : "0"}" class="rounded-lg px-2 py-1 text-[10px] font-black ${it.is_published ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"}">${it.is_published ? "LIVE" : "HIDDEN"}</button>
                        <button data-doos="${esc(it.id)}" data-oos="${it.is_out_of_stock ? "1" : "0"}" class="rounded-lg px-2 py-1 text-[10px] font-black ${it.is_out_of_stock ? "bg-red-500/25 text-red-300" : "bg-red-600/20 text-red-300"}">${it.is_out_of_stock ? "SOLD OUT" : "In Stock"}</button>
                        <button data-dedit="${esc(it.id)}" class="rounded-lg bg-sky-500/20 px-2 py-1 text-[10px] font-black text-sky-300">Edit</button>
                        <button data-ddel="${esc(it.id)}" class="rounded-lg bg-red-950/60 px-2 py-1 text-[10px] font-black text-red-300">Delete</button>
                      </div>
                    </div>
                  </div>`
                )
                .join("")
        }
      </div>
    </div>`;
}

function settledByLabel(v?: string | null): string {
  if (v === "company") return "CRWO (Company)";
  if (v === "customer") return "By Customer";
  if (v === "rider_hand_cash") return "By Rider (In-Hand Cash)";
  return "Pending";
}

function renderWalletTab(): string {
  const pool = state.orders
    .filter((o) => state.ledgerShowCancelled || o.status !== "cancelled")
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const q = state.ledgerSearch.trim().toLowerCase();
  const matchesSearch = (o: any, extraUtr = "") => {
    if (!q) return true;
    const cust = o.customer_id ? state.partyMap[o.customer_id] : null;
    const rdr = o.rider_id ? state.partyMap[o.rider_id] : null;
    const oCode = foodOrderCode(o);
    const itemsStr = (o.items_json || []).map((i: any) => i.name).join(" ");
    const dtStr = formatDateTime(o.created_at);
    return (
      oCode.toLowerCase().includes(q) ||
      String(cust?.full_name || "").toLowerCase().includes(q) ||
      String(rdr?.full_name || "").toLowerCase().includes(q) ||
      String(o.payment_utr || "").toLowerCase().includes(q) ||
      extraUtr.toLowerCase().includes(q) ||
      itemsStr.toLowerCase().includes(q) ||
      dtStr.toLowerCase().includes(q)
    );
  };

  const codAll = pool.filter((o) => o.payment_mode !== "online_paid");
  const paidAll = pool.filter((o) => o.payment_mode === "online_paid");

  const codRows = codAll.filter((o) => {
    const cs = state.codSettlementMap[o.id];
    return matchesSearch(o, String(cs?.utr_no || o.cod_utr_no || ""));
  });
  const paidRows = paidAll.filter((o) => matchesSearch(o, String(o.payment_utr || "")));

  const codTotalAmt = codAll.reduce((s, o) => s + Number(o.total_amount || 0), 0);
  const paidTotalAmt = paidAll.reduce((s, o) => s + Number(o.total_amount || 0), 0);
  const totalSales = codTotalAmt + paidTotalAmt;

  let codUnpaidCount = 0;
  let companyPendingDue = 0;
  let companyPaidTotal = 0;
  codAll.forEach((o) => {
    const cs = state.codSettlementMap[o.id];
    const rStatus = cs?.rest_payment_status || cs?.payment_status;
    const isPaid = rStatus ? rStatus === "paid" : Boolean(o.cod_confirmed_by_merchant);
    if (o.status === "delivered" || o.status === "completed") {
      companyPaidTotal += Number(cs?.rest_paid_amount ?? 0);
      if (!isPaid) {
        codUnpaidCount += 1;
        companyPendingDue += Number(cs?.rest_remaining_due ?? cs?.remaining_due ?? Math.max(0, Number(o.total_amount || 0) - Number(o.delivery_fee || 0) - Number(o.pickup_fee || 0)));
      }
    }
  });

  const renderCodGrid = () => `
    <div class="space-y-2 rounded-3xl border-2 border-red-500/45 bg-slate-900 p-3.5 shadow-xl">
      <div class="flex flex-wrap items-center justify-between gap-2 px-1">
        <div>
          <p class="text-xs font-black uppercase tracking-wider text-red-300">COD Orders Only (${codRows.length})</p>
          <p class="text-[10px] text-slate-400">Company auto-updates when Rider clears floating cash • Mark Customer / Rider cash to zero Rider floating cash</p>
        </div>
        <span class="rounded-full bg-red-600/25 px-2.5 py-1 font-mono text-[10px] font-black text-red-300">Unpaid: ${codUnpaidCount} (₹${companyPendingDue.toFixed(0)})</span>
      </div>
      <div class="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950">
        <table class="min-w-[1180px] w-full text-left text-[11px] border-collapse">
          <thead>
            <tr class="border-b border-slate-800 bg-slate-900 text-[10px] font-black uppercase tracking-wider text-amber-200">
              <th class="px-3 py-2.5">Sl No</th>
              <th class="px-3 py-2.5">Date &amp; Time</th>
              <th class="px-3 py-2.5">Order ID</th>
              <th class="px-3 py-2.5">Particulars</th>
              <th class="px-3 py-2.5">Total Order Bill</th>
              <th class="px-3 py-2.5">Payment Status</th>
              <th class="px-3 py-2.5">UTR</th>
              <th class="px-3 py-2.5">Payment Proof</th>
              <th class="px-3 py-2.5">Payment Date</th>
              <th class="px-3 py-2.5">Payment Collected By</th>
              <th class="px-3 py-2.5">Confirm</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800/80">
            ${
              codRows.length === 0
                ? `<tr><td colspan="11" class="px-4 py-8 text-center text-xs text-slate-500">No COD orders found.</td></tr>`
                : codRows
                    .map((o, idx) => {
                      const cs = state.codSettlementMap[o.id];
                      const cust = o.customer_id ? state.partyMap[o.customer_id] : null;
                      const rdr = o.rider_id ? state.partyMap[o.rider_id] : null;
                      const oCode = foodOrderCode(o);
                      const isDelivered = o.status === "delivered" || o.status === "completed";
                      const isPaid = cs ? (cs.rest_payment_status || cs.payment_status) === "paid" : Boolean(o.cod_confirmed_by_merchant);
                      const settledVia = cs?.rest_settled_via || cs?.settled_via || o.cod_collected_by || null;
                      const utrDisp = cs?.rest_utr_no || cs?.utr_no || o.cod_utr_no || o.doorstep_utr || "—";
                      const payDate = cs?.rest_payment_date || cs?.payment_date || o.cod_payment_date || null;
                      const remDue = Number(cs?.rest_remaining_due ?? cs?.remaining_due ?? 0);
                      const foodBill = Number(o.items_total || 0);
                      const gstAmt = Number(o.gst_amount ?? 0);
                      const proofUrl = resolveProofUrl(cs?.rest_proof_url || o.cod_proof_url || o.doorstep_proof_path);
                      const draft = state.codCollectedByDraft[o.id] || "";
                      const busy = state.codBusyId === o.id;
                      const particulars = (o.items_json || []).map((i: any) => `${esc(i.name)} ×${esc(i.qty)}`).join(", ") || "Kirana Order";
                      return `
                        <tr class="hover:bg-slate-900/70">
                          <td class="px-3 py-2.5 font-mono font-bold text-slate-400">${idx + 1}</td>
                          <td class="px-3 py-2.5 whitespace-nowrap text-slate-300">${esc(formatDateTime(o.created_at))}</td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            <button type="button" data-odetail="${esc(o.id)}" class="font-mono font-black text-red-300 underline decoration-dotted">${esc(oCode)}</button>
                          </td>
                          <td class="px-3 py-2.5 max-w-[220px]">
                            <p class="truncate font-bold text-white">${particulars}</p>
                            <p class="truncate text-[10px] text-slate-400">C: ${esc(cust?.full_name || "Customer")}${rdr ? ` • R: ${esc(rdr.full_name)}` : ""}</p>
                          </td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            <p class="font-mono text-xs font-black text-white">₹${esc(o.total_amount)}</p>
                            <p class="text-[9px] text-slate-400">Items ₹${foodBill} + GST ₹${gstAmt}</p>
                          </td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            ${
                              !isDelivered
                                ? `<span class="rounded-full bg-sky-500/20 px-2.5 py-0.5 text-[9px] font-black text-sky-300">IN PROGRESS</span>`
                                : isPaid
                                ? `<span class="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[9px] font-black text-emerald-300">PAID</span>`
                                : `<span class="rounded-full bg-red-500/25 px-2.5 py-0.5 text-[9px] font-black text-red-300">UNPAID${remDue > 0 ? ` • ₹${remDue.toFixed(0)}` : ""}</span>`
                            }
                          </td>
                          <td class="px-3 py-2.5 whitespace-nowrap font-mono text-[10px] ${isPaid ? "text-emerald-300 font-bold" : "text-slate-500"}">${esc(utrDisp)}</td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            ${
                              proofUrl
                                ? `<button type="button" data-zoomproof="${esc(proofUrl)}" data-zoomtitle="${esc(oCode + " • COD Proof")}" data-zoomutr="${esc(utrDisp)}" class="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[10px] font-bold text-sky-300"><img src="${esc(proofUrl)}" class="h-5 w-5 rounded object-cover"/>View</button>`
                                : `<span class="text-slate-600">—</span>`
                            }
                          </td>
                          <td class="px-3 py-2.5 whitespace-nowrap text-[10px] text-slate-300">${payDate ? esc(formatDateTime(payDate)) : `<span class="text-red-400/80">Pending</span>`}</td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            ${
                              isPaid
                                ? `<span class="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[10px] font-black text-emerald-300">${esc(settledByLabel(settledVia))}</span>`
                                : !isDelivered
                                ? `<span class="text-[10px] text-slate-500">Wait Delivery</span>`
                                : `<select data-codsrc="${esc(o.id)}" class="rounded-lg border border-red-500/45 bg-slate-900 px-2 py-1.5 text-[10px] font-bold text-white">
                                    <option value="">Select Source...</option>
                                    <option value="company" disabled>Company (Auto via Floating Cash)</option>
                                    <option value="customer"${draft === "customer" ? " selected" : ""}>By Customer</option>
                                    <option value="rider_hand_cash"${draft === "rider_hand_cash" ? " selected" : ""}>By Rider (In-Hand Cash)</option>
                                  </select>`
                            }
                          </td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            ${
                              isPaid
                                ? `<span class="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[10px] font-black text-emerald-300">LOCKED ✓</span>`
                                : !isDelivered
                                ? `<span class="text-slate-600">—</span>`
                                : `<button type="button" data-codconf="${esc(o.id)}" ${busy ? "disabled" : ""} class="rounded-lg bg-emerald-500 px-3 py-1.5 text-[10px] font-black text-slate-950 disabled:opacity-50">${busy ? "Saving..." : "Confirm"}</button>`
                            }
                          </td>
                        </tr>`;
                    })
                    .join("")
            }
          </tbody>
        </table>
      </div>
    </div>`;

  const renderPaidGrid = () => `
    <div class="space-y-2 rounded-3xl border-2 border-emerald-500/45 bg-slate-900 p-3.5 shadow-xl">
      <div class="flex flex-wrap items-center justify-between gap-2 px-1">
        <div>
          <p class="text-xs font-black uppercase tracking-wider text-emerald-300">Paid Orders Only (${paidRows.length})</p>
          <p class="text-[10px] text-slate-400">Online UPI paid orders auto-marked PAID with mandatory UTR &amp; Screenshot verification</p>
        </div>
        <span class="rounded-full bg-emerald-500/20 px-2.5 py-1 font-mono text-[10px] font-black text-emerald-300">Total: ₹${paidTotalAmt.toFixed(0)}</span>
      </div>
      <div class="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950">
        <table class="min-w-[1180px] w-full text-left text-[11px] border-collapse">
          <thead>
            <tr class="border-b border-slate-800 bg-slate-900 text-[10px] font-black uppercase tracking-wider text-emerald-200">
              <th class="px-3 py-2.5">Sl No</th>
              <th class="px-3 py-2.5">Date &amp; Time</th>
              <th class="px-3 py-2.5">Order ID</th>
              <th class="px-3 py-2.5">Particulars</th>
              <th class="px-3 py-2.5">Total Order Bill</th>
              <th class="px-3 py-2.5">Payment Status</th>
              <th class="px-3 py-2.5">UTR</th>
              <th class="px-3 py-2.5">Payment Proof</th>
              <th class="px-3 py-2.5">Payment Date</th>
              <th class="px-3 py-2.5">Payment Collected By</th>
              <th class="px-3 py-2.5">Verification</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800/80">
            ${
              paidRows.length === 0
                ? `<tr><td colspan="11" class="px-4 py-8 text-center text-xs text-slate-500">No online paid orders found.</td></tr>`
                : paidRows
                    .map((o, idx) => {
                      const cust = o.customer_id ? state.partyMap[o.customer_id] : null;
                      const rdr = o.rider_id ? state.partyMap[o.rider_id] : null;
                      const oCode = foodOrderCode(o);
                      const foodBill = Number(o.items_total || 0);
                      const gstAmt = Number(o.gst_amount ?? 0);
                      const pUrl = resolveProofUrl(o.payment_proof_path);
                      const verified = Boolean(o.payment_verified_by_merchant);
                      const particulars = (o.items_json || []).map((i: any) => `${esc(i.name)} ×${esc(i.qty)}`).join(", ") || "Kirana Order";
                      return `
                        <tr class="hover:bg-slate-900/70">
                          <td class="px-3 py-2.5 font-mono font-bold text-slate-400">${idx + 1}</td>
                          <td class="px-3 py-2.5 whitespace-nowrap text-slate-300">${esc(formatDateTime(o.created_at))}</td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            <button type="button" data-odetail="${esc(o.id)}" class="font-mono font-black text-emerald-300 underline decoration-dotted">${esc(oCode)}</button>
                          </td>
                          <td class="px-3 py-2.5 max-w-[220px]">
                            <p class="truncate font-bold text-white">${particulars}</p>
                            <p class="truncate text-[10px] text-slate-400">C: ${esc(cust?.full_name || "Customer")}${rdr ? ` • R: ${esc(rdr.full_name)}` : ""}</p>
                          </td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            <p class="font-mono text-xs font-black text-emerald-400">₹${esc(o.total_amount)}</p>
                            <p class="text-[9px] text-slate-400">Items ₹${foodBill} + GST ₹${gstAmt}</p>
                          </td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            <span class="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[9px] font-black text-emerald-300">PAID</span>
                          </td>
                          <td class="px-3 py-2.5 whitespace-nowrap font-mono font-black text-white">${esc(o.payment_utr || "Missing")}</td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            ${
                              pUrl
                                ? `<button type="button" data-zoomproof="${esc(pUrl)}" data-zoomtitle="${esc(oCode + " • ₹" + o.total_amount + " (Online Paid)")}" data-zoomutr="${esc(o.payment_utr || "")}" class="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-black text-emerald-300"><img src="${esc(pUrl)}" class="h-6 w-6 rounded object-cover"/>Zoom</button>`
                                : `<span class="text-[10px] font-bold text-red-400">No Image</span>`
                            }
                          </td>
                          <td class="px-3 py-2.5 whitespace-nowrap text-[10px] text-slate-300">${esc(formatDateTime(o.created_at))}</td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            <span class="rounded-lg bg-sky-500/15 px-2.5 py-1 text-[10px] font-bold text-sky-300">Online (Direct UPI)</span>
                          </td>
                          <td class="px-3 py-2.5 whitespace-nowrap">
                            ${
                              verified
                                ? `<span class="rounded-lg bg-emerald-500 px-2.5 py-1 text-[10px] font-black text-slate-950">VERIFIED ✓</span>`
                                : `<button type="button" data-verifypay="${esc(o.id)}" class="rounded-lg bg-amber-400 px-3 py-1.5 text-[10px] font-black text-slate-950">Verify Proof</button>`
                            }
                          </td>
                        </tr>`;
                    })
                    .join("")
            }
          </tbody>
        </table>
      </div>
    </div>`;

  return `
    <div class="space-y-4">
      <div class="rounded-3xl border border-red-500/30 bg-gradient-to-br from-amber-500/15 via-slate-900 to-emerald-500/10 p-4 text-center space-y-1">
        <p class="text-[10px] font-bold uppercase tracking-wider text-slate-300">Total Kirana Revenue (COD + Online Paid)</p>
        <p class="font-mono text-3xl font-black text-emerald-400">₹${totalSales.toFixed(0)}</p>
        <p class="text-[11px] text-red-300">${pool.length} Orders · 0% Commission</p>
      </div>
      <div class="grid grid-cols-2 gap-2.5 text-center">
        <div class="rounded-2xl border border-red-500/35 bg-slate-900 p-3">
          <p class="text-[10px] font-bold uppercase text-red-300">COD Orders (${codAll.length})</p>
          <p class="mt-0.5 font-mono text-xl font-black text-red-300">₹${codTotalAmt.toFixed(0)}</p>
          <p class="text-[9px] text-slate-400">Pending: ₹${companyPendingDue.toFixed(0)} (${codUnpaidCount}) · Paid: ₹${companyPaidTotal.toFixed(0)}</p>
        </div>
        <div class="rounded-2xl border border-emerald-500/35 bg-slate-900 p-3">
          <p class="text-[10px] font-bold uppercase text-emerald-300">Online Paid (${paidAll.length})</p>
          <p class="mt-0.5 font-mono text-xl font-black text-emerald-400">₹${paidTotalAmt.toFixed(0)}</p>
          <p class="text-[9px] text-slate-400">Auto-Marked PAID</p>
        </div>
      </div>

      <!-- LARGE Realtime Floating Cash Settlement Button & Live Tracker (Kirana) -->
      ${(() => {
        const fs = computeMerchantFloatingStats();
        const displayBal = Math.max(0, state.rtDisplayPending ?? fs.pending);
        const isPending = displayBal > 0;
        const flash = state.rtSettledFlash;
        const showFlash = Boolean(flash && flash.until > Date.now());
        const isOpen = Boolean(state.rtPanelOpen);
        const lastTime = state.rtLastUpdatedAt
          ? new Date(state.rtLastUpdatedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
          : "—";
        const btnStyle = isPending
          ? "border-red-400/75 bg-gradient-to-r from-red-600/30 via-rose-500/20 to-slate-950"
          : "border-emerald-500/60 bg-gradient-to-r from-emerald-600/25 via-emerald-500/10 to-slate-950";
        const pillStyle = isPending ? "bg-red-500 text-white" : "bg-emerald-500 text-slate-950";
        const pingStyle = state.rtLive ? (isPending ? "bg-red-400" : "bg-emerald-400") : "bg-slate-400";
        const dotStyle = state.rtLive ? (isPending ? "bg-red-500" : "bg-emerald-400") : "bg-slate-500";
        return `
          <div class="space-y-2.5">
            <button id="m-rt-settle-btn" type="button" class="w-full rounded-3xl border-2 p-4 text-left shadow-xl transition-all active:scale-[0.99] ${btnStyle}">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="min-w-0 flex items-center gap-3">
                  <span class="relative flex h-3.5 w-3.5 shrink-0">
                    <span class="absolute inline-flex h-full w-full animate-ping rounded-full ${pingStyle} opacity-75"></span>
                    <span class="relative inline-flex h-3.5 w-3.5 rounded-full ${dotStyle}"></span>
                  </span>
                  <div class="min-w-0">
                    <p class="text-sm font-black tracking-tight text-white">${isPending ? "⚡" : "✅"} Realtime Floating Cash Settlement</p>
                    <p class="mt-0.5 text-[11px] font-semibold text-slate-300">${state.rtLive ? "LIVE · Auto-drains to ₹0" : "Syncing realtime..."} · ${codUnpaidCount} Unpaid COD Order${codUnpaidCount === 1 ? "" : "s"} · ${isOpen ? "Hide ▲" : "Tap to view ▼"}</p>
                  </div>
                </div>
                <span id="m-rt-btn-bal" class="shrink-0 whitespace-nowrap rounded-2xl px-4 py-2 font-mono text-base font-black shadow-lg ${pillStyle}">${isPending ? `₹${displayBal.toFixed(0)} Pending` : "₹0 Pending"}</span>
              </div>
              <div class="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-950/90">
                <div class="h-full rounded-full transition-all duration-500 ${fs.clearedPct >= 100 ? "bg-emerald-500" : "bg-red-500"}" style="width:${fs.clearedPct}%"></div>
              </div>
              <div class="mt-1.5 flex items-center justify-between text-[10px] font-bold">
                <span class="${isPending ? "text-red-300" : "text-emerald-300"}">${fs.clearedPct}% Cleared · Collected ₹${fs.totalCollected.toFixed(0)}</span>
                <span class="text-emerald-400">Settled -₹${fs.totalSettled.toFixed(0)}</span>
              </div>
            </button>

            ${showFlash ? `<div class="flex items-center justify-center gap-2 rounded-2xl border border-emerald-500/55 bg-emerald-950/70 px-4 py-2 text-xs font-black text-emerald-300 animate-pulse">✓ Live Settlement Applied: -₹${flash!.diff.toFixed(0)} · ${fs.pending <= 0 ? "Cleared to ₹0!" : `₹${fs.pending.toFixed(0)} remaining`}</div>` : ""}

            ${
              isOpen
                ? `<div class="rounded-3xl border-2 border-red-500/45 bg-slate-950 p-4 space-y-3 shadow-2xl">
                    <div class="flex items-center justify-between gap-2">
                      <div>
                        <p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Live Pending Floating Cash (${esc("Kirana")})</p>
                        <p id="m-rt-panel-bal" class="font-mono text-4xl font-black ${isPending ? "text-red-300" : "text-emerald-400"}">₹${displayBal.toFixed(0)}</p>
                      </div>
                      <div class="text-right space-y-1">
                        <span class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-black text-emerald-300">${fs.clearedPct}% Cleared</span>
                        <p class="text-[10px] text-slate-400">Updated ${esc(lastTime)}</p>
                      </div>
                    </div>

                    <div class="grid grid-cols-2 gap-2 text-xs">
                      <div class="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                        <p class="text-[10px] text-slate-400">Total COD Collected</p>
                        <p class="mt-0.5 font-mono text-base font-black text-white">₹${fs.totalCollected.toFixed(0)}</p>
                      </div>
                      <div class="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                        <p class="text-[10px] text-slate-400">Total Settled</p>
                        <p class="mt-0.5 font-mono text-base font-black text-emerald-400">-₹${fs.totalSettled.toFixed(0)}</p>
                      </div>
                      <div class="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                        <p class="text-[10px] text-slate-400">Online Payment</p>
                        <p class="mt-0.5 font-mono text-sm font-black text-sky-300">₹${fs.byMedium.razorpay.toFixed(0)}</p>
                      </div>
                      <div class="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                        <p class="text-[10px] text-slate-400">Direct / Hand Cash</p>
                        <p class="mt-0.5 font-mono text-sm font-black text-amber-300">₹${fs.byMedium.direct.toFixed(0)}</p>
                      </div>
                      <div class="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                        <p class="text-[10px] text-slate-400">Company / Admin</p>
                        <p class="mt-0.5 font-mono text-sm font-black text-purple-300">₹${fs.byMedium.company.toFixed(0)}</p>
                      </div>
                      <div class="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                        <p class="text-[10px] text-slate-400">Auto-Settle / Deduct</p>
                        <p class="mt-0.5 font-mono text-sm font-black text-emerald-300">₹${fs.byMedium.auto.toFixed(0)}</p>
                      </div>
                    </div>

                    ${
                      fs.byRider.length > 0
                        ? `<div class="space-y-1.5">
                            <p class="text-[10px] font-black uppercase tracking-wider text-slate-400">Riders Holding Pending COD (${fs.byRider.length})</p>
                            ${fs.byRider
                              .map(
                                (r) =>
                                  `<div class="flex items-center justify-between gap-2 rounded-2xl border border-red-500/45 bg-slate-900 px-3 py-2 text-xs">
                                    <div class="min-w-0">
                                      <p class="truncate font-bold text-white">${esc(r.name)}</p>
                                      ${r.phone ? `<a href="tel:${esc(r.phone)}" class="text-[10px] font-bold text-sky-400">📞 ${esc(r.phone)}</a>` : ""}
                                    </div>
                                    <span class="shrink-0 font-mono text-sm font-black text-red-300">₹${r.due.toFixed(0)}</span>
                                  </div>`
                              )
                              .join("")}
                          </div>`
                        : `<div class="rounded-2xl bg-emerald-500/10 px-3 py-2.5 text-center text-xs font-black text-emerald-300">✓ No rider is currently holding pending COD cash (₹0).</div>`
                    }

                    <p class="text-[10px] leading-relaxed text-slate-400">Auto-updates in realtime whenever pending COD is settled via Company, Admin, Rider Online, or Direct Cash — automatically counting down to ₹0.</p>

                    <div class="flex items-center gap-2">
                      <button id="m-rt-sync" type="button" ${state.rtSyncing ? "disabled" : ""} class="flex-1 rounded-2xl border border-slate-700 bg-slate-900 py-2.5 text-xs font-black text-white disabled:opacity-50">${state.rtSyncing ? "Syncing..." : "↻ Sync Now"}</button>
                      ${
                        fs.pending <= 0
                          ? `<span class="flex-1 rounded-2xl bg-emerald-500/15 py-2.5 text-center text-xs font-black text-emerald-300">✓ All Settled (₹0)</span>`
                          : `<span class="flex-1 rounded-2xl bg-slate-900 border border-red-500/45 py-2.5 text-center text-[11px] font-black text-red-300">Pending: ₹${fs.pending.toFixed(0)}</span>`
                      }
                    </div>
                  </div>`
                : ""
            }
          </div>`;
      })()}

      <!-- Unified Search Bar for both COD & Paid Grids -->
      <div class="flex items-center gap-2">
        <input id="ledger-search" value="${esc(state.ledgerSearch)}" placeholder="Search Order ID, rider, customer, UTR, date..." class="min-w-0 flex-1 rounded-2xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs text-white placeholder-slate-400"/>
        ${state.ledgerSearch ? `<button id="ledger-search-clr" type="button" class="shrink-0 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-bold text-slate-300">Clear</button>` : ""}
      </div>

      <!-- UPPER GRID: COD ORDERS ONLY -->
      ${renderCodGrid()}

      <!-- LOWER GRID: PAID ORDERS ONLY -->
      ${renderPaidGrid()}

      <p class="text-center text-[10px] text-slate-500">Scroll each table left/right to inspect all 11 columns. Direct Customer/Rider COD confirmation immediately zeros that order's floating cash for the rider.</p>

      <!-- Raw Floating Cash Ledger Audit -->
      <div class="rounded-3xl border border-slate-800 bg-slate-900 p-4 space-y-2 text-xs">
        <p class="font-black uppercase text-slate-400 text-[10px]">Floating Cash Ledger Audit (${state.ledger.length})</p>
        ${
          state.ledger.length === 0
            ? `<p class="text-slate-500">No ledger entries yet.</p>`
            : state.ledger
                .slice(0, 25)
                .map((l) => {
                  const isAdd = l.entry_type === "cod_collected";
                  return `<div class="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
                    <div class="min-w-0">
                      <p class="truncate font-bold text-white">${esc(l.note || l.entry_type)}</p>
                      <p class="text-[10px] text-slate-400">${esc(formatDateTime(l.created_at))}${l.utr_no ? ` • UTR: ${esc(l.utr_no)}` : ""}${l.proof_url ? ` • <button type="button" data-zoomproof="${esc(l.proof_url)}" data-zoomtitle="CRWO Company Payout Proof" data-zoomutr="${esc(l.utr_no || "")}" class="font-bold text-sky-400 underline">View UPI Photo</button>` : ""}</p>
                    </div>
                    <span class="shrink-0 font-mono font-black ${isAdd ? "text-red-300" : "text-emerald-400"}">${isAdd ? "+" : "-"}₹${esc(l.amount)}</span>
                  </div>`;
                })
                .join("")
        }
      </div>
    </div>`;
}

function renderHistoryTab(): string {
  const nowMs = Date.now();
  const rangeStart = (() => {
    if (state.historyRange === "day") {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    }
    if (state.historyRange === "week") return nowMs - 7 * 86400000;
    if (state.historyRange === "month") return nowMs - 30 * 86400000;
    if (state.historyRange === "year") return nowMs - 365 * 86400000;
    return 0;
  })();

  const allClosed = state.orders.filter((o) => {
    if (!["delivered", "completed", "cancelled"].includes(o.status)) return false;
    if (!rangeStart) return true;
    const t = new Date(o.delivered_at || o.created_at).getTime();
    return Number.isFinite(t) && t >= rangeStart;
  });
  const deliveredAll = allClosed.filter((o) => o.status === "delivered" || o.status === "completed");
  const cancelledAll = allClosed.filter((o) => o.status === "cancelled");
  const showing =
    state.historyTab === "delivered"
      ? deliveredAll
      : state.historyTab === "cancelled"
        ? cancelledAll
        : allClosed;
  const isOrderPaid = (o: any) => o.payment_mode !== "online_paid" || o.rider_pay_status === "paid" || !!o.delivery_fee_paid;

  return `
    <div class="space-y-3">
      <!-- Top Row: Total Order (Left) | Delivered | Cancelled -->
      <div class="grid grid-cols-3 gap-2 text-center">
        <button type="button" data-htab="all" class="rounded-2xl border p-2.5 transition ${state.historyTab === "all" ? "border-sky-400 bg-sky-500/20 shadow-lg shadow-sky-500/10" : "border-slate-800 bg-slate-900"}">
          <p class="text-[9px] font-black uppercase tracking-wide text-sky-300">Total Order</p>
          <p class="mt-0.5 font-mono text-xl font-black text-white">${allClosed.length}</p>
        </button>
        <button type="button" data-htab="delivered" class="rounded-2xl border p-2.5 transition ${state.historyTab === "delivered" ? "border-emerald-400 bg-emerald-500/20 shadow-lg shadow-emerald-500/10" : "border-slate-800 bg-slate-900"}">
          <p class="text-[9px] font-black uppercase tracking-wide text-emerald-300">Delivered</p>
          <p class="mt-0.5 font-mono text-xl font-black text-emerald-400">${deliveredAll.length}</p>
        </button>
        <button type="button" data-htab="cancelled" class="rounded-2xl border p-2.5 transition ${state.historyTab === "cancelled" ? "border-red-400 bg-red-500/20 shadow-lg shadow-red-500/10" : "border-slate-800 bg-slate-900"}">
          <p class="text-[9px] font-black uppercase tracking-wide text-red-300">Cancelled</p>
          <p class="mt-0.5 font-mono text-xl font-black text-red-400">${cancelledAll.length}</p>
        </button>
      </div>

      <!-- Premium Segmented Date Filter: All | Day | Week | Month | Year -->
      <div class="grid grid-cols-5 gap-1 rounded-2xl border border-red-500/25 bg-slate-900/95 p-1.5 shadow-inner">
        ${([
          ["all", "All"],
          ["day", "Day"],
          ["week", "Week"],
          ["month", "Month"],
          ["year", "Year"],
        ] as const)
          .map(
            ([key, lbl]) =>
              `<button type="button" data-hrange="${key}" class="rounded-xl py-2 text-[11px] font-black transition ${
                state.historyRange === key
                  ? "bg-gradient-to-r from-red-600 to-emerald-400 text-slate-950 shadow"
                  : "text-slate-400"
              }">${lbl}</button>`
          )
          .join("")}
      </div>

      ${
        showing.length === 0
          ? `<div class="rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">No orders found for this filter.</div>`
          : showing
              .map((o) => {
                const isCanc = o.status === "cancelled";
                const oCode = foodOrderCode(o);
                const rdr = o.rider_id ? state.partyMap[o.rider_id] : null;
                const dFee = Number(o.delivery_fee || 0) + Number(o.pickup_fee || 0);
                const isCod = o.payment_mode !== "online_paid";
                const delPaid = isOrderPaid(o);
                const rating = Number(o.customer_rating || 0);
                return `
                <div class="rounded-3xl border ${isCanc ? "border-red-500/40" : "border-emerald-500/35"} bg-slate-900 p-4 text-xs space-y-2">
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="font-mono text-xs font-black text-red-300">${esc(oCode)}</span>
                        <span class="rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${isCanc ? "bg-red-500/20 text-red-300 border border-red-500/35" : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"}">${isCanc ? "CANCELLED" : "DELIVERED"}</span>
                        <span class="rounded-full px-2 py-0.5 text-[9px] font-black ${!isCod ? "bg-sky-500/20 text-sky-300" : "bg-red-600/25 text-red-300"}">${!isCod ? "ONLINE PAID" : "COD"}</span>
                      </div>
                      <p class="mt-1 text-[10px] text-slate-400">${esc(formatDateTime(o.delivered_at || o.created_at))}</p>
                    </div>
                    <span class="shrink-0 font-mono text-base font-black text-white">₹${esc(o.total_amount)}</span>
                  </div>
                  <p class="text-slate-200">${(o.items_json || []).map((i: any) => `${esc(i.name)} × ${esc(i.qty)}`).join(", ")}</p>
                  <div class="grid grid-cols-2 gap-2 rounded-2xl bg-slate-950 p-2.5 text-[11px]">
                    <div>
                      <p class="text-[9px] font-bold uppercase text-slate-400">Rider</p>
                      <p class="truncate font-bold text-white">${esc(rdr?.full_name || "Not Assigned")}</p>
                      ${Number(o.transfer_count || 0) > 0 ? `<p class="text-[9px] font-bold text-sky-300">🔄 Transferred (${o.transfer_count}×)</p>` : ""}
                    </div>
                    <div class="text-right">
                      <p class="text-[9px] font-bold uppercase text-slate-400">Delivery Amount</p>
                      <p class="font-mono font-black text-white">₹${dFee} · <span class="${delPaid ? "text-emerald-400" : "text-red-300"}">${isCod ? "PAID (COD)" : delPaid ? "PAID" : "NOT PAID"}</span></p>
                      ${rating >= 1 ? `<p class="text-[10px] font-bold text-red-400">${"★".repeat(rating)}${"☆".repeat(Math.max(0, 5 - rating))} (${rating}/5)</p>` : `<p class="text-[9px] text-slate-500">No rating yet</p>`}
                    </div>
                  </div>
                  ${
                    isCanc && o.cancel_reason
                      ? `<div class="rounded-xl border border-red-500/35 bg-red-950/35 px-3 py-2 text-[11px] text-red-200"><b>Cancellation Reason:</b> ${esc(o.cancel_reason)}${o.cancelled_by ? ` <span class="text-red-300/80">(by ${esc(o.cancelled_by)})</span>` : ""}</div>`
                      : ""
                  }
                </div>`;
              })
              .join("")
      }
    </div>`;
}

function formatDateTime(iso?: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) + ", " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function renderDeliveryTab(): string {
  const deliveredAll = state.orders
    .filter((o) => o.status === "delivered" || o.status === "completed")
    .sort((a, b) => new Date(b.delivered_at || b.created_at).getTime() - new Date(a.delivered_at || a.created_at).getTime());

  const isOrderPaid = (o: any) => o.payment_mode !== "online_paid" || o.rider_pay_status === "paid" || !!o.delivery_fee_paid;
  const totalCount = deliveredAll.length;
  const paidCount = deliveredAll.filter(isOrderPaid).length;
  const pendingCount = deliveredAll.filter((o) => !isOrderPaid(o)).length;

  const q = state.deliverySearch.trim().toLowerCase();
  const rows = deliveredAll.filter((o) => {
    const paid = isOrderPaid(o);
    if (state.deliveryFilter === "paid" && !paid) return false;
    if (state.deliveryFilter === "pending" && paid) return false;
    if (!q) return true;
    const rdr = o.rider_id ? state.partyMap[o.rider_id] : null;
    const oCode = foodOrderCode(o);
    const dtStr = formatDateTime(o.delivered_at || o.created_at);
    const utrDisp = o.payment_mode === "cod" ? "COD" : String(o.rider_pay_utr || state.deliveryUtrMap[o.id] || "");
    return (
      String(rdr?.full_name || "").toLowerCase().includes(q) ||
      oCode.toLowerCase().includes(q) ||
      dtStr.toLowerCase().includes(q) ||
      utrDisp.toLowerCase().includes(q)
    );
  });

  return `
    <div class="space-y-3">
      <!-- 3 Header Counters: Total / Paid / Pending Delivery -->
      <div class="grid grid-cols-3 gap-2 text-center">
        <button type="button" data-delfilt="all" class="rounded-2xl border p-3 transition ${state.deliveryFilter === "all" ? "border-sky-400 bg-sky-500/20" : "border-slate-800 bg-slate-900"}">
          <p class="font-mono text-2xl font-black text-sky-400">${totalCount}</p>
          <p class="text-[10px] font-black uppercase text-sky-200">Total Delivery</p>
        </button>
        <button type="button" data-delfilt="paid" class="rounded-2xl border p-3 transition ${state.deliveryFilter === "paid" ? "border-emerald-400 bg-emerald-500/20" : "border-slate-800 bg-slate-900"}">
          <p class="font-mono text-2xl font-black text-emerald-400">${paidCount}</p>
          <p class="text-[10px] font-black uppercase text-emerald-200">Paid Delivery</p>
        </button>
        <button type="button" data-delfilt="pending" class="rounded-2xl border p-3 transition ${state.deliveryFilter === "pending" ? "border-red-500 bg-red-600/25" : "border-slate-800 bg-slate-900"}">
          <p class="font-mono text-2xl font-black text-red-400">${pendingCount}</p>
          <p class="text-[10px] font-black uppercase text-amber-200">Pending Delivery</p>
        </button>
      </div>

      <!-- Search Bar (Rider Name / Order ID / Date / UTR No) -->
      <div class="flex items-center gap-2">
        <input id="del-search" value="${esc(state.deliverySearch)}" placeholder="Search rider name, order ID, date, UTR..." class="min-w-0 flex-1 rounded-2xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs text-white placeholder-slate-400"/>
        ${state.deliverySearch ? `<button id="del-search-clr" type="button" class="shrink-0 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-bold text-slate-300">Clear</button>` : ""}
      </div>

      <!-- Scrollable Settlement Sheet -->
      <div class="overflow-x-auto rounded-3xl border border-slate-800 bg-slate-900 shadow-xl">
        <table class="min-w-[1060px] w-full text-left text-[11px] border-collapse">
          <thead>
            <tr class="border-b border-slate-800 bg-slate-950 text-[10px] font-black uppercase tracking-wider text-slate-400">
              <th class="px-3 py-3">Sl</th>
              <th class="px-3 py-3">Rider Name</th>
              <th class="px-3 py-3">Order ID</th>
              <th class="px-3 py-3">Order Payment</th>
              <th class="px-3 py-3">Date</th>
              <th class="px-3 py-3">Delivery Amt</th>
              <th class="px-3 py-3">Status</th>
              <th class="px-3 py-3">UPI Screenshot</th>
              <th class="px-3 py-3">UTR No</th>
              <th class="px-3 py-3">Pay Button</th>
              <th class="px-3 py-3">QR Scanner</th>
              <th class="px-3 py-3">Confirm</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800/80">
            ${
              rows.length === 0
                ? `<tr><td colspan="12" class="px-4 py-10 text-center text-xs text-slate-400">No delivered orders found for this filter.</td></tr>`
                : rows
                    .map((o, idx) => {
                      const rdr = o.rider_id ? state.partyMap[o.rider_id] : null;
                      const oCode = foodOrderCode(o);
                      const isCod = o.payment_mode === "cod";
                      const isPaid = isOrderPaid(o);
                      const delAmt = Number(o.delivery_fee || 0) + Number(o.pickup_fee || 0);
                      const foodBill = Number(o.items_total || 0);
                      const distKm = (Number(o.distance_km || 0) + Number(o.pickup_distance_km || 0)).toFixed(1);
                      const rdrUpi = String(rdr?.upi_id || "").trim();
                      const upiUri = rdrUpi
                        ? `upi://pay?pa=${encodeURIComponent(rdrUpi)}&pn=${encodeURIComponent(rdr?.full_name || "Rider")}&am=${delAmt.toFixed(2)}&cu=INR&tn=${encodeURIComponent("CRWO " + oCode)}`
                        : "";
                      const qrSrc = upiUri
                        ? `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(upiUri)}`
                        : "";
                      const utrVal = isCod ? "COD" : isPaid ? String(o.rider_pay_utr || "") : String(state.deliveryUtrMap[o.id] || "");
                      const previewUrl = state.deliveryPreviewMap[o.id] || "";
                      const busy = state.deliveryBusyId === o.id;
                      return `
                        <tr class="hover:bg-slate-800/40">
                          <td class="px-3 py-3 font-mono font-bold text-slate-400">${idx + 1}</td>
                          <td class="px-3 py-3">
                            <p class="font-bold text-white whitespace-nowrap">${esc(rdr?.full_name || "Rider")}</p>
                            ${rdr?.phone ? `<a href="tel:${esc(rdr.phone)}" class="text-[10px] text-sky-400 font-semibold">${esc(rdr.phone)}</a>` : ""}
                          </td>
                          <td class="px-3 py-3 font-mono font-black text-red-300 whitespace-nowrap">${esc(oCode)}</td>
                          <td class="px-3 py-3 whitespace-nowrap">
                            <span class="font-mono font-bold text-white">₹${foodBill}</span>
                            <span class="ml-1 rounded px-1.5 py-0.5 text-[9px] font-black ${isCod ? "bg-amber-400/20 text-red-300" : "bg-sky-500/20 text-sky-300"}">${isCod ? "COD" : "ONLINE"}</span>
                          </td>
                          <td class="px-3 py-3 text-slate-300 whitespace-nowrap">${esc(formatDateTime(o.delivered_at || o.created_at))}</td>
                          <td class="px-3 py-3 whitespace-nowrap">
                            <span class="font-mono text-xs font-black text-emerald-400">₹${delAmt}</span>
                            <span class="block text-[9px] text-slate-400">${distKm} km</span>
                          </td>
                          <td class="px-3 py-3 whitespace-nowrap">
                            <span class="rounded-full px-2.5 py-1 text-[9px] font-black ${isPaid ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"}">${isPaid ? "PAID" : "UNPAID"}</span>
                          </td>
                          <td class="px-3 py-3 whitespace-nowrap">
                            ${
                              isCod
                                ? `<span class="rounded-lg bg-slate-800 px-2 py-1 text-[10px] font-bold text-red-300">COD</span>`
                                : isPaid
                                ? o.rider_pay_proof_url
                                  ? `<a href="${esc(o.rider_pay_proof_url)}" target="_blank" class="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[10px] font-bold text-sky-300">View Img ↗</a>`
                                  : `<span class="text-slate-500">Locked</span>`
                                : `<label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10px] font-bold text-red-300">
                                    ${previewUrl ? `<img src="${previewUrl}" class="h-5 w-5 rounded object-cover"/><span>Change</span>` : `<span>📷 Upload</span>`}
                                    <input type="file" accept="image/*" data-delfile="${esc(o.id)}" class="hidden"/>
                                  </label>`
                            }
                          </td>
                          <td class="px-3 py-3 whitespace-nowrap">
                            ${
                              isPaid
                                ? `<span class="font-mono font-black ${isCod ? "text-red-300" : "text-emerald-300"}">${esc(utrVal || "-")}</span>`
                                : `<input type="text" data-delutr="${esc(o.id)}" value="${esc(utrVal)}" placeholder="Auto / Enter 12d UTR" class="w-36 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-[10px] font-bold text-white"/>`
                            }
                          </td>
                          <td class="px-3 py-3 whitespace-nowrap">
                            ${
                              isPaid
                                ? `<span class="text-[10px] font-bold text-emerald-400">Done ✓</span>`
                                : upiUri
                                ? `<a href="${esc(upiUri)}" class="inline-block rounded-lg bg-sky-500 px-3 py-1.5 text-[10px] font-black text-slate-950">Pay ₹${delAmt}</a>`
                                : `<span class="text-[10px] text-red-400">No Rider UPI</span>`
                            }
                          </td>
                          <td class="px-3 py-3 whitespace-nowrap">
                            ${
                              isPaid
                                ? `<span class="text-slate-600">—</span>`
                                : qrSrc
                                ? `<button type="button" data-delqr="${esc(upiUri)}" data-delqrlbl="${esc(oCode + " • ₹" + delAmt + " • " + (rdr?.full_name || "Rider"))}" class="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-white p-1">
                                    <img src="${qrSrc}" alt="QR" class="h-9 w-9 rounded"/>
                                  </button>`
                                : `<span class="text-slate-600">—</span>`
                            }
                          </td>
                          <td class="px-3 py-3 whitespace-nowrap">
                            ${
                              isPaid
                                ? `<span class="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[10px] font-black text-emerald-300">LOCKED ✓</span>`
                                : `<button type="button" data-delconf="${esc(o.id)}" ${busy ? "disabled" : ""} class="rounded-lg bg-emerald-500 px-3 py-1.5 text-[10px] font-black text-slate-950 disabled:opacity-50">${busy ? "Saving..." : "Confirmed"}</button>`
                            }
                          </td>
                        </tr>`;
                    })
                    .join("")
            }
          </tbody>
        </table>
      </div>

      <p class="text-center text-[10px] text-slate-500">Scroll table left/right to view all 12 columns. Once confirmed or COD, entries are locked permanently.</p>

      ${
        state.deliveryQrModalUri
          ? `<div class="fixed inset-0 z-[9998] flex items-center justify-center bg-slate-950/90 p-5 backdrop-blur-md">
              <div class="w-full max-w-xs rounded-3xl border border-emerald-500/40 bg-slate-900 p-5 text-center space-y-3 shadow-2xl">
                <p class="text-xs font-black text-emerald-300">${esc(state.deliveryQrModalLabel)}</p>
                <div class="mx-auto inline-block rounded-2xl bg-white p-3">
                  <img src="https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(state.deliveryQrModalUri)}" class="h-52 w-52"/>
                </div>
                <a href="${esc(state.deliveryQrModalUri)}" class="block w-full rounded-xl bg-sky-500 py-2.5 text-xs font-black text-slate-950">Open UPI App</a>
                <button id="del-qr-close" type="button" class="w-full rounded-xl border border-slate-700 py-2 text-xs font-bold text-slate-300">Close</button>
              </div>
            </div>`
          : ""
      }
    </div>`;
}

async function uploadMerchantDoc(uid: string, file: File, docKind: "fssai" | "pan" | "aadhaar"): Promise<string> {
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  // Must start with auth.uid() to satisfy storage kyc_docs_insert_own_folder RLS policy
  const path = `${uid}/${docKind}-${Date.now()}.${ext}`;
  const up = await sb.storage.from("kyc-docs").upload(path, file, { upsert: true });
  if (up.error) throw new Error(`${docKind.toUpperCase()} upload failed: ${up.error.message}`);
  return path;
}

function formatGraceDue(dueIso?: string | null): string {
  if (!dueIso) return "12-Month Grace Period";
  const ms = new Date(dueIso).getTime() - Date.now();
  const days = Math.ceil(ms / 86400000);
  const dt = new Date(dueIso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  return days > 0 ? `Due by ${dt} (${days} days left)` : `Overdue since ${dt}`;
}

function renderShopTab(): string {
  const m = state.merchant;
  const fssaiDone = Boolean(m.fssai_doc_path);
  const panDone = Boolean(m.pan_doc_path);
  const aadhaarDone = Boolean(m.aadhaar_doc_path);
  const pendingDocs = [!fssaiDone ? "FSSAI" : "", !panDone ? "PAN" : "", !aadhaarDone ? "Aadhaar" : ""].filter(Boolean);
  return `
    <div class="space-y-4">
      ${
        pendingDocs.length > 0
          ? `<div class="rounded-2xl border border-red-500/40 bg-amber-500/10 p-3.5 text-xs space-y-1">
              <p class="font-black text-red-300">⏳ 12-Month Grace Docs Pending: ${pendingDocs.join(", ")}</p>
              <p class="text-[11px] text-amber-100/80">${esc(formatGraceDue(m.optional_docs_due_at))} — please upload pending documents below and save.</p>
            </div>`
          : `<div class="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs font-bold text-emerald-300">✅ All KYC documents uploaded (FSSAI, PAN, Aadhaar)</div>`
      }
      <form id="shop-form" class="rounded-3xl border border-slate-800 bg-slate-900 p-4 space-y-3 text-xs">
        <p class="text-xs font-black uppercase text-red-300">Kirana Store Profile</p>
        ${m.shop_image_url ? `<img src="${esc(m.shop_image_url)}" class="h-36 w-full rounded-2xl object-cover"/>` : ""}
        <label class="flex cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5">
          <span class="truncate text-slate-300">${state.shopImgFile ? `✓ ${esc(state.shopImgFile.name)}` : "Update Shop Banner Photo"}</span>
          <span class="rounded-lg bg-red-600 px-2.5 py-1 text-[10px] font-black text-white">Upload</span>
          <input id="shop-img" type="file" accept="image/*" class="hidden"/>
        </label>
        <input name="shop_name" value="${esc(m.shop_name || "")}" placeholder="Shop Name" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
        <input name="city_village" value="${esc(m.city_village || "")}" placeholder="City / Area" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
        <input name="phone" value="${esc(m.phone || "")}" placeholder="Phone" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
        <input name="upi_id" value="${esc(m.upi_id || "")}" placeholder="UPI ID" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
        <div class="grid grid-cols-2 gap-2">
          <input name="bank_account_no" value="${esc(m.bank_account_no || "")}" placeholder="Bank A/C (Optional)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
          <input name="bank_ifsc" value="${esc(m.bank_ifsc || "")}" placeholder="IFSC (Optional)" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono uppercase text-white"/>
        </div>
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <label class="text-[10px] font-bold uppercase text-slate-400">GSTIN (Optional)</label>
            <span class="rounded-full px-2 py-0.5 text-[9px] font-black ${m.gstin && String(m.gstin).trim().length >= 5 ? "bg-red-600/25 text-red-300" : "bg-emerald-500/20 text-emerald-300"}">${m.gstin && String(m.gstin).trim().length >= 5 ? "5% GST Active" : "0% GST (Non-GST Shop)"}</span>
          </div>
          <input name="gstin" value="${esc(m.gstin || "")}" placeholder="Leave blank if non-GST shop" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono uppercase text-white"/>
        </div>
        <div class="space-y-2.5 rounded-2xl border border-red-500/30 bg-slate-950 p-3.5">
          <div class="flex items-center justify-between">
            <p class="text-[11px] font-black uppercase text-red-300">Shop Documents (12m Grace)</p>
            <span class="text-[10px] text-slate-400">${esc(formatGraceDue(m.optional_docs_due_at))}</span>
          </div>
          <div class="space-y-1.5 rounded-xl border border-slate-800 bg-slate-900 p-2.5">
            <div class="flex items-center justify-between">
              <span class="text-[10px] font-bold text-slate-300">FSSAI Certificate</span>
              <div class="flex items-center gap-1.5">
                ${fssaiDone ? `<button type="button" data-view-doc="${esc(m.fssai_doc_path)}" class="rounded-md bg-sky-500/20 px-2 py-0.5 text-[9px] font-black text-sky-300">View</button>` : ""}
                <span class="rounded-full px-2 py-0.5 text-[9px] font-black ${fssaiDone ? "bg-emerald-500/20 text-emerald-300" : "bg-red-600/25 text-red-300"}">${fssaiDone ? "✓ Uploaded" : "Pending"}</span>
              </div>
            </div>
            <input name="fssai_fci_cert" value="${esc(m.fssai_fci_cert || "")}" placeholder="FSSAI Certificate No (Optional)" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-white"/>
            <label class="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-[11px]">
              <span class="truncate ${state.fssaiDocFile ? "font-bold text-emerald-300" : "text-slate-400"}">${state.fssaiDocFile ? `✓ ${esc(state.fssaiDocFile.name)}` : fssaiDone ? "Replace FSSAI (Image / PDF)" : "Upload FSSAI (Image / PDF)"}</span>
              <span class="shrink-0 rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-black text-white">Browse</span>
              <input id="shop-fssai-file" type="file" accept="image/*,.pdf" class="hidden"/>
            </label>
          </div>
          <div class="space-y-1.5 rounded-xl border border-slate-800 bg-slate-900 p-2.5">
            <div class="flex items-center justify-between">
              <span class="text-[10px] font-bold text-slate-300">PAN Card</span>
              <div class="flex items-center gap-1.5">
                ${panDone ? `<button type="button" data-view-doc="${esc(m.pan_doc_path)}" class="rounded-md bg-sky-500/20 px-2 py-0.5 text-[9px] font-black text-sky-300">View</button>` : ""}
                <span class="rounded-full px-2 py-0.5 text-[9px] font-black ${panDone ? "bg-emerald-500/20 text-emerald-300" : "bg-red-600/25 text-red-300"}">${panDone ? "✓ Uploaded" : "Pending"}</span>
              </div>
            </div>
            <input name="pan_number" value="${esc(m.pan_number || "")}" placeholder="PAN Card No (Optional)" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono uppercase text-white"/>
            <label class="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-[11px]">
              <span class="truncate ${state.panDocFile ? "font-bold text-emerald-300" : "text-slate-400"}">${state.panDocFile ? `✓ ${esc(state.panDocFile.name)}` : panDone ? "Replace PAN (Image / PDF)" : "Upload PAN (Image / PDF)"}</span>
              <span class="shrink-0 rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-black text-white">Browse</span>
              <input id="shop-pan-file" type="file" accept="image/*,.pdf" class="hidden"/>
            </label>
          </div>
          <div class="space-y-1.5 rounded-xl border border-slate-800 bg-slate-900 p-2.5">
            <div class="flex items-center justify-between">
              <span class="text-[10px] font-bold text-slate-300">Aadhaar Card</span>
              <div class="flex items-center gap-1.5">
                ${aadhaarDone ? `<button type="button" data-view-doc="${esc(m.aadhaar_doc_path)}" class="rounded-md bg-sky-500/20 px-2 py-0.5 text-[9px] font-black text-sky-300">View</button>` : ""}
                <span class="rounded-full px-2 py-0.5 text-[9px] font-black ${aadhaarDone ? "bg-emerald-500/20 text-emerald-300" : "bg-red-600/25 text-red-300"}">${aadhaarDone ? "✓ Uploaded" : "Pending"}</span>
              </div>
            </div>
            <input name="aadhaar_number" value="${esc(m.aadhaar_number || "")}" placeholder="Aadhaar Card No (Optional)" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-white"/>
            <label class="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-[11px]">
              <span class="truncate ${state.aadhaarDocFile ? "font-bold text-emerald-300" : "text-slate-400"}">${state.aadhaarDocFile ? `✓ ${esc(state.aadhaarDocFile.name)}` : aadhaarDone ? "Replace Aadhaar (Image / PDF)" : "Upload Aadhaar (Image / PDF)"}</span>
              <span class="shrink-0 rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-black text-white">Browse</span>
              <input id="shop-aadhaar-file" type="file" accept="image/*,.pdf" class="hidden"/>
            </label>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="mb-1 block text-[10px] font-bold uppercase text-slate-400">Open Time</label>
            <input name="open_time" type="time" value="${esc(m.open_time || "09:00")}" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          </div>
          <div>
            <label class="mb-1 block text-[10px] font-bold uppercase text-slate-400">Close Time</label>
            <input name="close_time" type="time" value="${esc(m.close_time || "22:00")}" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          </div>
        </div>
        <textarea name="area_locality" rows="2" placeholder="Address" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white">${esc(m.area_locality || "")}</textarea>
        <button id="btn-gps-lock" type="button" class="w-full rounded-xl border border-sky-500/40 bg-sky-500/15 py-2.5 font-bold text-sky-300">📍 Update Store GPS ${m.shop_lat ? `(${Number(m.shop_lat).toFixed(3)}, ${Number(m.shop_lng).toFixed(3)})` : ""}</button>
        <button type="submit" ${state.busy ? "disabled" : ""} class="w-full rounded-xl bg-red-600 py-3 font-black text-white disabled:opacity-60">${state.busy ? "Uploading & Saving..." : "Save Kirana Store Details"}</button>
      </form>
      <p class="text-center text-[10px] text-slate-500">CRWO Kirana Partner App v${APP_VERSION}</p>
    </div>`;
}

function render() {
  const app = document.getElementById("app");
  if (!app) return;

  if (!state.authLoaded) {
    app.innerHTML = `<div class="min-h-screen flex flex-col items-center justify-center bg-slate-950 gap-3"><img src="/crwo-kirana-logo.png" class="h-16 w-16 rounded-2xl"/><p class="text-xs font-bold text-red-300">Loading CRWO Kirana...</p></div>`;
    return;
  }

  if (!state.profile) {
    app.innerHTML = renderAuthScreen() + toastHtml();
    bindAuthEvents();
    return;
  }

  if (!state.merchant) {
    app.innerHTML = renderOnboarding() + toastHtml();
    bindOnboardingEvents();
    if (!state.obAutoGpsDone && !state.obLat) {
      state.obAutoGpsDone = true;
      void (async () => {
        state.gpsStatus = "Auto-detecting exact GPS & address...";
        const gps = await lockCurrentGps();
        if (gps?.lat && gps?.lng) {
          state.obLat = gps.lat.toFixed(6);
          state.obLng = gps.lng.toFixed(6);
          await reverseGeocodeToDraft(gps.lat, gps.lng);
          state.gpsStatus = `Auto-locked GPS & address: ${state.obLat}, ${state.obLng} ✓`;
          if (!state.merchant) render();
        }
      })();
    }
    return;
  }

  const m = state.merchant;
  const body =
    state.tab === "orders"
      ? renderOrdersTab()
      : state.tab === "delivery"
      ? renderDeliveryTab()
      : state.tab === "menu"
      ? renderMenuTab()
      : state.tab === "wallet"
      ? renderWalletTab()
      : state.tab === "history"
      ? renderHistoryTab()
      : state.tab === "support" || state.tab === "payments"
      ? renderBillingTabHtml(state.tab, state.profile, state.orders)
      : renderShopTab();

  app.innerHTML = `
    <div class="min-h-screen ${state.theme === "light" ? "bg-slate-50 text-slate-900" : "bg-slate-950 text-slate-100"} pb-24">
      <header class="safe-top sticky top-0 z-30 border-b ${state.theme === "light" ? "border-slate-200 bg-white/95" : "border-slate-800/80 bg-slate-950/95"} px-2.5 py-2 backdrop-blur-md">
        <div class="mx-auto flex max-w-xl items-center justify-between gap-1.5">
          <div class="flex min-w-0 items-center gap-1.5">
            <img src="/crwo-kirana-logo.png" class="h-8 w-8 shrink-0 rounded-xl border border-red-500/40 object-cover"/>
            <div class="min-w-0">
              <p class="truncate text-[11px] font-black ${state.theme === "light" ? "text-slate-900" : "text-white"}">CRWO <span class="text-red-400">Kirana</span></p>
              <p class="truncate text-[9px] font-bold text-emerald-400">${esc(m.shop_name)}</p>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            ${renderCrwoLangSelectHtml("border-red-500/45 text-red-300 !max-w-[66px]")}
            <button id="btn-delivery-hdr" type="button" class="rounded-full px-2 py-1 text-[10px] font-black shadow ${state.tab === "delivery" ? "bg-red-600 text-white" : "border border-red-500/50 bg-red-600/20 text-red-300"}">Delivery</button>
            <button id="btn-online-tog" type="button" class="rounded-full px-2 py-1 text-[10px] font-black shadow ${m.is_online && isWithinShiftHoursIST(m) ? "bg-emerald-500 text-slate-950" : "border border-red-500/60 bg-red-950/60 text-red-300"}">${m.is_online && isWithinShiftHoursIST(m) ? "● ON" : m.is_online ? "CLOSED" : "○ OFF"}</button>
            <button id="btn-theme-tog" type="button" title="Toggle Theme" class="rounded-xl border ${state.theme === "light" ? "border-slate-300 bg-slate-100 text-slate-800" : "border-slate-700 bg-slate-900 text-red-300"} px-1.5 py-1.5 text-[11px]">${state.theme === "light" ? "🌙" : "☀️"}</button>
            <button id="btn-logout" type="button" title="Logout" class="rounded-xl border ${state.theme === "light" ? "border-slate-300 bg-slate-100 text-slate-700" : "border-slate-700 bg-slate-900 text-slate-300"} px-1.5 py-1.5 text-[11px] font-bold">↪</button>
          </div>
        </div>
      </header>
      <main class="mx-auto max-w-xl px-3 py-4">${body}</main>
      <nav class="safe-bottom fixed bottom-0 inset-x-0 z-30 border-t ${state.theme === "light" ? "border-slate-200 bg-white/95" : "border-slate-800 bg-slate-950/95"} backdrop-blur-md">
        <div class="mx-auto grid max-w-xl grid-cols-7 text-[9px] font-bold">
          ${(
            [
              ["orders", "🔔", "Orders"],
              ["menu", "🛒", "Products"],
              ["wallet", "💰", "Wallet"],
              ["history", "🕒", "History"],
              ["shop", "🏪", "Shop"],
              ["support", "🛡️", "Support"],
              ["payments", "💳", "Payments"],
            ] as const
          )
            .map(
              ([id, icon, lbl]) =>
                `<button type="button" data-tab="${id}" class="flex flex-col items-center justify-center gap-0.5 py-2 ${state.tab === id ? "text-red-400" : "text-slate-400"}"><span class="text-sm">${icon}</span><span class="truncate">${lbl}</span></button>`
            )
            .join("")}
        </div>
      </nav>
    </div>
    ${renderSirenOverlay()}
    ${(() => {
      if (!state.detailOrderId) return "";
      const o = state.orders.find((x) => x.id === state.detailOrderId);
      if (!o) return "";
      const cust = o.customer_id ? state.partyMap[o.customer_id] : null;
      const rdr = o.rider_id ? state.partyMap[o.rider_id] : null;
      const oCode = foodOrderCode(o);
      const steps = ["received", "preparing", "ready", "assigned", "picked_up", "reached_drop", "delivered"];
      const normSt = o.status === "rider_assigned" ? "assigned" : o.status === "out_for_delivery" ? "picked_up" : o.status === "completed" ? "delivered" : o.status;
      const sIdx = Math.max(0, steps.indexOf(normSt));
      return `
        <div class="fixed inset-0 z-[9995] overflow-y-auto bg-slate-950/98 p-4 pb-10 safe-top backdrop-blur-md">
          <div class="mx-auto max-w-md space-y-3">
            <div class="flex items-center justify-between rounded-3xl border border-red-500/40 bg-slate-900 p-4">
              <div>
                <p class="font-mono text-sm font-black text-red-300">${esc(oCode)}</p>
                <p class="text-xs font-bold text-white">${esc(o.status.replace(/_/g, " ").toUpperCase())}</p>
              </div>
              <button id="btn-odetail-x" type="button" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-black text-white">Close ✕</button>
            </div>
            <div class="grid grid-cols-3 gap-1.5 text-center">
              <div class="rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-2 py-2">
                <p class="text-[8px] font-bold uppercase text-emerald-300">Pickup OTP</p>
                <p class="font-mono text-sm font-black tracking-[0.12em] text-white">${esc(o.pickup_otp || "----")}</p>
              </div>
              <div class="rounded-xl border border-sky-500/40 bg-sky-950/30 px-2 py-2">
                <p class="text-[8px] font-bold uppercase text-sky-300">Drop OTP</p>
                <p class="font-mono text-sm font-black tracking-[0.12em] text-white">${esc(o.drop_otp || "----")}</p>
              </div>
              <div class="rounded-xl border border-red-500/50 bg-red-950/35 px-2 py-2">
                <p class="text-[8px] font-bold uppercase text-red-300">Return OTP</p>
                <p class="font-mono text-sm font-black tracking-[0.12em] text-red-200">${esc(o.return_otp || "----")}</p>
              </div>
            </div>
            <div class="rounded-3xl border border-slate-800 bg-slate-900 p-4 space-y-2 text-xs">
              <p class="font-black uppercase text-red-300 text-[10px]">Deep Status Timeline</p>
              <div class="grid grid-cols-7 gap-1 text-center text-[8px] font-black">
                ${["New", "Prep", "Ready", "Rider", "Pick", "Drop", "Done"]
                  .map((lbl, i) => `<div class="rounded-lg py-1.5 ${i <= sIdx ? "bg-emerald-500 text-slate-950" : "bg-slate-800 text-slate-400"}">${lbl}</div>`)
                  .join("")}
              </div>
            </div>
            <div class="rounded-3xl border border-slate-800 bg-slate-900 p-4 space-y-2 text-xs">
              <p class="font-black uppercase text-emerald-300 text-[10px]">Billing Details</p>
              <p class="font-bold text-white">${(o.items_json || []).map((i: any) => `${esc(i.name)} × ${esc(i.qty)}`).join(" • ")}</p>
              <div class="flex justify-between text-slate-300"><span>Items Bill</span><span>₹${esc(o.items_total || 0)}</span></div>
              <div class="flex justify-between text-slate-300"><span>GST ${Number(o.gst_amount ?? 0) > 0 ? "(5%)" : "(0%)"}</span><span>₹${esc(o.gst_amount ?? 0)}</span></div>
              <div class="flex justify-between text-base font-black text-emerald-400 border-t border-slate-800 pt-2"><span>Customer Total (${o.payment_mode === "online_paid" ? "PAID" : "COD"})</span><span>₹${esc(o.total_amount)}</span></div>
            </div>
            ${
              o.payment_mode === "online_paid" || o.doorstep_utr || o.doorstep_proof_path
                ? (() => {
                    const isOnline = o.payment_mode === "online_paid";
                    const utrVal = isOnline ? String(o.payment_utr || "") : String(o.doorstep_utr || "");
                    const proofUrl = resolveProofUrl(isOnline ? o.payment_proof_path : o.doorstep_proof_path);
                    const verified = Boolean(o.payment_verified_by_merchant);
                    return `
                      <div class="rounded-3xl border-2 ${verified ? "border-emerald-500/50" : "border-red-500/60"} bg-slate-900 p-4 space-y-3 text-xs shadow-xl">
                        <div class="flex items-center justify-between gap-2">
                          <p class="font-black uppercase text-[10px] ${verified ? "text-emerald-300" : "text-red-300"}">${isOnline ? "Mandatory Online Payment Proof" : "Doorstep QR Payment Proof"}</p>
                          <span class="rounded-full px-2.5 py-0.5 text-[9px] font-black ${verified ? "bg-emerald-500 text-slate-950" : "bg-red-600 text-white"}">${verified ? "VERIFIED ✓" : "ACTION REQUIRED"}</span>
                        </div>
                        <div class="flex items-center justify-between gap-2 rounded-2xl bg-slate-950 px-3 py-2.5">
                          <div class="min-w-0">
                            <p class="text-[9px] font-bold uppercase text-slate-400">UTR / Reference Number</p>
                            <p class="truncate font-mono text-sm font-black text-white">${esc(utrVal || "Missing")}</p>
                          </div>
                          ${utrVal ? `<button type="button" data-copyutr="${esc(utrVal)}" class="shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[10px] font-bold text-red-300">Copy</button>` : ""}
                        </div>
                        ${
                          proofUrl
                            ? `<div class="space-y-2">
                                <button type="button" data-zoomproof="${esc(proofUrl)}" data-zoomtitle="${esc(oCode + " • ₹" + o.total_amount)}" data-zoomutr="${esc(utrVal)}" class="block w-full overflow-hidden rounded-2xl border border-sky-400/40 bg-slate-950">
                                  <img src="${esc(proofUrl)}" alt="Customer Payment Screenshot" class="max-h-64 w-full object-contain bg-slate-950"/>
                                  <span class="block bg-sky-500/20 py-2 text-center text-[11px] font-black text-sky-300">🔍 Tap to Zoom Full Screenshot</span>
                                </button>
                              </div>`
                            : `<p class="rounded-2xl bg-red-950/40 py-3 text-center text-[11px] font-bold text-red-300">No payment screenshot attached.</p>`
                        }
                        ${
                          isOnline
                            ? verified
                              ? `<p class="rounded-xl bg-emerald-500/15 py-2 text-center text-[11px] font-black text-emerald-300">✓ Payment verified by store${o.payment_verified_at ? ` • ${esc(formatDateTime(o.payment_verified_at))}` : ""}</p>`
                              : `<button type="button" data-verifycook="${esc(o.id)}" ${state.verifyBusyId === o.id ? "disabled" : ""} class="w-full rounded-2xl bg-gradient-to-r from-emerald-400 to-rose-500 py-3 text-xs font-black text-slate-950 shadow-lg disabled:opacity-50">${state.verifyBusyId === o.id ? "Verifying..." : o.status === "received" ? "✓ Confirm Payment & Accept" : "✓ Mark Payment Verified"}</button>`
                            : ""
                        }
                      </div>`;
                  })()
                : ""
            }
            ${
              o.rider_id
                ? (() => {
                    const rFee = Number(o.delivery_fee || 0) + Number(o.pickup_fee || 0);
                    const isPaid = o.payment_mode === "cod" || o.rider_pay_status === "paid";
                    return `
                      <div class="rounded-3xl border ${isPaid ? "border-emerald-500/40" : "border-red-500/40"} bg-slate-900 p-4 space-y-2.5 text-xs">
                        <div class="flex items-center justify-between">
                          <p class="font-black uppercase text-red-300 text-[10px]">🛵 Rider Delivery Fee Payout</p>
                          <span class="rounded-full px-2 py-0.5 text-[9px] font-black ${isPaid ? "bg-emerald-500/20 text-emerald-300" : "bg-red-600/25 text-red-300"}">${isPaid ? "PAID BY STORE" : "PENDING BY STOREAURANT"}</span>
                        </div>
                        <div class="flex justify-between text-slate-300"><span>Total Distance</span><span class="font-bold text-white">${Number(o.distance_km || 0) + Number(o.pickup_distance_km || 0)} km</span></div>
                        <div class="flex justify-between font-black text-sm text-emerald-400"><span>Delivery Fee to Rider</span><span>₹${rFee}</span></div>
                        ${
                          isPaid
                            ? `<p class="text-[11px] text-emerald-300">UTR: <b>${esc(o.rider_pay_utr || "-")}</b> ${o.rider_pay_confirmed ? "• Rider Confirmed ✓" : "• Waiting Rider Confirm"}</p>
                               ${o.rider_pay_proof_url ? `<a href="${esc(o.rider_pay_proof_url)}" target="_blank" class="block text-center rounded-xl border border-emerald-500/40 py-2 font-bold text-emerald-300">View Payment Screenshot</a>` : ""}`
                            : `<div class="space-y-2 pt-1">
                                <input id="inp-rpay-utr" placeholder="Enter UPI UTR Number *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                                <label class="flex cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-[11px]">
                                  <span id="rpay-file-lbl" class="truncate text-slate-300">${state.riderPayProofFile ? `✓ ${esc(state.riderPayProofFile.name)}` : "Upload UPI Payment Screenshot"}</span>
                                  <span class="rounded-lg bg-red-600 px-2 py-0.5 text-[10px] font-black text-white">Browse</span>
                                  <input id="inp-rpay-proof" type="file" accept="image/*" class="hidden"/>
                                </label>
                                <button id="btn-rpay-mark" data-oid="${esc(o.id)}" type="button" class="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950">Mark Rider Fee Paid (₹${rFee})</button>
                              </div>`
                        }
                      </div>`;
                  })()
                : ""
            }
            <div class="rounded-3xl border border-slate-800 bg-slate-900 p-4 flex items-center justify-between gap-2 text-xs">
              <div class="min-w-0">
                <p class="text-[10px] font-bold uppercase text-sky-300">Customer</p>
                <p class="font-black text-white">${esc(cust?.full_name || "Customer")}</p>
                <p class="text-slate-400">${esc(o.drop_address || "")}</p>
              </div>
              ${cust?.phone ? `<a href="tel:${esc(cust.phone)}" class="shrink-0 rounded-xl bg-sky-500 px-3 py-2 font-black text-slate-950">📞 Call</a>` : ""}
            </div>
            ${
              rdr
                ? `<div class="rounded-3xl border border-emerald-500/40 bg-slate-900 p-4 flex items-center justify-between gap-2 text-xs">
                    <div class="min-w-0">
                      <p class="text-[10px] font-bold uppercase text-emerald-300">Delivery Rider</p>
                      <p class="font-black text-white">${esc(rdr.full_name || "Rider")}</p>
                    </div>
                    ${rdr.phone ? `<a href="tel:${esc(rdr.phone)}" class="shrink-0 rounded-xl bg-emerald-500 px-3 py-2 font-black text-slate-950">📞 Call</a>` : ""}
                  </div>`
                : ""
            }
          </div>
        </div>`;
    })()}
    ${(() => {
      if (!state.rejectOrderId) return "";
      const presets = ["Item out of stock", "Store too busy", "Closing soon", "Unable to serve area"];
      return `<div class="fixed inset-0 z-[10002] flex items-center justify-center bg-slate-950/90 p-5 backdrop-blur-sm">
        <div class="w-full max-w-xs rounded-3xl border border-red-500/45 bg-slate-900 p-5 space-y-3 shadow-2xl">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-black text-white">Reject Order Reason</h3>
            <button id="rej-x" type="button" class="text-xs font-bold text-slate-400">Close</button>
          </div>
          <div class="space-y-1.5">
            ${presets.map((r, i) => `<label class="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200"><input type="radio" name="crwo_food_rej" value="${esc(r)}" ${i === 0 ? "checked" : ""} class="accent-red-500"/><span>${esc(r)}</span></label>`).join("")}
          </div>
          <input id="rej-custom" value="${esc(state.rejectReasonCustom)}" placeholder="Other reason (optional)..." class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"/>
          <div class="flex gap-2">
            <button id="rej-back" type="button" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-300">Keep</button>
            <button id="rej-ok" type="button" class="flex-1 rounded-xl bg-red-500 py-2.5 text-xs font-black text-white">Reject Order</button>
          </div>
        </div>
      </div>`;
    })()}
    ${(() => {
      if (!state.deleteDishId) return "";
      const dish = state.menu.find((x) => x.id === state.deleteDishId);
      return `<div class="fixed inset-0 z-[10002] flex items-center justify-center bg-slate-950/90 p-5 backdrop-blur-sm">
        <div class="w-full max-w-xs rounded-3xl border border-red-500/45 bg-slate-900 p-5 text-center space-y-3 shadow-2xl">
          <p class="text-sm font-black text-white">Delete Product?</p>
          <p class="text-xs text-slate-300">Remove <b>${esc(dish?.name || "this product")}</b> from your catalog?</p>
          <div class="flex gap-2">
            <button id="ddel-no" type="button" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-300">Cancel</button>
            <button id="ddel-yes" type="button" class="flex-1 rounded-xl bg-red-500 py-2.5 text-xs font-black text-white">Delete</button>
          </div>
        </div>
      </div>`;
    })()}
    ${(() => {
      if (!state.editDishId) return "";
      const it = state.menu.find((x) => x.id === state.editDishId);
      if (!it) return "";
      return `<div class="fixed inset-0 z-[10002] flex items-center justify-center bg-slate-950/90 p-5 backdrop-blur-sm">
        <form id="edit-dish-form" class="w-full max-w-sm rounded-3xl border border-sky-500/45 bg-slate-900 p-5 space-y-2.5 text-xs shadow-2xl">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-black text-white">Edit Product</h3>
            <button id="edit-dish-x" type="button" class="text-xs font-bold text-slate-400">Close</button>
          </div>
          <input name="name" required value="${esc(it.name || "")}" placeholder="Product Name" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          <div class="grid grid-cols-2 gap-2">
            <input name="price" type="number" required min="1" value="${esc(it.price || 0)}" placeholder="₹" class="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-white"/>
            <select name="is_veg" class="rounded-xl border border-slate-700 bg-slate-950 px-1.5 py-2 text-white">
              <option value="true"${it.is_veg ? " selected" : ""}>Veg / General</option>
              <option value="false"${!it.is_veg ? " selected" : ""}>Non-Veg</option>
            </select>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <select name="category" class="rounded-xl border border-slate-700 bg-slate-950 px-2 py-2 text-white">
              ${(() => {
                const cur = String(it.category || "Grocery");
                const opts = KIRANA_CATEGORIES.includes(cur) ? KIRANA_CATEGORIES : [cur, ...KIRANA_CATEGORIES];
                return opts.map((c) => `<option value="${esc(c)}"${cur === c ? " selected" : ""}>${esc(c)}</option>`).join("");
              })()}
            </select>
            <input name="unit" list="kirana-unit-list" value="${esc(it.unit || "1 pack")}" placeholder="Unit" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          </div>
          <input name="description" value="${esc(it.description || "")}" placeholder="Short description" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          <button type="submit" class="w-full rounded-xl bg-sky-400 py-2.5 font-black text-slate-950">Save Changes</button>
        </form>
      </div>`;
    })()}
    ${(() => {
      if (!state.kotOrderId) return "";
      const o = state.orders.find((x) => x.id === state.kotOrderId);
      if (!o) return "";
      const cust = o.customer_id ? state.partyMap[o.customer_id] : null;
      const oCode = foodOrderCode(o);
      return `<div class="fixed inset-0 z-[10002] flex items-center justify-center bg-slate-950/90 p-5 backdrop-blur-sm">
        <div class="w-full max-w-xs rounded-2xl bg-white p-5 text-slate-900 shadow-2xl space-y-2.5 font-mono text-[11px]">
          <div class="rounded-xl bg-slate-950 px-3 py-2 text-center text-white font-sans">
            <p class="text-xs font-black tracking-widest">⚡ CRWO <span class="text-red-400">KIRANA</span></p>
            <p class="text-[9px] font-bold tracking-wider text-emerald-400">0% COMMISSION DELIVERY</p>
          </div>
          <div class="text-center border-b border-dashed border-slate-400 pb-2">
            <p class="text-sm font-black uppercase">${esc(state.merchant?.shop_name || "CRWO KIRANA")}</p>
            ${state.merchant?.gstin ? `<p class="text-[9px] font-bold text-slate-600">GSTIN: ${esc(state.merchant.gstin)}</p>` : ""}
            <p class="text-[10px] text-slate-600">KOT / TAX BILL • ${esc(oCode)}</p>
            <p class="text-[10px] text-slate-600">${esc(formatDateTime(o.created_at))}</p>
          </div>
          <div class="space-y-1 border-b border-dashed border-slate-400 pb-2">
            ${(o.items_json || []).map((i: any) => `<div class="flex justify-between"><span>${esc(i.qty)}x ${esc(i.name)}</span><span>₹${Number(i.price || 0) * Number(i.qty || 1)}</span></div>`).join("")}
          </div>
          <div class="space-y-0.5 border-b border-dashed border-slate-400 pb-2">
            <div class="flex justify-between"><span>Subtotal</span><span>₹${esc(o.items_total || 0)}</span></div>
            <div class="flex justify-between"><span>GST ${Number(o.gst_amount ?? 0) > 0 ? "(5%)" : "(0%)"}</span><span>₹${esc(o.gst_amount ?? 0)}</span></div>
            <div class="flex justify-between text-emerald-700 font-bold"><span>Delivery</span><span>FREE</span></div>
            <div class="flex justify-between text-sm font-black pt-1"><span>TOTAL (${o.payment_mode === "online_paid" ? "PAID" : "COD"})</span><span>₹${esc(o.total_amount)}</span></div>
          </div>
          ${o.cooking_note ? `<p class="rounded bg-amber-100 px-2 py-1 text-[10px] font-bold">NOTE: ${esc(o.cooking_note)}</p>` : ""}
          <p class="text-[10px] text-slate-700">Customer: ${esc(cust?.full_name || "Guest")} ${cust?.phone ? "• " + esc(cust.phone) : ""}</p>
          <p class="text-[10px] text-slate-700">Pickup OTP: <b>${esc(o.pickup_otp || "-")}</b></p>
          <p class="text-center text-[9px] font-sans text-slate-500 border-t border-dashed border-slate-300 pt-1.5">Powered by <b>CRWO</b> • ride.crwo.in</p>
          <div class="flex flex-col gap-2 pt-1 font-sans">
            <button id="kot-print" type="button" class="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-black text-white">🖨️ Print Bill (Printer / Save PDF)</button>
            <button id="kot-x" type="button" class="w-full rounded-xl border border-slate-300 py-2 text-xs font-bold text-slate-700">Close</button>
          </div>
        </div>
      </div>`;
    })()}
    ${
      state.pendingCodConfirmId
        ? `<div class="fixed inset-0 z-[10002] flex items-center justify-center bg-slate-950/90 p-5 backdrop-blur-sm">
            <div class="w-full max-w-xs rounded-3xl border border-emerald-500/45 bg-slate-900 p-5 text-center space-y-3 shadow-2xl">
              <p class="text-sm font-black text-white">Confirm COD Collected?</p>
              <p class="text-xs text-slate-300">Mark this order PAID (${esc(settledByLabel(state.codCollectedByDraft[state.pendingCodConfirmId]))}) and clear rider floating cash?</p>
              <div class="flex gap-2">
                <button id="codc-no" type="button" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-300">Cancel</button>
                <button id="codc-yes" type="button" class="flex-1 rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950">Confirm PAID</button>
              </div>
            </div>
          </div>`
        : ""
    }
    ${
      state.proofZoomUrl
        ? `<div class="fixed inset-0 z-[10001] flex items-center justify-center bg-slate-950/95 p-4 backdrop-blur-md">
            <div class="w-full max-w-md rounded-3xl border border-sky-400/50 bg-slate-900 p-4 space-y-3 shadow-2xl">
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="truncate text-xs font-black text-red-300">${esc(state.proofZoomTitle || "Payment Proof")}</p>
                  ${state.proofZoomUtr ? `<p class="font-mono text-sm font-black text-emerald-400">UTR: ${esc(state.proofZoomUtr)}</p>` : ""}
                </div>
                <button id="btn-zoomproof-x" type="button" class="shrink-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-black text-white">Close ✕</button>
              </div>
              <div class="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950">
                <img src="${esc(state.proofZoomUrl)}" alt="Payment Proof Full" class="max-h-[65vh] w-full object-contain"/>
              </div>
              <div class="grid grid-cols-2 gap-2">
                ${state.proofZoomUtr ? `<button type="button" data-copyutr="${esc(state.proofZoomUtr)}" class="rounded-xl bg-amber-400 py-2.5 text-xs font-black text-slate-950">Copy UTR</button>` : `<div></div>`}
                <a href="${esc(state.proofZoomUrl)}" target="_blank" class="rounded-xl bg-sky-500 py-2.5 text-center text-xs font-black text-slate-950">Open Full ↗</a>
              </div>
            </div>
          </div>`
        : ""
    }
    ${toastHtml()}`;

  bindMainEvents();
}

function toastHtml(): string {
  return `<div id="food-toast" class="fixed bottom-20 left-1/2 z-[10000] -translate-x-1/2 rounded-full border border-red-500/50 bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-xl transition-opacity ${state.toastMsg ? "" : "opacity-0 pointer-events-none"}">${esc(state.toastMsg)}</div>`;
}

function bindAuthEvents() {
  document.querySelectorAll<HTMLElement>("[data-amode]").forEach((b) => {
    b.onclick = () => {
      state.authMode = (b.dataset.amode as "signin" | "signup") || "signin";
      render();
    };
  });
  document.getElementById("auth-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    unlockSirenAudio();
    const fd = new FormData(e.target as HTMLFormElement);
    const email = String(fd.get("email") || "").trim();
    const password = String(fd.get("password") || "");
    state.authBusy = true;
    render();
    try {
      if (state.authMode === "signin") {
        const res = await sb.auth.signInWithPassword({ email, password });
        if (res.error) throw res.error;
        const pr = await sb.from("profiles").select("*").eq("id", res.data.user.id).maybeSingle();
        state.profile = pr.data || { id: res.data.user.id, email };
      } else {
        const full_name = String(fd.get("full_name") || "").trim();
        const phone = String(fd.get("phone") || "").trim();
        const res = await sb.auth.signUp({ email, password, options: { data: { full_name, phone } } });
        if (res.error) throw res.error;
        if (res.data.user) {
          await sb.from("profiles").upsert({ id: res.data.user.id, full_name, phone, email, role: "customer" });
          state.profile = { id: res.data.user.id, full_name, phone, email, role: "customer" };
        }
      }
      await loadAllData(false);
      subscribeMerchantOrders();
    } catch (err: any) {
      toast(err?.message || "Authentication failed.");
    } finally {
      state.authBusy = false;
      render();
    }
  });
}

function bindOnboardingEvents() {
  document.getElementById("btn-logout")?.addEventListener("click", async () => {
    stopOrderSiren();
    await sb.auth.signOut();
    state.profile = null;
    state.merchant = null;
    render();
  });
  const syncObDraft = () => {
    const f = document.getElementById("onboard-form") as HTMLFormElement | null;
    if (!f) return;
    const fd = new FormData(f);
    (["owner_name","phone","shop_name","state","district","city_village","area_locality","pin_code","upi_id","fssai_fci_cert","pan_number","aadhaar_number","gstin"] as const).forEach((k) => {
      state.obDraft[k] = String(fd.get(k) ?? "");
    });
    state.obLat = String(fd.get("shop_lat") ?? state.obLat);
    state.obLng = String(fd.get("shop_lng") ?? state.obLng);
  };
  document.getElementById("onboard-form")?.addEventListener("input", syncObDraft);
  document.getElementById("ob-shop-file")?.addEventListener("change", (e) => {
    syncObDraft();
    const f = (e.target as HTMLInputElement).files?.[0] || null;
    state.obShopFile = f;
    state.obShopPreview = f ? URL.createObjectURL(f) : "";
    render();
  });
  document.getElementById("ob-btn-gps")?.addEventListener("click", async () => {
    syncObDraft();
    state.gpsStatus = "Locking exact GPS coordinates...";
    render();
    const gps = await lockCurrentGps();
    if (gps?.lat && gps?.lng) {
      state.obLat = gps.lat.toFixed(6);
      state.obLng = gps.lng.toFixed(6);
      state.gpsStatus = "GPS locked! Fetching address details...";
      render();
      await reverseGeocodeToDraft(gps.lat, gps.lng);
      state.gpsStatus = `Exact GPS & address locked: ${state.obLat}, ${state.obLng} ✓`;
    } else {
      state.gpsStatus = "Could not detect GPS — enable location permission or type Lat/Lng.";
    }
    render();
  });
  document.getElementById("ob-fssai-file")?.addEventListener("change", (e) => {
    syncObDraft();
    state.fssaiDocFile = (e.target as HTMLInputElement).files?.[0] || null;
    render();
  });
  document.getElementById("ob-pan-file")?.addEventListener("change", (e) => {
    syncObDraft();
    state.panDocFile = (e.target as HTMLInputElement).files?.[0] || null;
    render();
  });
  document.getElementById("ob-aadhaar-file")?.addEventListener("change", (e) => {
    syncObDraft();
    state.aadhaarDocFile = (e.target as HTMLInputElement).files?.[0] || null;
    render();
  });
  document.getElementById("onboard-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    syncObDraft();
    const fd = new FormData(e.target as HTMLFormElement);
    state.busy = true;
    render();
    try {
      let lat = Number(fd.get("shop_lat") || state.obLat);
      let lng = Number(fd.get("shop_lng") || state.obLng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
        const gps = await lockCurrentGps();
        lat = gps?.lat || 0;
        lng = gps?.lng || 0;
      }
      const uid = state.profile.id;
      let shop_image_url: string | null = null;
      if (state.obShopFile) {
        const sp = `shops/${uid}-kirana-${Date.now()}.jpg`;
        const up = await sb.storage.from("food-images").upload(sp, state.obShopFile, { upsert: true });
        if (!up.error) shop_image_url = sb.storage.from("food-images").getPublicUrl(sp).data.publicUrl;
      }
      const [fssai_doc_path, pan_doc_path, aadhaar_doc_path] = await Promise.all([
        state.fssaiDocFile ? uploadMerchantDoc(uid, state.fssaiDocFile, "fssai") : Promise.resolve(null),
        state.panDocFile ? uploadMerchantDoc(uid, state.panDocFile, "pan") : Promise.resolve(null),
        state.aadhaarDocFile ? uploadMerchantDoc(uid, state.aadhaarDocFile, "aadhaar") : Promise.resolve(null),
      ]);
      const payload: Record<string, unknown> = {
        id: uid,
        service_type: "grocery",
        owner_name: String(fd.get("owner_name") || "").trim(),
        phone: String(fd.get("phone") || "").trim(),
        email: state.profile?.email || null,
        shop_name: String(fd.get("shop_name") || "").trim(),
        state: String(fd.get("state") || "").trim(),
        district: String(fd.get("district") || "").trim(),
        city_village: String(fd.get("city_village") || "").trim(),
        area_locality: String(fd.get("area_locality") || "").trim(),
        pin_code: String(fd.get("pin_code") || "").trim(),
        upi_id: String(fd.get("upi_id") || "").trim(),
        gstin: String(fd.get("gstin") || "").trim().toUpperCase() || null,
        fssai_fci_cert: String(fd.get("fssai_fci_cert") || "").trim() || null,
        fssai_doc_path,
        pan_number: String(fd.get("pan_number") || "").trim().toUpperCase() || null,
        pan_doc_path,
        aadhaar_number: String(fd.get("aadhaar_number") || "").trim() || null,
        aadhaar_doc_path,
        optional_docs_due_at: new Date(Date.now() + 365 * 86400000).toISOString(),
        shop_lat: lat || null,
        shop_lng: lng || null,
        is_online: false,
        is_approved: false,
      };
      if (shop_image_url) payload.shop_image_url = shop_image_url;
      const ins = await sb.from("merchants").upsert(payload).select("*").single();
      if (ins.error) throw ins.error;
      state.obShopFile = null;
      state.obShopPreview = "";
      state.fssaiDocFile = null;
      state.panDocFile = null;
      state.aadhaarDocFile = null;
      state.merchant = ins.data;
      subscribeMerchantOrders();
      toast("Kirana store profile submitted! Pending Admin approval.");
    } catch (err: any) {
      toast(err?.message || "Failed to save profile.");
    } finally {
      state.busy = false;
      render();
    }
  });
}

function bindMainEvents() {
  document.querySelectorAll<HTMLElement>("[data-htab]").forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.htab;
      state.historyTab = k === "cancelled" ? "cancelled" : k === "delivered" ? "delivered" : "all";
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-hrange]").forEach((b) => {
    b.onclick = () => {
      const r = b.dataset.hrange;
      state.historyRange = r === "day" || r === "week" || r === "month" || r === "year" ? r : "all";
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => {
    b.onclick = () => {
      unlockSirenAudio();
      state.tab = (b.dataset.tab as TabId) || "orders";
      if ((state.tab === "support" || state.tab === "payments") && state.profile?.id) {
        void loadCaptainPaymentHistory(sb, state.profile.id).then(render);
      }
      render();
    };
  });
  document.getElementById("sel-lang")?.addEventListener("change", (e) => {
    setCrwoLanguage((e.target as HTMLSelectElement).value);
    render();
  });
  document.getElementById("btn-delivery-hdr")?.addEventListener("click", () => {
    unlockSirenAudio();
    state.tab = state.tab === "delivery" ? "orders" : "delivery";
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-delfilt]").forEach((b) => {
    b.onclick = () => {
      state.deliveryFilter = (b.dataset.delfilt as "all" | "paid" | "pending") || "all";
      render();
    };
  });
  document.getElementById("del-search")?.addEventListener("input", (e) => {
    const inp = e.target as HTMLInputElement;
    state.deliverySearch = inp.value;
    const pos = inp.selectionStart ?? inp.value.length;
    render();
    const ns = document.getElementById("del-search") as HTMLInputElement | null;
    if (ns) {
      ns.focus();
      try { ns.setSelectionRange(pos, pos); } catch {}
    }
  });
  document.getElementById("del-search-clr")?.addEventListener("click", () => {
    state.deliverySearch = "";
    render();
  });
  document.querySelectorAll<HTMLInputElement>("[data-delutr]").forEach((inp) => {
    inp.oninput = () => {
      const oid = inp.dataset.delutr || "";
      if (oid) state.deliveryUtrMap[oid] = inp.value;
    };
  });
  document.querySelectorAll<HTMLInputElement>("[data-delfile]").forEach((inp) => {
    inp.onchange = async () => {
      const oid = inp.dataset.delfile || "";
      const file = inp.files?.[0] || null;
      if (!oid || !file) return;
      state.deliveryFileMap[oid] = file;
      try {
        if (state.deliveryPreviewMap[oid]) URL.revokeObjectURL(state.deliveryPreviewMap[oid]);
        state.deliveryPreviewMap[oid] = URL.createObjectURL(file);
      } catch {}
      render();
      toast("Scanning screenshot for 12-digit UTR...");
      const utr = await autoDetectUtr12(file);
      if (utr) {
        state.deliveryUtrMap[oid] = utr;
        toast(`UTR auto-detected: ${utr} ✓`);
      } else {
        toast("Could not detect UTR automatically — enter manually.");
      }
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-delqr]").forEach((b) => {
    b.onclick = () => {
      state.deliveryQrModalUri = b.dataset.delqr || "";
      state.deliveryQrModalLabel = b.dataset.delqrlbl || "";
      render();
    };
  });
  document.getElementById("del-qr-close")?.addEventListener("click", () => {
    state.deliveryQrModalUri = "";
    state.deliveryQrModalLabel = "";
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-delconf]").forEach((b) => {
    b.onclick = async () => {
      const oid = b.dataset.delconf || "";
      if (!oid || state.deliveryBusyId) return;
      const o = state.orders.find((x) => x.id === oid);
      if (!o || o.payment_mode === "cod" || o.rider_pay_status === "paid") {
        toast("Already paid & locked.");
        return;
      }
      const utr = (state.deliveryUtrMap[oid] || "").trim();
      if (!utr) {
        toast("Upload payment screenshot or enter 12-digit UTR first.");
        return;
      }
      state.deliveryBusyId = oid;
      render();
      try {
        let proofUrl: string | null = null;
        const file = state.deliveryFileMap[oid];
        if (file) {
          proofUrl = await uploadFoodImage(file, "rider-payouts");
          if (!proofUrl) throw new Error("Screenshot upload failed. Please retry.");
        }
        const up = await sb
          .from("commerce_orders")
          .update({
            rider_pay_status: "paid",
            rider_pay_utr: utr,
            rider_pay_proof_url: proofUrl,
            rider_paid_at: new Date().toISOString(),
            delivery_fee_paid: true,
          })
          .eq("id", oid)
          .or("rider_pay_status.is.null,rider_pay_status.eq.pending")
          .select("id")
          .maybeSingle();
        if (up.error) throw up.error;
        if (!up.data) {
          toast("This delivery payout was already locked.");
        } else {
          delete state.deliveryFileMap[oid];
          delete state.deliveryUtrMap[oid];
          if (state.deliveryPreviewMap[oid]) {
            try { URL.revokeObjectURL(state.deliveryPreviewMap[oid]); } catch {}
            delete state.deliveryPreviewMap[oid];
          }
          toast("Confirmed! Moved to Paid Delivery & sent to Rider.");
        }
        await loadAllData(false);
      } catch (err: any) {
        toast(err?.message || "Failed to confirm payment.");
      } finally {
        state.deliveryBusyId = "";
        render();
      }
    };
  });
  document.getElementById("btn-theme-tog")?.addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    applyTheme();
    render();
  });
  if ((state.tab === "support" || state.tab === "payments") && state.profile) {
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
  document.getElementById("btn-logout")?.addEventListener("click", async () => {
    stopOrderSiren();
    await sb.auth.signOut();
    state.profile = null;
    state.merchant = null;
    render();
  });
  document.getElementById("btn-online-tog")?.addEventListener("click", async () => {
    unlockSirenAudio();
    const next = !state.merchant.is_online;
    if (next && !isWithinShiftHoursIST(state.merchant)) {
      toast(`Shift hours are ${state.merchant.open_time}–${state.merchant.close_time} IST. Update shop timings to go ONLINE now.`);
      return;
    }
    state.merchant.is_online = next;
    render();
    const up = await sb.from("merchants").update({ is_online: next }).eq("id", state.merchant.id);
    if (up.error) {
      state.merchant.is_online = !next;
      toast("Status update failed.");
    } else {
      toast(next ? "Kirana Store is now ONLINE!" : "Kirana Store is now OFFLINE.");
    }
    render();
  });

  // Inline mute siren button (multiple orders sit cleanly below radar counters)
  const muteFn = () => {
    stopOrderSiren();
    state.sirenOrder = null;
    toast("Alarm muted.");
    render();
  };
  document.getElementById("btn-mute-siren")?.addEventListener("click", muteFn);
  document.getElementById("btn-mute-siren-ov")?.addEventListener("click", muteFn);

  // Order action buttons
  document.querySelectorAll<HTMLElement>("[data-odetail]").forEach((b) => {
    b.onclick = () => {
      state.detailOrderId = b.dataset.odetail || "";
      render();
    };
  });
  document.getElementById("btn-odetail-x")?.addEventListener("click", () => {
    state.detailOrderId = "";
    state.riderPayProofFile = null;
    render();
  });
  document.getElementById("inp-rpay-proof")?.addEventListener("change", async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0] || null;
    state.riderPayProofFile = file;
    const lbl = document.getElementById("rpay-file-lbl");
    if (lbl && file) lbl.textContent = `✓ ${file.name}`;
    const utrEl = document.getElementById("inp-rpay-utr") as HTMLInputElement | null;
    if (file && utrEl && !utrEl.value.trim()) {
      toast("Scanning screenshot for 12-digit UTR...");
      const utr = await autoDetectUtr12(file);
      if (utr) {
        utrEl.value = utr;
        toast(`UTR auto-detected: ${utr} ✓`);
      } else {
        toast("Could not detect UTR automatically — enter manually.");
      }
    }
  });
  document.getElementById("btn-rpay-mark")?.addEventListener("click", async (e) => {
    const oid = (e.currentTarget as HTMLElement).dataset.oid || "";
    const utr = (document.getElementById("inp-rpay-utr") as HTMLInputElement | null)?.value?.trim() || "";
    if (!oid || !utr) {
      toast("Enter UPI UTR number.");
      return;
    }
    let proofUrl: string | null = null;
    if (state.riderPayProofFile) {
      proofUrl = await uploadFoodImage(state.riderPayProofFile, "rider-payouts");
      if (!proofUrl) return;
    }
    const up = await sb
      .from("commerce_orders")
      .update({
        rider_pay_status: "paid",
        rider_pay_utr: utr,
        rider_pay_proof_url: proofUrl,
        rider_paid_at: new Date().toISOString(),
        delivery_fee_paid: true,
      })
      .eq("id", oid)
      .or("rider_pay_status.is.null,rider_pay_status.eq.pending")
      .select("id")
      .maybeSingle();
    if (up.error) {
      toast(up.error.message);
      return;
    }
    if (!up.data) {
      toast("Already paid & locked.");
      return;
    }
    state.riderPayProofFile = null;
    toast("Marked Rider Delivery Fee PAID by Kirana Store!");
    await loadAllData(false);
    render();
  });
  // Proof zoom modal & UTR copy handlers
  document.querySelectorAll<HTMLElement>("[data-zoomproof]").forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      state.proofZoomUrl = b.dataset.zoomproof || "";
      state.proofZoomTitle = b.dataset.zoomtitle || "Payment Proof";
      state.proofZoomUtr = b.dataset.zoomutr || "";
      render();
    };
  });
  document.getElementById("btn-zoomproof-x")?.addEventListener("click", () => {
    state.proofZoomUrl = "";
    state.proofZoomTitle = "";
    state.proofZoomUtr = "";
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-copyutr]").forEach((b) => {
    b.onclick = async () => {
      const txt = b.dataset.copyutr || "";
      try {
        await navigator.clipboard.writeText(txt);
        toast(`Copied UTR: ${txt}`);
      } catch {
        toast(`UTR: ${txt}`);
      }
    };
  });

  // Ledger (COD & Paid Orders grids) search & COD direct settlement
  document.getElementById("ledger-search")?.addEventListener("input", (e) => {
    const inp = e.target as HTMLInputElement;
    state.ledgerSearch = inp.value;
    const pos = inp.selectionStart ?? inp.value.length;
    render();
    const ns = document.getElementById("ledger-search") as HTMLInputElement | null;
    if (ns) {
      ns.focus();
      try { ns.setSelectionRange(pos, pos); } catch {}
    }
  });
  document.getElementById("m-rt-settle-btn")?.addEventListener("click", () => {
    state.rtPanelOpen = !state.rtPanelOpen;
    render();
    if (state.rtPanelOpen) {
      void loadAllData(false).then(render);
    }
  });
  document.getElementById("m-rt-sync")?.addEventListener("click", async () => {
    state.rtSyncing = true;
    render();
    try {
      await loadAllData(false);
      const cur = computeMerchantFloatingStats().pending;
      toast(`Synced live — Pending COD: ₹${cur.toFixed(0)}`);
    } finally {
      state.rtSyncing = false;
      render();
    }
  });
  document.getElementById("ledger-search-clr")?.addEventListener("click", () => {
    state.ledgerSearch = "";
    render();
  });
  document.querySelectorAll<HTMLSelectElement>("[data-codsrc]").forEach((sel) => {
    sel.onchange = () => {
      const oid = sel.dataset.codsrc || "";
      if (oid) state.codCollectedByDraft[oid] = sel.value;
    };
  });
  document.querySelectorAll<HTMLElement>("[data-codconf]").forEach((b) => {
    b.onclick = async () => {
      const oid = b.dataset.codconf || "";
      if (!oid || state.codBusyId) return;
      const src = state.codCollectedByDraft[oid] || "";
      if (!src || src === "company") {
        toast("Select 'By Customer' or 'By Rider (In-Hand Cash)'. Company updates automatically.");
        return;
      }
      const o = state.orders.find((x) => x.id === oid);
      if (!o) return;
      state.pendingCodConfirmId = oid;
      render();
    };
  });
  document.getElementById("codc-no")?.addEventListener("click", () => {
    state.pendingCodConfirmId = "";
    render();
  });
  document.getElementById("codc-yes")?.addEventListener("click", async () => {
    const oid = state.pendingCodConfirmId;
    const src = state.codCollectedByDraft[oid];
    state.pendingCodConfirmId = "";
    if (!oid || (src !== "customer" && src !== "rider_hand_cash")) {
      render();
      return;
    }
    state.codBusyId = oid;
    render();
    try {
      const res = await sb.rpc("merchant_confirm_cod_settlement", {
        p_order_id: oid,
        p_collected_by: src,
      });
      if (res.error) throw res.error;
      delete state.codCollectedByDraft[oid];
      const zeroed = Number((res.data as any)?.zeroed_amount || 0);
      toast(`Marked PAID (${settledByLabel(src)})! Rider floating cash reduced by ₹${zeroed.toFixed(0)}.`);
      await loadAllData(false);
    } catch (err: any) {
      toast(err?.message || "Failed to confirm COD settlement.");
    } finally {
      state.codBusyId = "";
      render();
    }
  });

  // Verify online payment (from Paid Grid or Zoom Modal)
  const runVerifyPayment = async (oid: string, startPrep: boolean) => {
    if (!oid || state.verifyBusyId) return;
    state.verifyBusyId = oid;
    render();
    try {
      stopOrderSiren();
      const res = await sb.rpc("merchant_verify_online_payment", {
        p_order_id: oid,
        p_start_preparing: startPrep,
      });
      if (res.error) throw res.error;
      toast(startPrep ? "Payment verified & order accepted! Start packing." : "Online payment marked Verified ✓");
      await loadAllData(false);
    } catch (err: any) {
      toast(err?.message || "Verification failed.");
    } finally {
      state.verifyBusyId = "";
      render();
    }
  };
  document.querySelectorAll<HTMLElement>("[data-verifypay]").forEach((b) => {
    b.onclick = () => void runVerifyPayment(b.dataset.verifypay || "", false);
  });
  document.querySelectorAll<HTMLElement>("[data-verifycook]").forEach((b) => {
    b.onclick = () => void runVerifyPayment(b.dataset.verifycook || "", true);
  });

  document.querySelectorAll<HTMLElement>("[data-oprep]").forEach((b) => {
    b.onclick = async () => {
      const oid = b.dataset.oprep || "";
      const target = state.orders.find((x) => x.id === oid);
      if (target && target.payment_mode === "online_paid" && !target.payment_verified_by_merchant) {
        state.detailOrderId = oid;
        toast("Verify Customer UTR & Payment Screenshot before starting prep.");
        render();
        return;
      }
      stopOrderSiren();
      state.sirenOrder = null;
      await sb.from("commerce_orders").update({ status: "preparing", accepted_at: new Date().toISOString() }).eq("id", oid);
      toast("Order accepted! Start packing items.");
      await loadAllData(false);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-oready]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("commerce_orders").update({ status: "ready", marked_ready_at: new Date().toISOString() }).eq("id", b.dataset.oready);
      toast("Order Ready — broadcasted to nearby CRWO Riders!");
      await loadAllData(false);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-ocanc]").forEach((b) => {
    b.onclick = () => {
      state.rejectOrderId = b.dataset.ocanc || "";
      state.rejectReasonCustom = "";
      render();
    };
  });
  document.getElementById("rej-x")?.addEventListener("click", () => { state.rejectOrderId = ""; render(); });
  document.getElementById("rej-back")?.addEventListener("click", () => { state.rejectOrderId = ""; render(); });
  document.getElementById("rej-custom")?.addEventListener("input", (e) => {
    state.rejectReasonCustom = (e.target as HTMLInputElement).value;
  });
  document.getElementById("rej-ok")?.addEventListener("click", async () => {
    const oid = state.rejectOrderId;
    if (!oid) return;
    const sel = document.querySelector<HTMLInputElement>('input[name="crwo_food_rej"]:checked');
    const reason = (state.rejectReasonCustom.trim() || sel?.value || "Rejected by Kirana store");
    state.rejectOrderId = "";
    state.rejectReasonCustom = "";
    stopOrderSiren();
    render();
    await sb.from("commerce_orders").update({ status: "cancelled", cancel_reason: reason, cancelled_by: "merchant" }).eq("id", oid);
    toast("Order rejected: " + reason);
    await loadAllData(false);
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-kot]").forEach((b) => {
    b.onclick = () => {
      state.kotOrderId = b.dataset.kot || "";
      state.kotPdfUrl = "";
      state.kotPdfBusy = false;
      render();
    };
  });
  document.getElementById("kot-x")?.addEventListener("click", () => {
    state.kotOrderId = "";
    state.kotPdfUrl = "";
    state.kotPdfBusy = false;
    render();
  });
  document.getElementById("kot-print")?.addEventListener("click", () => {
    const o = state.orders.find((x) => x.id === state.kotOrderId);
    if (!o) return;
    const cust = o.customer_id ? state.partyMap[o.customer_id] : null;
    const oCode = foodOrderCode(o);
    const itemsRows = (o.items_json || [])
      .map((i: any) => {
        const qty = Number(i.qty || 1);
        const amt = Math.round(Number(i.price || 0) * qty);
        return `<tr><td style="padding:5px 0;font-weight:700;">${qty}x ${esc(i.name || "Item")}</td><td style="padding:5px 0;text-align:right;font-weight:700;">&#8377;${amt}</td></tr>`;
      })
      .join("");
    const gstAmt = Number(o.gst_amount ?? 0);
    const paidLabel = o.payment_mode === "online_paid" ? "PAID ONLINE" : "CASH ON DELIVERY (COD)";
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>CRWO-Bill-${esc(oCode)}</title>
      <style>
        @page { margin: 8mm; }
        body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 12px; background: #fff; }
        .sheet { max-width: 340px; margin: 0 auto; border: 2px solid #0f172a; border-radius: 12px; overflow: hidden; }
        .brand { background: #0f172a; color: #fff; text-align: center; padding: 12px 10px; }
        .brand h1 { margin: 0; font-size: 20px; letter-spacing: 2px; font-weight: 900; }
        .brand h1 span { color: #f87171; }
        .brand p { margin: 3px 0 0; font-size: 10px; font-weight: 700; color: #34d399; letter-spacing: 1px; }
        .body { padding: 12px 14px; font-size: 12px; }
        .center { text-align: center; }
        .dash { border-top: 1px dashed #64748b; margin: 10px 0; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; }
        .tot { font-size: 16px; font-weight: 900; }
        .note { background: #fef3c7; border: 1px solid #f59e0b; padding: 7px 9px; border-radius: 6px; font-size: 11px; font-weight: 700; margin: 8px 0; }
        .otp { background: #f1f5f9; border: 1px solid #0f172a; padding: 4px 8px; border-radius: 6px; text-align: center; font-size: 11px; font-weight: 900; letter-spacing: 1.5px; margin-top: 6px; }
        .foot { text-align: center; font-size: 10px; color: #475569; padding: 8px 10px 12px; border-top: 1px dashed #94a3b8; }
      </style></head><body>
      <div class="sheet">
        <div class="brand"><h1>CRWO <span>KIRANA</span></h1><p>0% COMMISSION DELIVERY</p></div>
        <div class="body">
          <div class="center">
            <div style="font-size:15px;font-weight:900;text-transform:uppercase;">${esc(state.merchant?.shop_name || "CRWO Kirana Store")}</div>
            ${state.merchant?.area_locality || state.merchant?.city_village ? `<div style="font-size:10px;color:#334155;margin-top:2px;">${esc(state.merchant.area_locality || state.merchant.city_village)}</div>` : ""}
            ${state.merchant?.phone ? `<div style="font-size:10px;color:#334155;">Ph: ${esc(state.merchant.phone)}</div>` : ""}
            ${state.merchant?.gstin ? `<div style="font-size:10px;font-weight:700;">GSTIN: ${esc(state.merchant.gstin)}</div>` : ""}
          </div>
          <div class="dash"></div>
          <div class="center" style="font-family:monospace;">
            <div style="font-weight:900;font-size:13px;">KOT / BILL &bull; ${esc(oCode)}</div>
            <div style="font-size:10px;color:#475569;">${esc(formatDateTime(o.created_at))}</div>
          </div>
          <div class="dash"></div>
          <table><thead><tr><th style="text-align:left;padding-bottom:4px;border-bottom:1px solid #cbd5e1;">ITEM</th><th style="text-align:right;padding-bottom:4px;border-bottom:1px solid #cbd5e1;">AMT</th></tr></thead><tbody>${itemsRows}</tbody></table>
          <div class="dash"></div>
          <table>
            <tr><td>Subtotal</td><td style="text-align:right;">&#8377;${esc(o.items_total || 0)}</td></tr>
            <tr><td>GST ${gstAmt > 0 ? "(5%)" : "(0%)"}</td><td style="text-align:right;">&#8377;${gstAmt}</td></tr>
            <tr style="color:#047857;font-weight:700;"><td>Delivery Charge</td><td style="text-align:right;">FREE</td></tr>
          </table>
          <div class="dash"></div>
          <table><tr class="tot"><td>TOTAL</td><td style="text-align:right;">&#8377;${esc(o.total_amount || 0)}</td></tr></table>
          <div class="center" style="margin-top:4px;font-size:10px;font-weight:900;padding:3px 8px;border-radius:99px;background:${o.payment_mode === "online_paid" ? "#d1fae5" : "#fef3c7"};">${paidLabel}</div>
          ${o.cooking_note ? `<div class="note">NOTE: ${esc(o.cooking_note)}</div>` : ""}
          <div class="dash"></div>
          <div style="font-size:11px;"><strong>Customer:</strong> ${esc(cust?.full_name || "Guest")}${cust?.phone ? " (" + esc(cust.phone) + ")" : ""}</div>
          ${o.drop_address ? `<div style="font-size:10px;color:#334155;margin-top:2px;"><strong>Drop:</strong> ${esc(o.drop_address)}</div>` : ""}
          <div class="otp">PICKUP OTP: ${esc(o.pickup_otp || "----")}</div>
        </div>
        <div class="foot"><strong>Powered by CRWO &bull; ride.crwo.in</strong><br/>Thank you for ordering fresh with CRWO Kirana!</div>
      </div></body></html>`;

    const bridge = (window as unknown as { CrwoFoodNative?: { printHtml?: (h: string, j: string) => void } }).CrwoFoodNative;
    if (bridge?.printHtml) {
      bridge.printHtml(html, `CRWO-Bill-${oCode}`);
      toast("Opening printer / PDF dialog...");
    } else {
      const pw = window.open("", "_blank", "width=420,height=680");
      if (pw) {
        pw.document.open();
        pw.document.write(html);
        pw.document.close();
        setTimeout(() => { try { pw.focus(); pw.print(); } catch {} }, 250);
      } else {
        try { window.print(); } catch {}
      }
    }
  });

  // Product CRUD with persistent dishDraft (prevents auto-reset on image upload or background poll!)
  const syncDishDraft = () => {
    const f = document.getElementById("dish-form") as HTMLFormElement | null;
    if (!f) return;
    const fd = new FormData(f);
    state.dishDraft = {
      name: String(fd.get("name") ?? ""),
      price: String(fd.get("price") ?? ""),
      is_veg: String(fd.get("is_veg") ?? "true"),
      category: String(fd.get("category") ?? "Atta, Rice & Grains"),
      unit: String(fd.get("unit") ?? "1 pack"),
      description: String(fd.get("description") ?? ""),
    };
  };
  document.getElementById("dish-form")?.addEventListener("input", syncDishDraft);
  document.getElementById("dish-form")?.addEventListener("change", syncDishDraft);
  document.getElementById("dish-file")?.addEventListener("change", (e) => {
    syncDishDraft();
    const f = (e.target as HTMLInputElement).files?.[0] || null;
    state.dishFile = f;
    state.dishPreview = f ? URL.createObjectURL(f) : "";
    render();
  });
  document.getElementById("dish-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    syncDishDraft();
    const d = state.dishDraft;
    state.busy = true;
    render();
    try {
      let image_url: string | null = null;
      if (state.dishFile) image_url = await uploadFoodImage(state.dishFile, "dishes");
      const ins = await sb.from("merchant_items").insert({
        merchant_id: state.merchant.id,
        service_type: "grocery",
        name: d.name.trim(),
        price: Number(d.price || 0),
        prep_time_min: 10,
        is_veg: d.is_veg === "true",
        category: d.category.trim() || "Grocery",
        description: d.description.trim() || null,
        unit: d.unit.trim() || "1 pack",
        is_published: true,
        is_out_of_stock: false,
        image_url,
      });
      if (ins.error) throw ins.error;
      state.dishFile = null;
      state.dishPreview = "";
      state.dishDraft = { name: "", price: "", is_veg: "true", category: d.category || "Atta, Rice & Grains", unit: "1 pack", description: "" };
      toast("Product published live!");
      await loadAllData(false);
    } catch (err: any) {
      toast(err?.message || "Failed to add product.");
    } finally {
      state.busy = false;
      render();
    }
  });
  document.querySelectorAll<HTMLElement>("[data-dtog]").forEach((b) => {
    b.onclick = async () => {
      const pub = b.dataset.pub !== "1";
      await sb.from("merchant_items").update({ is_published: pub }).eq("id", b.dataset.dtog);
      await loadAllData(false);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-doos]").forEach((b) => {
    b.onclick = async () => {
      const oos = b.dataset.oos !== "1";
      await sb.from("merchant_items").update({ is_out_of_stock: oos }).eq("id", b.dataset.doos);
      toast(oos ? "Marked Sold Out" : "Back In Stock!");
      await loadAllData(false);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-dedit]").forEach((b) => {
    b.onclick = () => {
      state.editDishId = b.dataset.dedit || "";
      render();
    };
  });
  document.getElementById("edit-dish-x")?.addEventListener("click", () => { state.editDishId = ""; render(); });
  document.getElementById("edit-dish-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = state.editDishId;
    if (!id) return;
    const fd = new FormData(e.target as HTMLFormElement);
    const up = await sb.from("merchant_items").update({
      name: String(fd.get("name") || "").trim(),
      price: Number(fd.get("price") || 0),
      prep_time_min: 10,
      is_veg: String(fd.get("is_veg")) === "true",
      category: String(fd.get("category") || "").trim() || null,
      unit: String(fd.get("unit") || "1 pack").trim(),
      description: String(fd.get("description") || "").trim() || null,
    }).eq("id", id);
    state.editDishId = "";
    if (up.error) toast("Edit failed: " + up.error.message);
    else toast("Product updated!");
    await loadAllData(false);
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-ddel]").forEach((b) => {
    b.onclick = () => {
      state.deleteDishId = b.dataset.ddel || "";
      render();
    };
  });
  document.getElementById("ddel-no")?.addEventListener("click", () => { state.deleteDishId = ""; render(); });
  document.getElementById("ddel-yes")?.addEventListener("click", async () => {
    const id = state.deleteDishId;
    state.deleteDishId = "";
    if (id) await sb.from("merchant_items").delete().eq("id", id);
    toast("Product deleted.");
    await loadAllData(false);
    render();
  });

  // Shop Profile
  document.getElementById("shop-img")?.addEventListener("change", (e) => {
    state.shopImgFile = (e.target as HTMLInputElement).files?.[0] || null;
    render();
  });
  document.getElementById("shop-fssai-file")?.addEventListener("change", (e) => {
    state.fssaiDocFile = (e.target as HTMLInputElement).files?.[0] || null;
    render();
  });
  document.getElementById("shop-pan-file")?.addEventListener("change", (e) => {
    state.panDocFile = (e.target as HTMLInputElement).files?.[0] || null;
    render();
  });
  document.getElementById("shop-aadhaar-file")?.addEventListener("change", (e) => {
    state.aadhaarDocFile = (e.target as HTMLInputElement).files?.[0] || null;
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-view-doc]").forEach((btn) => {
    btn.onclick = async () => {
      const path = btn.dataset.viewDoc || "";
      if (!path) return;
      const sg = await sb.storage.from("kyc-docs").createSignedUrl(path, 300);
      if (sg.error || !sg.data?.signedUrl) {
        toast("Could not open document.");
        return;
      }
      window.open(sg.data.signedUrl, "_blank");
    };
  });
  document.getElementById("btn-gps-lock")?.addEventListener("click", async () => {
    const gps = await lockCurrentGps();
    if (gps) {
      await sb.from("merchants").update({ shop_lat: gps.lat, shop_lng: gps.lng }).eq("id", state.merchant.id);
      state.merchant.shop_lat = gps.lat;
      state.merchant.shop_lng = gps.lng;
      toast("Kirana Store GPS locked!");
    } else {
      toast("Could not detect GPS.");
    }
    render();
  });
  document.getElementById("shop-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target as HTMLFormElement);
    state.busy = true;
    render();
    try {
      const uid = state.profile?.id || state.merchant.id;
      let shop_image_url = state.merchant.shop_image_url || null;
      if (state.shopImgFile) {
        const u = await uploadFoodImage(state.shopImgFile, "shops");
        if (u) shop_image_url = u;
      }
      let fssai_doc_path = state.merchant.fssai_doc_path || null;
      let pan_doc_path = state.merchant.pan_doc_path || null;
      let aadhaar_doc_path = state.merchant.aadhaar_doc_path || null;
      if (state.fssaiDocFile) fssai_doc_path = await uploadMerchantDoc(uid, state.fssaiDocFile, "fssai");
      if (state.panDocFile) pan_doc_path = await uploadMerchantDoc(uid, state.panDocFile, "pan");
      if (state.aadhaarDocFile) aadhaar_doc_path = await uploadMerchantDoc(uid, state.aadhaarDocFile, "aadhaar");

      const patch = {
        shop_name: String(fd.get("shop_name") || "").trim(),
        city_village: String(fd.get("city_village") || "").trim(),
        phone: String(fd.get("phone") || "").trim(),
        upi_id: String(fd.get("upi_id") || "").trim(),
        bank_account_no: String(fd.get("bank_account_no") || "").trim() || null,
        bank_ifsc: String(fd.get("bank_ifsc") || "").trim().toUpperCase() || null,
        gstin: String(fd.get("gstin") || "").trim().toUpperCase() || null,
        fssai_fci_cert: String(fd.get("fssai_fci_cert") || "").trim() || null,
        fssai_doc_path,
        pan_number: String(fd.get("pan_number") || "").trim().toUpperCase() || null,
        pan_doc_path,
        aadhaar_number: String(fd.get("aadhaar_number") || "").trim() || null,
        aadhaar_doc_path,
        open_time: String(fd.get("open_time") || "").trim() || null,
        close_time: String(fd.get("close_time") || "").trim() || null,
        area_locality: String(fd.get("area_locality") || "").trim(),
        shop_image_url,
        ...(state.merchant.optional_docs_due_at ? {} : { optional_docs_due_at: new Date(Date.now() + 365 * 86400000).toISOString() }),
      };
      const up = await sb.from("merchants").update(patch).eq("id", state.merchant.id).select("*").maybeSingle();
      if (up.error) toast("Save failed: " + up.error.message);
      else if (!up.data) toast("Save blocked — check login account permissions.");
      else {
        state.shopImgFile = null;
        state.fssaiDocFile = null;
        state.panDocFile = null;
        state.aadhaarDocFile = null;
        state.merchant = up.data;
        toast("Kirana store profile & documents saved! ✓");
      }
    } catch (err: any) {
      toast(err?.message || "Document upload failed.");
    } finally {
      state.busy = false;
      render();
    }
  });
}


function getIstMinutesNowM(): number {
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

function isWithinShiftHoursIST(m: any): boolean {
  const open = String(m?.open_time || "").trim();
  const close = String(m?.close_time || "").trim();
  if (!open || !close || !/^\d{2}:\d{2}$/.test(open) || !/^\d{2}:\d{2}$/.test(close)) return true;
  const cur = getIstMinutesNowM();
  const [oh, om] = open.split(":").map(Number);
  const [ch, cm] = close.split(":").map(Number);
  const oMin = oh * 60 + om;
  const cMin = ch * 60 + cm;
  if (oMin <= cMin) return cur >= oMin && cur <= cMin;
  return cur >= oMin || cur <= cMin;
}

let lastAutoOfflineAttemptAt = 0;
async function checkShiftAutoOffline() {
  const m = state.merchant;
  if (!m?.id) return;
  if (m.is_online && !isWithinShiftHoursIST(m) && Date.now() - lastAutoOfflineAttemptAt > 60_000) {
    lastAutoOfflineAttemptAt = Date.now();
    m.is_online = false;
    await sb.from("merchants").update({ is_online: false }).eq("id", m.id);
    toast(`Shift ended (${m.close_time || "closing time"}) — Kirana Store auto-switched OFFLINE.`);
    render();
  }
}

let cityBackfillTried = false;
async function autoBackfillMerchantCityIfEmpty() {
  if (cityBackfillTried) return;
  const m = state.merchant;
  if (!m?.id || String(m.city_village || "").trim()) return;
  const lat = Number(m.shop_lat);
  const lng = Number(m.shop_lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001)) return;
  cityBackfillTried = true;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`);
    const j = await r.json();
    const ad = j?.address || {};
    const cityVal = String(ad.city || ad.town || ad.village || ad.suburb || ad.county || "").trim();
    if (!cityVal) return;
    const patch: any = { city_village: cityVal };
    if (!String(m.district || "").trim() && (ad.state_district || ad.county)) patch.district = String(ad.state_district || ad.county).trim();
    if (!String(m.state || "").trim() && ad.state) patch.state = String(ad.state).trim();
    if (!String(m.pin_code || "").trim() && ad.postcode) patch.pin_code = String(ad.postcode).trim();
    if (!String(m.area_locality || "").trim() && (ad.suburb || ad.neighbourhood || ad.road)) patch.area_locality = String(ad.suburb || ad.neighbourhood || ad.road).trim();
    const up = await sb.from("merchants").update(patch).eq("id", m.id).select("*").maybeSingle();
    if (up.data) state.merchant = up.data;
  } catch {}
}

let lastKiranaUpdCheckAt = 0;
async function checkAppUpdate(force = false) {
  const now = Date.now();
  if (!force && now - lastKiranaUpdCheckAt < 5 * 60 * 1000) return;
  lastKiranaUpdCheckAt = now;
  await runUpdaterCheck({
    sb,
    appKey: "kirana",
    appLabel: "CRWO Kirana",
    nativeVersion: APP_VERSION,
    fallbackManifestUrl: VERSION_MANIFEST_URL,
    accentClass: "red",
  });
}

async function boot() {
  notifyUpdaterReady();
  const unlockOnce = () => { unlockSirenAudio(); };
  document.addEventListener("touchstart", unlockOnce, { passive: true });
  document.addEventListener("pointerdown", unlockOnce, { passive: true });
  document.addEventListener("click", unlockOnce, { passive: true });
  applyTheme();
  startNetworkGuard({
    probeUrl: `${CONFIG.SUPABASE_URL}/auth/v1/health`,
    accentClass: "amber",
    appLabel: "CRWO Kirana",
    onOnline: () => {
      void checkAppUpdate(false);
      void checkShiftAutoOffline();
      void autoBackfillMerchantCityIfEmpty();
      if (state.merchant) void loadAllData(true).then(render);
    },
  });
  void checkAppUpdate(true);
  if (isNative) {
    try {
      await StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
      await StatusBar.setStyle({ style: state.theme === "light" ? Style.Light : Style.Dark }).catch(() => {});
      await StatusBar.setBackgroundColor({ color: state.theme === "light" ? "#ffffff" : "#020617" }).catch(() => {});
      await LocalNotifications.requestPermissions().catch(() => {});
    } catch {}
    setInterval(() => { void checkShiftAutoOffline(); }, 60_000);
    CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) {
        void verifyInternetNow();
        void checkAppUpdate(false);
        void checkShiftAutoOffline();
        void autoBackfillMerchantCityIfEmpty();
        if (state.merchant) {
          void loadAllData(true).then(() => {
            if (state.tab === "menu" && !state.sirenOrder) return;
            render();
          });
        }
      }
    });
  }
  render();
  try {
    const s = await sb.auth.getSession();
    if (s.data?.session?.user) {
      const pr = await sb.from("profiles").select("*").eq("id", s.data.session.user.id).maybeSingle();
      state.profile = pr.data || { id: s.data.session.user.id, email: s.data.session.user.email };
      await loadAllData(false);
      await loadCaptainPaymentHistory(sb, state.profile.id);
      startBillingRealtimeSync(
        sb,
        state.profile.id,
        async () => {
          const pr2 = await sb.from("profiles").select("*").eq("id", state.profile.id).maybeSingle();
          if (pr2.data) state.profile = pr2.data;
          await loadCaptainPaymentHistory(sb, state.profile.id);
        },
        render
      );
      subscribeMerchantOrders();
    }
  } catch {}
  state.authLoaded = true;
  render();
}

void boot();
initCrwoAutoTranslator();
