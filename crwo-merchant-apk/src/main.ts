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
  playOnlineTapTone,
  startIncomingBellRingtone,
  stopIncomingBellRingtone,
  unlockRingtoneAudio,
} from "./ringtone";

const APP_VERSION = "1.0.0";
const VERSION_MANIFEST_URL =
  "https://raw.githubusercontent.com/undercoverking360-svg/CRWO-RIDE/main/docs/version.json";

const CONFIG = {
  SUPABASE_URL: "https://fkwncejhcahnqfmvbban.supabase.co",
  SUPABASE_KEY: "sb_publishable_ougFJF3b3r8NXwn3b53LxQ_jcjZwPpW",
};

const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const isNative = Capacitor.isNativePlatform();
let notifSeq = 300;

type TabId = "radar" | "catalog" | "wallet" | "history" | "profile";
type RangeFilter = "daily" | "weekly" | "monthly" | "yearly";

const state = {
  theme: (localStorage.getItem("crwo_theme") as "dark" | "light") || "dark",
  tab: "radar" as TabId,
  authMode: "signin" as "signin" | "signup",
  authBusy: false,
  user: null as User | null,
  merchant: null as any | null,
  items: [] as any[],
  orders: [] as any[],
  riderProfiles: {} as Record<string, any>,
  riderQrs: {} as Record<string, string>,
  range: "daily" as RangeFilter,
  suLat: "28.3588",
  suLng: "76.9372",
  suImg: "",
  itemImg: "",
  ch: null as RealtimeChannel | null,
  poll: null as number | null,
};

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
  window.setTimeout(() => el.classList.add("hidden"), 2600);
}

function applyTheme() {
  document.documentElement.classList.toggle("light", state.theme === "light");
  document.documentElement.classList.toggle("dark", state.theme !== "light");
  if (isNative) {
    StatusBar.setBackgroundColor({ color: state.theme === "light" ? "#ffffff" : "#020617" }).catch(() => {});
    StatusBar.setStyle({ style: state.theme === "light" ? Style.Light : Style.Dark }).catch(() => {});
  }
}

async function compressImg(file: File, maxW = 540): Promise<string> {
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("Invalid image"));
      img.src = url;
    });
    const scale = img.width > maxW ? maxW / img.width : 1;
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    const ctx = c.getContext("2d");
    if (!ctx) return "";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.65);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function initNative() {
  if (!isNative) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
    applyTheme();
    await LocalNotifications.requestPermissions().catch(() => {});
    await LocalNotifications.createChannel({
      id: "crwo_merchant_alerts",
      name: "CRWO Merchant Orders",
      description: "Incoming customer order alerts",
      importance: 5,
      visibility: 1,
      sound: "default",
      vibration: true,
    }).catch(() => {});
    await Geolocation.requestPermissions().catch(() => {});
    CapApp.addListener("backButton", () => {
      if (state.tab !== "radar") {
        state.tab = "radar";
        render();
        return;
      }
      void CapApp.minimizeApp();
    });
    CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) void checkAppUpdate();
    });
  } catch {}
}

async function notifyNative(title: string, body: string) {
  if (!isNative) return;
  try {
    await LocalNotifications.schedule({
      notifications: [
        {
          id: ++notifSeq,
          title,
          body,
          channelId: "crwo_merchant_alerts",
          smallIcon: "ic_launcher_foreground",
          schedule: { at: new Date(Date.now() + 80) },
        },
      ],
    });
  } catch {}
}

function compareSemver(a: string, b: string): number {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
  }
  return 0;
}

async function checkAppUpdate() {
  try {
    let info: any = null;
    const dbRes = await sb.from("app_config").select("*").eq("app_key", "merchant").maybeSingle();
    if (dbRes.data) {
      info = {
        latestVersion: dbRes.data.latest_version,
        minSupportedVersion: dbRes.data.min_supported_version,
        forceUpdate: dbRes.data.force_update,
        apkUrl: dbRes.data.apk_url,
        notes: dbRes.data.notes,
      };
    } else {
      const res = await fetch(`${VERSION_MANIFEST_URL}?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) info = (await res.json())?.merchant;
    }
    if (!info?.latestVersion || !info?.apkUrl) return;
    if (compareSemver(APP_VERSION, info.latestVersion) >= 0) return;

    let el = document.getElementById("crwo-force-update");
    if (!el) {
      el = document.createElement("div");
      el.id = "crwo-force-update";
      el.className = "fixed inset-0 z-[99999] flex items-center justify-center bg-slate-950/95 p-5 backdrop-blur-md";
      document.body.appendChild(el);
    }
    el.innerHTML = `
      <div class="w-full max-w-sm rounded-3xl border border-emerald-500/40 bg-slate-900 p-6 text-center shadow-2xl space-y-4">
        <span class="inline-block rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-[10px] font-black uppercase text-amber-300">Force Update Required</span>
        <h2 class="text-lg font-black text-white">CRWO Merchant v${esc(info.latestVersion)}</h2>
        <p class="text-xs text-slate-400">Installed: <b class="text-red-300">v${APP_VERSION}</b> → Latest: <b class="text-emerald-400">v${esc(info.latestVersion)}</b></p>
        <a href="${esc(info.apkUrl)}" target="_blank" rel="noopener noreferrer" class="block w-full rounded-2xl bg-emerald-500 py-3.5 text-sm font-black text-slate-950">Update Now (Download APK)</a>
      </div>`;
  } catch {}
}

async function loadMerchantData(uid: string) {
  const { data: m } = await sb.from("merchants").select("*").eq("id", uid).maybeSingle();
  state.merchant = m;
  if (!m) return;
  const [{ data: its }, { data: ords }] = await Promise.all([
    sb.from("merchant_items").select("*").eq("merchant_id", uid).order("created_at", { ascending: false }),
    sb.from("commerce_orders").select("*").eq("merchant_id", uid).order("created_at", { ascending: false }).limit(200),
  ]);
  state.items = its || [];
  state.orders = ords || [];

  const rIds = [...new Set(state.orders.map((o) => o.rider_id).filter(Boolean))];
  if (rIds.length > 0) {
    const { data: rps } = await sb.from("profiles").select("*").in("id", rIds);
    const map: Record<string, any> = {};
    for (const rp of rps || []) map[rp.id] = rp;
    state.riderProfiles = map;
  }

  for (const ord of state.orders) {
    const rider = ord.rider_id ? state.riderProfiles[ord.rider_id] : null;
    if (ord.status === "delivered" && !ord.delivery_fee_paid && rider?.upi_id && !state.riderQrs[ord.id]) {
      const fee = Number(ord.delivery_fee || 25);
      const uri = `upi://pay?pa=${encodeURIComponent(rider.upi_id)}&pn=${encodeURIComponent(rider.full_name || "CRWO Rider")}&am=${fee.toFixed(2)}&cu=INR&tn=CRWO+Delivery`;
      try {
        state.riderQrs[ord.id] = await QRCode.toDataURL(uri, { width: 180, margin: 1 });
      } catch {}
    }
  }
}

function headerHtml(): string {
  return `
    <header class="surface-base safe-top sticky top-0 z-40 border-b border-emerald-500/20 bg-slate-950/95 backdrop-blur-md">
      <div class="mx-auto flex max-w-xl items-center justify-between px-3 py-2.5">
        <div class="flex items-center gap-2">
          <div class="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500 text-slate-950 font-black">${ICONS.bolt}</div>
          <div class="leading-tight">
            <span class="block text-sm font-black text-white">CRWO Merchant</span>
            <span class="block text-[9px] font-bold text-emerald-400">0% Commission • Vendor</span>
          </div>
        </div>
        <div class="flex items-center gap-1.5">
          <button id="btn-theme" type="button" class="surface-card inline-flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/30 bg-slate-900 text-emerald-300">
            ${state.theme === "light" ? ICONS.moon : ICONS.sun}
          </button>
          ${state.merchant ? `<button id="btn-logout" type="button" class="surface-card inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-400">${ICONS.logout}</button>` : ""}
        </div>
      </div>
    </header>
  `;
}

function bottomNavHtml(): string {
  if (!state.merchant) return "";
  const tabs: { id: TabId; label: string; icon: string }[] = [
    { id: "radar", label: "Radar", icon: ICONS.home },
    { id: "catalog", label: "Catalog", icon: "📦" },
    { id: "wallet", label: "Wallet", icon: ICONS.wallet },
    { id: "history", label: "History", icon: ICONS.history },
    { id: "profile", label: "Profile", icon: ICONS.user },
  ];
  return `
    <nav class="surface-base safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-emerald-500/20 bg-slate-950/95">
      <div class="mx-auto grid h-16 max-w-xl grid-cols-5">
        ${tabs
          .map(
            (tb) =>
              `<button type="button" data-tab="${tb.id}" class="flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${
                state.tab === tb.id ? "text-emerald-400" : "text-slate-400"
              }"><span>${tb.icon}</span><span>${tb.label}</span></button>`
          )
          .join("")}
      </div>
    </nav>
  `;
}

function authHtml(): string {
  const m = state.authMode;
  return `
    <div class="mx-auto max-w-md px-3 py-5">
      <div class="surface-card rounded-3xl border border-emerald-500/25 bg-slate-900 p-5 space-y-4">
        <div class="text-center">
          <h1 class="text-xl font-black text-white">CRWO Merchant Portal</h1>
          <p class="text-xs text-slate-400">Food &amp; Grocery Shops • 0% Commission • Direct UPI</p>
        </div>
        <div class="grid grid-cols-2 rounded-xl border border-slate-800 bg-slate-950 p-1">
          <button type="button" data-amode="signin" class="rounded-lg py-2 text-xs font-bold ${m === "signin" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}">Login</button>
          <button type="button" data-amode="signup" class="rounded-lg py-2 text-xs font-bold ${m === "signup" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}">Shop Register</button>
        </div>
        <form id="auth-form" class="space-y-2.5 text-xs">
          ${
            m === "signup"
              ? `
                <div class="grid grid-cols-2 gap-2">
                  <input name="owner_name" required placeholder="Owner Name *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                  <input name="phone" required placeholder="Phone (10 digits) *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                </div>
                <input name="shop_name" required placeholder="Shop / Restaurant Name *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                <div class="grid grid-cols-2 gap-2">
                  <select name="service_type" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white">
                    <option value="grocery">Grocery / Vegetable</option>
                    <option value="food">Food / Restaurant</option>
                  </select>
                  <input name="upi_id" required placeholder="UPI (xxxx@upi) *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <input name="country" value="India" required placeholder="Country *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                  <input name="state" required placeholder="State *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                </div>
                <div class="grid grid-cols-3 gap-2">
                  <input name="district" required placeholder="District *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                  <input name="city_village" required placeholder="City/Village *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                  <input name="pin_code" required placeholder="Pin *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                </div>
                <div class="flex gap-2">
                  <input id="inp-lat" name="shop_lat" value="${esc(state.suLat)}" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                  <input id="inp-lng" name="shop_lng" value="${esc(state.suLng)}" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                  <button id="btn-shop-gps" type="button" class="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 font-bold text-emerald-300">GPS</button>
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <input name="gstin" placeholder="GSTIN (Optional)" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white uppercase"/>
                  <input name="fssai" placeholder="FSSAI Cert (Optional)" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                </div>
                <label class="block rounded-xl border border-slate-700 bg-slate-950 p-2 text-slate-300">Shop Image <input id="inp-shop-img" type="file" accept="image/*" class="mt-1 w-full text-[10px]"/></label>
              `
              : ""
          }
          <input name="email" type="email" required placeholder="Gmail ID *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
          <input name="password" type="password" minlength="6" required placeholder="Password *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
          <p id="auth-err" class="hidden rounded-xl border border-red-500/35 bg-red-500/10 p-2 text-red-300"></p>
          <button type="submit" ${state.authBusy ? "disabled" : ""} class="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950">${state.authBusy ? "Please wait..." : m === "signin" ? "Login" : "Register Shop"}</button>
        </form>
      </div>
    </div>
  `;
}

function mainHtml(): string {
  const m = state.merchant;
  const awaiting = state.orders.filter((o) => o.status === "delivered" && !o.delivery_fee_paid);
  const active = state.orders.filter((o) => ["placed", "merchant_accepted", "ready_for_pickup", "rider_assigned", "picked_up"].includes(o.status));

  if (state.tab === "catalog") {
    return `
      <div class="mx-auto max-w-xl px-3 py-4 space-y-4">
        <form id="cat-form" class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-4 space-y-2.5 text-xs">
          <h2 class="text-sm font-black text-white">Add ${esc(m.service_type)} Item</h2>
          <div class="grid grid-cols-3 gap-2">
            <input name="name" required placeholder="Item Name *" class="col-span-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
            <input name="price" type="number" min="1" required placeholder="Price ₹ *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <input name="unit" value="1 pc" placeholder="Unit" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
            <label class="rounded-xl border border-slate-700 bg-slate-950 p-2 text-slate-300">Image <input id="inp-item-img" type="file" accept="image/*" class="w-full text-[10px]"/></label>
          </div>
          <button type="submit" class="w-full rounded-xl bg-emerald-500 py-2.5 font-black text-slate-950">Publish Item</button>
        </form>
        <div class="space-y-2">
          ${state.items
            .map(
              (it) => `
              <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-3 flex justify-between items-center text-xs">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${it.image_url ? `<img src="${esc(it.image_url)}" class="h-11 w-11 rounded-xl object-cover"/>` : ""}
                  <div class="min-w-0"><p class="font-bold text-white truncate">${esc(it.name)}</p><p class="text-emerald-400 font-bold">₹${esc(it.price)} • ${esc(it.unit)}</p></div>
                </div>
                <div class="flex gap-1.5">
                  <button type="button" data-tog="${esc(it.id)}" class="rounded-lg px-2 py-1 text-[10px] font-bold ${it.is_published ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-800 text-slate-400"}">${it.is_published ? "Live" : "Hidden"}</button>
                  <button type="button" data-del="${esc(it.id)}" class="rounded-lg px-2 py-1 text-[10px] font-bold text-red-400">Del</button>
                </div>
              </div>`
            )
            .join("")}
        </div>
      </div>
    `;
  }

  if (state.tab === "wallet") {
    const done = state.orders.filter((o) => o.status === "completed" || o.status === "delivered");
    const totalAmt = done.reduce((s, o) => s + Number(o.items_total || 0), 0);
    return `
      <div class="mx-auto max-w-xl px-3 py-4 space-y-3">
        <div class="surface-card rounded-3xl border border-emerald-500/30 bg-slate-900 p-5 text-center">
          <p class="text-xs font-bold uppercase text-emerald-400">Total Shop Earnings (0% Commission)</p>
          <p class="mt-1 text-3xl font-black text-white">₹${totalAmt}</p>
          <p class="text-xs text-slate-400">${done.length} Completed Orders</p>
        </div>
      </div>
    `;
  }

  if (state.tab === "history") {
    return `
      <div class="mx-auto max-w-xl px-3 py-4 space-y-2.5 text-xs">
        <h2 class="text-sm font-black text-white">Order History (${state.orders.length})</h2>
        ${state.orders
          .map(
            (o) => `
            <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-2">
              <div class="flex justify-between"><span class="font-bold uppercase text-emerald-400">${esc(o.status.replace(/_/g, " "))}</span><span class="font-black text-white">₹${esc(o.items_total)}</span></div>
              <p class="text-slate-400">${esc(o.drop_address)}</p>
              ${
                o.cash_collected_by_rider > 0 && o.rider_settlement_status !== "settled"
                  ? `<button type="button" data-settle="${esc(o.id)}" class="w-full rounded-xl bg-emerald-500 py-2 font-black text-slate-950">Confirm Cash ₹${esc(o.cash_collected_by_rider)} Received</button>`
                  : ""
              }
            </div>`
          )
          .join("")}
      </div>
    `;
  }

  if (state.tab === "profile") {
    return `
      <div class="mx-auto max-w-xl px-3 py-4">
        <div class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-5 space-y-2 text-xs">
          <h2 class="text-base font-black text-white">${esc(m.shop_name)}</h2>
          <p>Owner: ${esc(m.owner_name)} • ${esc(m.phone)}</p>
          <p>Email: ${esc(m.email)}</p>
          <p>Address: ${esc(m.city_village)}, ${esc(m.district)}, ${esc(m.state)} - ${esc(m.pin_code)}</p>
          <p>UPI ID: <b class="text-emerald-400">${esc(m.upi_id)}</b></p>
          <p>GSTIN: ${esc(m.gstin || "—")} • FSSAI: ${esc(m.fssai_fci_cert || "—")}</p>
        </div>
      </div>
    `;
  }

  // RADAR TAB
  return `
    <div class="mx-auto max-w-xl px-3 py-3 space-y-3">
      <div class="surface-card rounded-3xl border border-emerald-500/25 bg-slate-900 p-4 flex items-center justify-between">
        <div>
          <p class="text-base font-black text-white">${esc(m.shop_name)} ${m.is_approved ? "✓" : ""}</p>
          <p class="text-[11px] text-slate-400 capitalize">${esc(m.service_type)} • ${esc(m.city_village)}</p>
        </div>
        <button id="btn-monline" type="button" ${!m.is_approved ? "disabled" : ""} class="rounded-2xl px-4 py-2 text-xs font-black ${
          !m.is_approved ? "border border-amber-500/40 bg-amber-500/15 text-amber-300" : m.is_online ? "bg-emerald-500 text-slate-950" : "border border-slate-700 bg-slate-950 text-slate-300"
        }">${!m.is_approved ? "Pending Admin" : m.is_online ? "● ONLINE" : "OFFLINE"}</button>
      </div>

      ${awaiting
        .map((ord) => {
          const rider = ord.rider_id ? state.riderProfiles[ord.rider_id] : null;
          const qr = state.riderQrs[ord.id];
          return `
            <div class="rounded-3xl border border-amber-500/50 bg-amber-500/10 p-4 text-center space-y-2.5 text-xs">
              <p class="font-black text-amber-300">⏸ Radar Paused • Pay Rider Delivery Fee ₹${esc(ord.delivery_fee)}</p>
              ${qr ? `<img src="${qr}" class="mx-auto h-40 w-40 rounded-xl bg-white p-2"/>` : ""}
              ${rider?.upi_id ? `<p class="font-mono text-emerald-300">${esc(rider.upi_id)}</p>` : ""}
              <button type="button" data-paid="${esc(ord.id)}" class="w-full rounded-xl bg-emerald-500 py-3 font-black text-slate-950">Confirm Delivery Payment Sent (Unlock Radar)</button>
            </div>`;
        })
        .join("")}

      ${
        active.length === 0
          ? `<div class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-6 text-center text-xs text-slate-400">Waiting for customer orders...</div>`
          : active
              .map(
                (ord) => `
                <div class="surface-card rounded-3xl border border-emerald-500/35 bg-slate-900 p-4 space-y-2.5 text-xs">
                  <div class="flex justify-between"><span class="font-black uppercase text-emerald-400">${esc(ord.status.replace(/_/g, " "))}</span><span class="font-black text-white">₹${esc(ord.items_total)}</span></div>
                  <p class="text-slate-300">${esc((ord.items_json || []).map((x: any) => `${x.qty}x ${x.name}`).join(", "))}</p>
                  ${ord.status !== "placed" ? `<div class="rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-2.5 flex justify-between items-center"><span class="font-bold text-emerald-300">Rider Pickup OTP</span><span class="font-mono text-lg font-black text-emerald-400">${esc(ord.pickup_otp)}</span></div>` : ""}
                  ${
                    ord.status === "placed"
                      ? `<div class="grid grid-cols-2 gap-2"><button type="button" data-orej="${esc(ord.id)}" class="rounded-xl border border-red-500/35 bg-red-500/10 py-2 font-bold text-red-300">Reject</button><button type="button" data-oacc="${esc(ord.id)}" class="rounded-xl bg-emerald-500 py-2 font-black text-slate-950">Accept &amp; Pack</button></div>`
                      : ord.status === "merchant_accepted"
                        ? `<button type="button" data-oready="${esc(ord.id)}" class="w-full rounded-xl bg-amber-400 py-2.5 font-black text-slate-950">Packed! Call Nearby Rider</button>`
                        : ""
                  }
                </div>`
              )
              .join("")
      }
    </div>
  `;
}

function render() {
  applyTheme();
  const root = document.getElementById("app");
  if (!root) return;
  const body = !state.merchant ? authHtml() : mainHtml();
  root.innerHTML = `${headerHtml()}<main class="crwo-main">${body}</main>${bottomNavHtml()}`;
  bindEvents();
}

function bindEvents() {
  document.getElementById("btn-theme")?.addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    localStorage.setItem("crwo_theme", state.theme);
    render();
  });
  document.getElementById("btn-logout")?.addEventListener("click", async () => {
    stopIncomingBellRingtone();
    await sb.auth.signOut();
    state.user = null;
    state.merchant = null;
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => {
    b.onclick = () => {
      state.tab = (b.dataset.tab as TabId) || "radar";
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-amode]").forEach((b) => {
    b.onclick = () => {
      state.authMode = (b.dataset.amode as "signin" | "signup") || "signin";
      render();
    };
  });
  document.getElementById("btn-shop-gps")?.addEventListener("click", () => {
    navigator.geolocation?.getCurrentPosition((p) => {
      state.suLat = p.coords.latitude.toFixed(6);
      state.suLng = p.coords.longitude.toFixed(6);
      const il = document.getElementById("inp-lat") as HTMLInputElement | null;
      const ig = document.getElementById("inp-lng") as HTMLInputElement | null;
      if (il) il.value = state.suLat;
      if (ig) ig.value = state.suLng;
    });
  });
  document.getElementById("inp-shop-img")?.addEventListener("change", async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) state.suImg = await compressImg(f);
  });
  document.getElementById("inp-item-img")?.addEventListener("change", async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) state.itemImg = await compressImg(f, 360);
  });
  document.getElementById("auth-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    unlockRingtoneAudio();
    const fd = new FormData(e.target as HTMLFormElement);
    state.authBusy = true;
    render();
    try {
      const email = String(fd.get("email") || "").trim();
      const password = String(fd.get("password") || "");
      if (state.authMode === "signin") {
        const res = await sb.auth.signInWithPassword({ email, password });
        if (res.error) throw res.error;
        state.user = res.data.user;
      } else {
        const rawPh = String(fd.get("phone") || "");
        if (!/^[0-9]{10}$/.test(rawPh) || /\s/.test(rawPh)) throw new Error("Invalid phone (10 digits, no spaces)");
        const upi = String(fd.get("upi_id") || "").trim();
        if (!/^[a-zA-Z0-9._-]+@[a-zA-Z0-9]+$/.test(upi)) throw new Error("Invalid UPI format (xxxx@upi)");
        const res = await sb.auth.signUp({ email, password });
        if (res.error) throw res.error;
        if (!res.data.user) throw new Error("Signup failed");
        state.user = res.data.user;
        await sb.from("profiles").upsert({ id: res.data.user.id, role: "merchant", full_name: String(fd.get("owner_name")), phone: rawPh, upi_id: upi, is_verified: false, is_online: false });
        await sb.from("merchants").upsert({
          id: res.data.user.id,
          owner_name: String(fd.get("owner_name")),
          phone: rawPh,
          email,
          country: String(fd.get("country") || "India"),
          state: String(fd.get("state")),
          district: String(fd.get("district")),
          city_village: String(fd.get("city_village")),
          pin_code: String(fd.get("pin_code")),
          shop_name: String(fd.get("shop_name")),
          service_type: String(fd.get("service_type")),
          shop_lat: Number(fd.get("shop_lat")) || 28.3588,
          shop_lng: Number(fd.get("shop_lng")) || 76.9372,
          shop_image_url: state.suImg || null,
          gstin: String(fd.get("gstin") || "") || null,
          fssai_fci_cert: String(fd.get("fssai") || "") || null,
          upi_id: upi,
          is_approved: false,
          is_online: false,
        });
      }
      if (state.user) await loadMerchantData(state.user.id);
    } catch (err: any) {
      const el = document.getElementById("auth-err");
      if (el) { el.textContent = err?.message || "Failed"; el.classList.remove("hidden"); }
    } finally {
      state.authBusy = false;
      render();
    }
  });
  document.getElementById("btn-monline")?.addEventListener("click", async () => {
    if (!state.merchant) return;
    unlockRingtoneAudio();
    const next = !state.merchant.is_online;
    const { data } = await sb.from("merchants").update({ is_online: next }).eq("id", state.merchant.id).select("*").single();
    if (data) state.merchant = data;
    if (next) playOnlineTapTone();
    else stopIncomingBellRingtone();
    render();
  });
  document.getElementById("cat-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.merchant) return;
    const fd = new FormData(e.target as HTMLFormElement);
    await sb.from("merchant_items").insert({
      merchant_id: state.merchant.id,
      service_type: state.merchant.service_type,
      name: String(fd.get("name")),
      price: Number(fd.get("price")) || 0,
      unit: String(fd.get("unit") || "1 pc"),
      image_url: state.itemImg || null,
      is_published: true,
    });
    state.itemImg = "";
    toast("Item published!");
    await loadMerchantData(state.merchant.id);
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-tog]").forEach((b) => {
    b.onclick = async () => {
      const it = state.items.find((x) => x.id === b.dataset.tog);
      if (!it || !state.merchant) return;
      await sb.from("merchant_items").update({ is_published: !it.is_published }).eq("id", it.id);
      await loadMerchantData(state.merchant.id);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => {
    b.onclick = async () => {
      if (!state.merchant) return;
      await sb.from("merchant_items").delete().eq("id", b.dataset.del || "");
      await loadMerchantData(state.merchant.id);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-oacc]").forEach((b) => {
    b.onclick = async () => {
      stopIncomingBellRingtone();
      await sb.from("commerce_orders").update({ status: "merchant_accepted" }).eq("id", b.dataset.oacc || "");
      if (state.merchant) await loadMerchantData(state.merchant.id);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-orej]").forEach((b) => {
    b.onclick = async () => {
      stopIncomingBellRingtone();
      await sb.from("commerce_orders").update({ status: "cancelled" }).eq("id", b.dataset.orej || "");
      if (state.merchant) await loadMerchantData(state.merchant.id);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-oready]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("commerce_orders").update({ status: "ready_for_pickup" }).eq("id", b.dataset.oready || "");
      toast("Broadcasted to nearby Riders!");
      if (state.merchant) await loadMerchantData(state.merchant.id);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-paid]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("commerce_orders").update({ status: "completed", delivery_fee_paid: true }).eq("id", b.dataset.paid || "");
      toast("Delivery payment confirmed! Radar unlocked.");
      if (state.merchant) await loadMerchantData(state.merchant.id);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-settle]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("commerce_orders").update({ rider_settlement_status: "settled" }).eq("id", b.dataset.settle || "");
      toast("Cash settled!");
      if (state.merchant) await loadMerchantData(state.merchant.id);
      render();
    };
  });
}

async function boot() {
  applyTheme();
  void initNative();
  void checkAppUpdate();
  const s = await sb.auth.getSession();
  state.user = s.data.session?.user ?? null;
  if (state.user) {
    await loadMerchantData(state.user.id);
    if (state.merchant) {
      state.ch = sb
        .channel(`m-rt-${state.merchant.id}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "commerce_orders", filter: `merchant_id=eq.${state.merchant.id}` }, async (pl) => {
          if (pl.eventType === "INSERT" && (pl.new as any).status === "placed") {
            startIncomingBellRingtone(15000);
            void notifyNative("New Shop Order!", `₹${(pl.new as any).items_total} order received`);
          }
          await loadMerchantData(state.merchant.id);
          render();
        })
        .subscribe();
      state.poll = window.setInterval(async () => {
        if (state.merchant) {
          await loadMerchantData(state.merchant.id);
          render();
        }
      }, 4500);
    }
  }
  render();
}

void boot();
