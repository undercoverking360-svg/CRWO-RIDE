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
const CONFIG = {
  SUPABASE_URL: "https://fkwncejhcahnqfmvbban.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_ougFJF3b3r8NXwn3b53LxQ_jcjZwPpW",
};

const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "crwo_admin_auth_v1" },
});

type MainTab = "ride_parcel" | "food" | "kirana" | "care" | "others";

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
  rides: [] as any[],
  parcels: [] as any[],
  custCount: 0,
  rateCards: [] as any[],
  parcelRateCards: [] as any[],
  riderQ: "",
  riderStatus: "all",
  rpSub: "kyc" as "kyc" | "riders" | "rates" | "orders" | "queries",
  // Food
  foodSettings: { floating_cash_limit: 500, pickup_per_km: 5, drop_per_km: 10, cod_deadline_days: 3 } as any,
  foodMerchants: [] as any[],
  foodProfMap: {} as Record<string, any>,
  foodOrders: [] as any[],
  foodAutoscan: [] as any[],
  foodSub: "overview" as "overview" | "billing" | "orders" | "autoscan" | "payout" | "queries",
  foodScanQ: "",
  foodScanFilter: "all",
  // Kirana
  groSettings: { pickup_per_km: 5, drop_per_km: 10, base_delivery_fee: 15, min_delivery_fee: 25, floating_cash_limit: 500, cod_deadline_days: 3, max_radius_km: 10 } as any,
  groMerchants: [] as any[],
  groProfMap: {} as Record<string, any>,
  groOrders: [] as any[],
  groAutoscan: [] as any[],
  groSub: "overview" as "overview" | "billing" | "orders" | "autoscan" | "payout" | "queries",
  groScanQ: "",
  groScanFilter: "all",
  // Others
  appConfigs: [] as any[],
  payments: [] as any[],
  payFilter: "all",
  queries: [] as any[],
  tickers: [] as any[],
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
  payAmt: "",
  payUtr: "",
  payCo: "CRWO",
  payFile: null as File | null,
  payBusy: false,
  // Modals
  docModal: null as { title: string; url: string } | null,
  replyId: "",
  replyText: "",
  lastSync: 0,
  toastMsg: "",
  toastTimer: 0 as any,
};

let rtCh: RealtimeChannel | null = null;

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c)
  );
}
function fmtDT(iso?: string | null): string {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); }
  catch { return String(iso); }
}
function toast(msg: string) {
  st.toastMsg = msg;
  if (st.toastTimer) clearTimeout(st.toastTimer);
  const el = document.getElementById("adm-toast");
  if (el) { el.textContent = msg; el.classList.remove("hidden"); }
  else render();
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

async function loadAllData() {
  if (!st.profile || st.profile.role !== "admin") return;
  try {
    const [rOwners, rCust, rKyc, rRides, rParcels, rMsgs, rPays, rApps, rTick, rFs, rGs, rFm, rGm, rFo, rGo, rFScan, rGScan, rRate, rPRate, rSReps, rCSet, rCTk] = await Promise.all([
      sb.from("profiles").select("*").eq("role", "rider").order("created_at", { ascending: false }),
      sb.from("profiles").select("id", { count: "exact", head: true }).eq("role", "customer"),
      sb.from("rider_kyc").select("*").order("submitted_at", { ascending: false }),
      sb.from("rides").select("*").order("created_at", { ascending: false }).limit(80),
      sb.from("parcel_orders").select("*").order("created_at", { ascending: false }).limit(80),
      sb.from("support_messages").select("*").order("created_at", { ascending: false }).limit(120),
      sb.from("payment_history").select("*").order("paid_at", { ascending: false }).limit(120),
      sb.from("app_config").select("*").order("app_key", { ascending: true }),
      sb.from("ticker_messages").select("*").order("sort_order", { ascending: true }),
      sb.from("food_settings").select("*").eq("id", "default").maybeSingle(),
      sb.from("grocery_settings").select("*").eq("id", "default").maybeSingle(),
      sb.from("merchants").select("*").neq("service_type", "grocery").order("shop_name", { ascending: true }),
      sb.from("merchants").select("*").eq("service_type", "grocery").order("shop_name", { ascending: true }),
      sb.from("commerce_orders").select("*").eq("order_type", "food").order("created_at", { ascending: false }).limit(100),
      sb.from("commerce_orders").select("*").eq("order_type", "grocery").order("created_at", { ascending: false }).limit(100),
      sb.rpc("admin_get_food_cod_autoscan", { p_merchant_id: null, p_rider_id: null }),
      sb.rpc("admin_get_grocery_cod_autoscan", { p_merchant_id: null, p_rider_id: null }),
      sb.from("fare_settings").select("*").order("vehicle_type", { ascending: true }),
      sb.from("parcel_rate_cards").select("*").order("vehicle_type", { ascending: true }),
      sb.from("support_representatives").select("*").order("floating_tickets", { ascending: false }),
      sb.from("support_settlements").select("*").order("created_at", { ascending: false }).limit(120),
      sb.from("live_support_tickets").select("*").eq("status", "closed").order("closed_at", { ascending: false }).limit(300),
    ]);
    st.owners = rOwners.data || [];
    st.custCount = rCust.count || 0;
    st.kycs = rKyc.data || [];
    st.rides = rRides.data || [];
    st.parcels = rParcels.data || [];
    st.queries = rMsgs.data || [];
    st.payments = rPays.data || [];
    st.appConfigs = rApps.data || [];
    st.tickers = rTick.data || [];
    if (rFs.data) st.foodSettings = rFs.data;
    if (rGs.data) st.groSettings = rGs.data;
    st.foodMerchants = rFm.data || [];
    st.groMerchants = rGm.data || [];
    st.foodOrders = rFo.data || [];
    st.groOrders = rGo.data || [];
    st.foodAutoscan = (!rFScan.error && Array.isArray(rFScan.data)) ? rFScan.data : [];
    st.groAutoscan = (!rGScan.error && Array.isArray(rGScan.data)) ? rGScan.data : [];
    st.rateCards = rRate.data || [];
    st.parcelRateCards = rPRate.data || [];
    st.supportReps = rSReps?.data || [];
    st.careSettlements = rCSet?.data || [];
    st.careTickets = rCTk?.data || [];
    if (!st.cwRepId && st.supportReps[0]) st.cwRepId = st.supportReps[0].id;
    const allMids = Array.from(new Set([...st.foodMerchants, ...st.groMerchants].map((m) => m.id)));
    if (allMids.length > 0) {
      const mp = await sb.from("profiles").select("id,billing_enabled,plan_type,maintenance_due_balance,subscription_expires_at").in("id", allMids);
      st.foodProfMap = {}; st.groProfMap = {};
      (mp.data || []).forEach((p: any) => { st.foodProfMap[p.id] = p; st.groProfMap[p.id] = p; });
    }
    st.lastSync = Date.now();
  } catch (e: any) {
    toast(e?.message || "Sync warning");
  }
}

function ensureRealtime() {
  if (!st.profile || st.profile.role !== "admin" || rtCh) return;
  rtCh = sb.channel("crwo-admin-apk-rt")
    .on("postgres_changes", { event: "*", schema: "public", table: "commerce_orders" }, () => { void loadAllData().then(render); })
    .on("postgres_changes", { event: "*", schema: "public", table: "rider_kyc" }, () => { void loadAllData().then(render); })
    .on("postgres_changes", { event: "*", schema: "public", table: "support_messages" }, () => { void loadAllData().then(render); })
    .on("postgres_changes", { event: "*", schema: "public", table: "merchants" }, () => { void loadAllData().then(render); })
    .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => { void loadAllData().then(render); })
    .on("postgres_changes", { event: "*", schema: "public", table: "support_representatives" }, () => { void loadAllData().then(render); })
    .subscribe();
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
    return `<div class="rounded-2xl border ${open ? "border-amber-500/45" : "border-emerald-500/30"} bg-slate-900 p-3.5 space-y-2 text-xs">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${open ? "bg-amber-400/20 text-amber-300" : "bg-emerald-500/20 text-emerald-300"}">${esc(q.status || "open")}</span>
            ${q.order_code ? `<span class="font-mono font-black ${accent}">${esc(q.order_code)}</span>` : ""}
            ${Number(q.reopen_count || 0) > 0 ? `<span class="rounded-full bg-red-500/20 px-2 py-0.5 text-[9px] font-black text-red-300">REOPENED ×${q.reopen_count}</span>` : ""}
          </div>
          <p class="mt-1 font-bold text-white">${esc(q.topic || q.reason || "Query")}</p>
          <p class="text-[10px] text-slate-400">${esc(q.name || "User")}${q.customer_phone ? ` · ${esc(q.customer_phone)}` : ""} · ${esc(fmtDT(q.created_at))}</p>
        </div>
      </div>
      ${q.restaurant_name || q.rider_name ? `<div class="grid grid-cols-2 gap-1.5 text-[10px]">
        ${q.restaurant_name ? `<div class="rounded-xl bg-slate-950 p-2"><p class="text-slate-500 uppercase font-bold">Store / Rest.</p><p class="font-bold text-white truncate">${esc(q.restaurant_name)}</p>${q.restaurant_phone ? `<a href="tel:${esc(q.restaurant_phone)}" class="text-sky-400">${esc(q.restaurant_phone)}</a>` : ""}</div>` : ""}
        ${q.rider_name ? `<div class="rounded-xl bg-slate-950 p-2"><p class="text-slate-500 uppercase font-bold">Rider</p><p class="font-bold text-white truncate">${esc(q.rider_name)}</p>${q.rider_phone ? `<a href="tel:${esc(q.rider_phone)}" class="text-sky-400">${esc(q.rider_phone)}</a>` : ""}</div>` : ""}
      </div>` : ""}
      <p class="rounded-xl bg-slate-950 p-2.5 text-slate-200">${esc(q.message)}</p>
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
  const onlineRiders = st.owners.filter((o) => o.is_online).length;
  const openQ = st.queries.filter((q) => (q.category === "ride" || q.category === "parcel") && q.status !== "replied" && q.status !== "closed");
  const kpis = `<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
    <div class="rounded-2xl border border-emerald-500/35 bg-slate-900 p-3"><p class="text-[9px] font-bold uppercase text-emerald-300">Online Riders</p><p class="font-mono text-2xl font-black text-emerald-400">${onlineRiders}</p><p class="text-[10px] text-slate-400">${st.owners.length} total</p></div>
    <div class="rounded-2xl border border-amber-500/35 bg-slate-900 p-3"><p class="text-[9px] font-bold uppercase text-amber-300">Pending KYC</p><p class="font-mono text-2xl font-black text-amber-400">${pendKyc.length}</p><p class="text-[10px] text-slate-400">${st.custCount} customers</p></div>
    <div class="rounded-2xl border border-sky-500/35 bg-slate-900 p-3"><p class="text-[9px] font-bold uppercase text-sky-300">Rides / Parcels</p><p class="font-mono text-2xl font-black text-sky-400">${st.rides.length}/${st.parcels.length}</p><p class="text-[10px] text-slate-400">Recent records</p></div>
    <div class="rounded-2xl border border-red-500/35 bg-slate-900 p-3"><p class="text-[9px] font-bold uppercase text-red-300">Open Queries</p><p class="font-mono text-2xl font-black text-red-400">${openQ.length}</p><p class="text-[10px] text-slate-400">Ride &amp; Parcel</p></div>
  </div>`;

  const pills = renderSubPills([
    ["kyc", "KYC Approvals", pendKyc.length],
    ["riders", "Riders", st.owners.length],
    ["rates", "Rate Cards"],
    ["orders", "Rides & Parcels", st.rides.length + st.parcels.length],
    ["queries", "Queries", openQ.length],
  ], st.rpSub, "rpsub", "bg-emerald-500 text-slate-950 shadow");

  let body = "";
  if (st.rpSub === "kyc") {
    body = pendKyc.length === 0
      ? `<div class="rounded-2xl border border-dashed border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">✓ All rider KYC applications reviewed.</div>`
      : pendKyc.map((k) => {
          const own = st.owners.find((o) => o.id === k.rider_id) || {};
          const docs = [
            ["Aadhaar F", k.aadhaar_front_path], ["Aadhaar B", k.aadhaar_back_path],
            ["PAN F", k.pan_front_path], ["RC F", k.rc_front_path],
            ["DL", k.dl_doc_path], ["Selfie", k.selfie_path],
          ].filter((d) => Boolean(d[1]));
          return `<div class="rounded-2xl border border-amber-500/40 bg-slate-900 p-4 space-y-2.5 text-xs">
            <div class="flex items-start justify-between gap-2">
              <div><p class="text-sm font-black text-white">${esc(own.full_name || "Captain")}</p><p class="text-[11px] text-slate-400">${esc(own.phone || "—")} · ${esc(String(own.vehicle_type || "").toUpperCase())} ${esc(own.vehicle_number || "")}</p></div>
              <span class="rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[9px] font-black text-amber-300">PENDING</span>
            </div>
            <div class="flex flex-wrap gap-1.5">${docs.map(([lbl, path]) => `<button type="button" data-kdoc="${esc(path)}" data-doctitle="${esc(lbl)}" class="rounded-lg bg-sky-500/15 border border-sky-500/35 px-2.5 py-1 text-[10px] font-bold text-sky-300">${lbl}</button>`).join("")}</div>
            <div class="grid grid-cols-2 gap-2">
              <button type="button" data-krej="${esc(k.id)}" class="rounded-xl border border-red-500/45 bg-red-950/35 py-2 font-black text-red-300">Reject</button>
              <button type="button" data-kapp="${esc(k.rider_id)}" data-kycid="${esc(k.id)}" class="rounded-xl bg-emerald-500 py-2 font-black text-slate-950">Approve KYC</button>
            </div>
          </div>`;
        }).join("");
  } else if (st.rpSub === "riders") {
    const q = st.riderQ.trim().toLowerCase();
    const list = st.owners.filter((o) => {
      if (st.riderStatus === "active" && !o.is_verified) return false;
      if (st.riderStatus === "inactive" && o.is_verified) return false;
      if (!q) return true;
      return `${o.full_name || ""} ${o.phone || ""} ${o.crwo_id || ""} ${o.vehicle_number || ""}`.toLowerCase().includes(q);
    });
    body = `<div class="flex gap-2"><input id="adm-rq" value="${esc(st.riderQ)}" placeholder="Search name, phone, CRWO ID..." class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"/><select id="adm-rs" class="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white"><option value="all"${st.riderStatus === "all" ? " selected" : ""}>All</option><option value="active"${st.riderStatus === "active" ? " selected" : ""}>Active</option><option value="inactive"${st.riderStatus === "inactive" ? " selected" : ""}>Blocked</option></select></div>` +
      list.map((o) => `<div class="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-2 text-xs">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            ${o.avatar_url ? `<img src="${esc(o.avatar_url)}" class="h-11 w-11 shrink-0 rounded-xl object-cover"/>` : `<div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 font-black text-emerald-300">${esc(String(o.full_name || "R").slice(0, 2).toUpperCase())}</div>`}
            <div class="min-w-0">
              <p class="truncate font-black text-white">${esc(o.full_name)} ${o.is_online ? `<span class="text-emerald-400">●</span>` : ""}</p>
              <p class="truncate text-[10px] text-slate-400">${esc(o.phone || "—")} · ${esc(o.crwo_id || o.vehicle_number || "—")}</p>
              <p class="text-[10px] text-emerald-300">${o.plan_type === "subscription_99" ? "₹99/mo" : "2%"} · Due ₹${Number(o.maintenance_due_balance || 0).toFixed(0)}</p>
            </div>
          </div>
          <span class="shrink-0 rounded-full px-2 py-0.5 text-[9px] font-black ${o.is_verified ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"}">${o.is_verified ? "ACTIVE" : "BLOCKED"}</span>
        </div>
        <div class="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-2">
          <label class="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[10px] font-bold"><input type="checkbox" data-togbill="${esc(o.id)}" ${o.billing_enabled ? "checked" : ""} class="accent-emerald-500"/>Show User</label>
          <button type="button" data-togown="${esc(o.id)}" data-cur="${o.is_verified ? "1" : "0"}" class="ml-auto rounded-xl px-3 py-1.5 text-[10px] font-black ${o.is_verified ? "bg-red-500/15 text-red-300 border border-red-500/35" : "bg-emerald-500 text-slate-950"}">${o.is_verified ? "Block" : "Approve"}</button>
        </div>
      </div>`).join("");
  } else if (st.rpSub === "rates") {
    body = `<div class="space-y-3"><h3 class="text-xs font-black uppercase text-emerald-300">Ride Fare Cards</h3>${
      st.rateCards.map((rc) => `<form data-rfsave="${esc(rc.vehicle_type)}" class="rounded-2xl border border-slate-800 bg-slate-900 p-3 space-y-2 text-xs">
        <p class="font-black uppercase text-white">${esc(rc.vehicle_type)}</p>
        <div class="grid grid-cols-3 gap-2">
          <label><span class="text-[9px] text-slate-400">Base ₹</span><input name="base" type="number" value="${esc(rc.base_fare)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-white"/></label>
          <label><span class="text-[9px] text-slate-400">₹/km</span><input name="perkm" type="number" step="0.5" value="${esc(rc.per_km_rate)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-white"/></label>
          <label><span class="text-[9px] text-slate-400">Min ₹</span><input name="minf" type="number" value="${esc(rc.min_fare)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-white"/></label>
        </div>
        <button type="submit" class="w-full rounded-xl bg-emerald-500 py-2 font-black text-slate-950">Update ${esc(rc.vehicle_type)}</button>
      </form>`).join("")
    }<h3 class="text-xs font-black uppercase text-amber-300 pt-2">Parcel Rate Cards</h3>${
      st.parcelRateCards.map((rc) => `<form data-pfsave="${esc(rc.vehicle_type)}" class="rounded-2xl border border-amber-500/30 bg-slate-900 p-3 space-y-2 text-xs">
        <p class="font-black uppercase text-amber-300">${esc(rc.vehicle_type)}</p>
        <div class="grid grid-cols-3 gap-2">
          <label><span class="text-[9px] text-slate-400">Base ₹</span><input name="base" type="number" value="${esc(rc.base_fare)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-white"/></label>
          <label><span class="text-[9px] text-slate-400">₹/km</span><input name="perkm" type="number" step="0.5" value="${esc(rc.per_km_rate)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-white"/></label>
          <label><span class="text-[9px] text-slate-400">₹/kg</span><input name="perkg" type="number" step="0.5" value="${esc(rc.per_kg_rate || 0)}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-white"/></label>
        </div>
        <button type="submit" class="w-full rounded-xl bg-amber-400 py-2 font-black text-slate-950">Update Parcel ${esc(rc.vehicle_type)}</button>
      </form>`).join("")
    }</div>`;
  } else if (st.rpSub === "orders") {
    const merged = [
      ...st.rides.map((r) => ({ ...r, _t: "RIDE" })),
      ...st.parcels.map((p) => ({ ...p, _t: "PARCEL" })),
    ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 60);
    body = merged.map((o) => `<div class="rounded-2xl border border-slate-800 bg-slate-900 p-3 text-xs space-y-1">
      <div class="flex justify-between"><span class="rounded-full px-2 py-0.5 text-[9px] font-black ${o._t === "PARCEL" ? "bg-amber-400/20 text-amber-300" : "bg-emerald-500/20 text-emerald-300"}">${o._t} · ${esc(String(o.status || "").toUpperCase())}</span><b class="font-mono text-emerald-400">₹${Number(o.fare_amount || 0).toFixed(0)}</b></div>
      <p class="truncate text-slate-400">● ${esc(o.pickup_address || "")}</p>
      <p class="truncate text-white">● ${esc(o.drop_address || "")}</p>
      <p class="text-[10px] text-slate-500">${esc(fmtDT(o.created_at))} · ${Number(o.distance_km || 0).toFixed(1)} km</p>
    </div>`).join("") || `<p class="py-8 text-center text-xs text-slate-500">No rides or parcels yet.</p>`;
  } else {
    body = renderQueryCards(st.queries.filter((q) => q.category === "ride" || q.category === "parcel"), "text-emerald-300");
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

  const qList = st.queries.filter((q) => (isG ? q.category === "grocery" : q.category === "food"));
  const kpis = `<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
    <div class="rounded-2xl border ${border} bg-slate-900 p-3"><p class="text-[9px] font-bold uppercase ${accent}">Unpaid Float</p><p class="font-mono text-2xl font-black text-white">₹${totalOut.toFixed(0)}</p><p class="text-[10px] text-slate-400">${unpaid} unpaid COD</p></div>
    <div class="rounded-2xl border border-orange-500/35 bg-orange-950/20 p-3"><p class="text-[9px] font-bold uppercase text-orange-300">3+ Days</p><p class="font-mono text-2xl font-black text-orange-400">${ov3}</p><p class="text-[10px] text-slate-400">COD block</p></div>
    <div class="rounded-2xl border border-red-500/45 bg-red-950/25 p-3"><p class="text-[9px] font-bold uppercase text-red-300">6+ Days</p><p class="font-mono text-2xl font-black text-red-400">${ov6}</p><p class="text-[10px] text-slate-400">ID block</p></div>
    <div class="rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-3"><p class="text-[9px] font-bold uppercase text-emerald-300">Settled</p><p class="font-mono text-2xl font-black text-emerald-400">${paid}</p><p class="text-[10px] text-slate-400">${merchants.length} ${isG ? "stores" : "rests"}</p></div>
  </div>`;

  const pills = renderSubPills([
    ["overview", "Rules & Stores", merchants.length],
    ["billing", "Sub / Billing", vis],
    ["orders", "Orders", orders.length],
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
      merchants.map((m) => `<div class="rounded-2xl border ${border} bg-slate-900 p-3.5 text-xs space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            ${m.shop_image_url ? `<img src="${esc(m.shop_image_url)}" class="h-11 w-11 shrink-0 rounded-xl object-cover"/>` : `<div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-lg">${isG ? "🛒" : "🍔"}</div>`}
            <div class="min-w-0">
              <p class="truncate font-black text-white">${esc(m.shop_name)} <span class="${m.is_online ? "text-emerald-400" : "text-slate-500"}">●</span></p>
              <p class="truncate text-[10px] text-slate-400">${esc(m.owner_name || "")} · ${esc(m.phone || "")}</p>
              <p class="truncate text-[10px] ${accent}">UPI: ${esc(m.upi_id || "—")} · COD Due ₹${Math.max(0, dueByMerc[m.id] || 0).toFixed(0)}</p>
            </div>
          </div>
          <button type="button" data-mappr="${esc(m.id)}" data-mcur="${m.is_approved ? "1" : "0"}" data-mkind="${kind}" class="shrink-0 rounded-xl px-3 py-1.5 text-[10px] font-black ${m.is_approved ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-500 text-slate-950"}">${m.is_approved ? "Approved ✓" : "Approve"}</button>
        </div>
      </div>`).join("") || `<p class="py-6 text-center text-xs text-slate-500">No ${label.toLowerCase()} partners yet.</p>`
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
      return `<div class="rounded-2xl border ${border} bg-slate-900 p-3.5 space-y-2 text-xs">
        <div class="flex justify-between gap-2"><p class="font-black text-white truncate">${esc(m.shop_name)}</p><span class="shrink-0 text-[10px] font-bold text-amber-300">Due ₹${due.toFixed(0)}</span></div>
        <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
          <label class="inline-flex items-center gap-1.5 rounded-lg border ${pr.billing_enabled ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200" : "border-slate-700 bg-slate-950 text-slate-300"} px-2.5 py-1.5 font-bold"><input type="checkbox" data-mshow="${esc(m.id)}" ${pr.billing_enabled ? "checked" : ""} class="accent-emerald-500"/>${pr.billing_enabled ? "Show User ON" : "Show User OFF"}</label>
          <select data-mplan="${esc(m.id)}" class="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-bold text-white"><option value="commission_2pct"${pt !== "subscription_99" ? " selected" : ""}>2% Plan</option><option value="subscription_99"${pt === "subscription_99" ? " selected" : ""}>₹99/mo Sub</option></select>
          <button type="button" data-msub30="${esc(m.id)}" class="rounded-lg bg-sky-500/20 px-2.5 py-1.5 font-black text-sky-300">+30d Sub</button>
          ${due > 0 ? `<button type="button" data-mclrdue="${esc(m.id)}" class="rounded-lg bg-amber-400/20 px-2.5 py-1.5 font-black text-amber-300">Reset ₹0</button>` : ""}
        </div>
      </div>`;
    }).join("");
  } else if (sub === "orders") {
    body = orders.slice(0, 60).map((o) => {
      const m = merchants.find((x) => x.id === o.merchant_id) || {};
      const code = o.order_code || ((isG ? "CRWO" : "CF") + String(o.id || "").slice(0, 6).toUpperCase());
      return `<div class="rounded-2xl border border-slate-800 bg-slate-900 p-3 text-xs space-y-1">
        <div class="flex justify-between gap-2"><span class="font-mono font-black ${accent}">${esc(code)}</span><span class="rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${o.status === "cancelled" ? "bg-red-500/20 text-red-300" : o.status === "delivered" ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-400/20 text-amber-300"}">${esc(String(o.status).replace(/_/g, " "))}</span></div>
        <p class="font-bold text-white truncate">${esc(m.shop_name || label)} · ₹${Number(o.total_amount || 0).toFixed(0)} · ${esc(String(o.payment_mode || "cod").toUpperCase())}</p>
        <p class="text-[10px] text-slate-400">${esc(fmtDT(o.created_at))} · Drop OTP: <b class="text-white">${esc(o.drop_otp || "—")}</b>${o.cancel_reason ? ` · ${esc(o.cancel_reason)}` : ""}</p>
      </div>`;
    }).join("") || `<p class="py-8 text-center text-xs text-slate-500">No ${label.toLowerCase()} orders yet.</p>`;
  } else if (sub === "autoscan") {
    const sq = (isG ? st.groScanQ : st.foodScanQ).trim().toLowerCase();
    const sf = isG ? st.groScanFilter : st.foodScanFilter;
    const rows = scan.filter((r: any) => {
      if (sf === "unpaid" && r.payment_status !== "unpaid") return false;
      if (sf === "paid" && r.payment_status !== "paid") return false;
      if (sf === "ov3" && (r.payment_status !== "unpaid" || Number(r.passed_days || 0) < 3)) return false;
      if (sf === "ov6" && (r.payment_status !== "unpaid" || Number(r.passed_days || 0) < 6)) return false;
      if (!sq) return true;
      return `${r.order_code || ""} ${r.rider_name || ""} ${r.merchant_name || ""}`.toLowerCase().includes(sq);
    });
    body = `<input id="${pfx}-sq" value="${esc(sq)}" placeholder="Scan Order ID, rider, or ${label.toLowerCase()}..." class="w-full rounded-xl border ${border} bg-slate-900 px-3 py-2 text-xs text-white"/>` +
      renderSubPills([["all","All"],["unpaid","Unpaid"],["paid","Paid"],["ov3","3d+"],["ov6","6d+"]], sf, `${pfx}sf`, "bg-sky-400 text-slate-950") +
      rows.slice(0, 60).map((r: any) => {
        const isU = r.payment_status === "unpaid" && Number(r.remaining_due || 0) > 0;
        return `<div class="rounded-2xl border ${isU ? "border-red-500/45 bg-red-950/15" : "border-emerald-500/35 bg-slate-900"} p-3 text-xs space-y-1.5">
          <div class="flex justify-between gap-2"><span class="font-mono font-black ${accent}">${esc(r.order_code || String(r.order_id).slice(0, 8))}</span><span class="rounded-full px-2 py-0.5 text-[9px] font-black ${isU ? "bg-red-600 text-white" : "bg-emerald-500/20 text-emerald-300"}">${isU ? `UNPAID · ${r.passed_days || 0}d` : "PAID ✓"}</span></div>
          <p class="font-bold text-white">${esc(r.merchant_name)} · Rider: ${esc(r.rider_name)}</p>
          <p class="text-[11px] text-slate-300">Net COD: <b class="text-white">₹${Number(r.cod_net_amount || 0).toFixed(0)}</b> · Rem: <b class="${isU ? "text-red-300" : "text-emerald-400"}">₹${Number(r.remaining_due || 0).toFixed(0)}</b></p>
          ${isU ? `<button type="button" data-scanclear="${esc(r.order_id)}" data-scancode="${esc(r.order_code || "")}" class="w-full rounded-xl bg-emerald-500 py-2 text-[11px] font-black text-slate-950">Mark Paid (Company Clear)</button>` : ""}
        </div>`;
      }).join("");
  } else if (sub === "payout") {
    body = `<form id="adm-copay-form" data-kind="${kind}" class="rounded-2xl border border-emerald-500/45 bg-slate-900 p-4 space-y-2.5 text-xs">
      <h3 class="text-sm font-black text-emerald-300">Weekly Company → ${label} Payout</h3>
      <select id="apay-merc" required class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"><option value="">Select ${label} Partner *</option>${merchants.map((m) => `<option value="${esc(m.id)}"${st.payMercId === m.id ? " selected" : ""}>${esc(m.shop_name)} (Due ₹${Math.max(0, dueByMerc[m.id] || 0).toFixed(0)})</option>`).join("")}</select>
      <input id="apay-amt" type="number" min="1" step="0.01" required value="${esc(st.payAmt)}" placeholder="Paid Amount (₹) *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-white"/>
      <input id="apay-utr" required maxlength="12" value="${esc(st.payUtr)}" placeholder="12-digit UTR Number *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-white"/>
      <label class="flex cursor-pointer items-center justify-between rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2.5 text-[11px] font-bold text-sky-300"><span class="truncate">${st.payFile ? `✓ ${esc(st.payFile.name)}` : "Upload UPI Screenshot"}</span><input id="apay-file" type="file" accept="image/*" class="hidden"/></label>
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
  const genQ = st.queries.filter((q) => !["ride", "parcel", "food", "grocery"].includes(q.category || ""));
  const pays = st.payments.filter((p) => st.payFilter === "all" || p.purpose === st.payFilter);
  const totalPay = pays.reduce((s, p) => s + Number(p.amount_inr || 0), 0);
  return `<div class="space-y-4 text-xs">
    <section class="rounded-2xl border border-emerald-500/35 bg-slate-900 p-4 space-y-2.5">
      <h3 class="text-xs font-black uppercase text-emerald-300">📱 Live APK &amp; OTA Versions</h3>
      ${st.appConfigs.map((a) => `<div class="flex items-center justify-between gap-2 rounded-xl bg-slate-950 px-3 py-2.5">
        <div class="min-w-0"><p class="font-black uppercase text-white">${esc(a.app_key)}</p><p class="text-[10px] text-slate-400">v${esc(a.latest_version)} · ${esc(String(a.update_type || "ota").toUpperCase())} · ${esc(a.apk_size_mb || "—")} MB</p></div>
        ${a.apk_url ? `<a href="${esc(a.apk_url)}" target="_blank" rel="noopener" class="shrink-0 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-[10px] font-black text-emerald-300">APK ↗</a>` : ""}
      </div>`).join("") || `<p class="text-slate-500">No app configs loaded.</p>`}
    </section>

    <section class="rounded-2xl border border-sky-500/35 bg-slate-900 p-4 space-y-2.5">
      <div class="flex justify-between items-center"><h3 class="text-xs font-black uppercase text-sky-300">💳 Verified Online Payments (₹${totalPay.toFixed(0)})</h3></div>
      ${renderSubPills([["all","All"],["donation","Donate"],["subscription_99","Sub ₹99"],["commission_clearance","2%"],["food_floating_cash","Float"]], st.payFilter, "pfilt", "bg-sky-400 text-slate-950")}
      <div class="max-h-60 overflow-y-auto space-y-1.5">${pays.slice(0, 40).map((p) => `<div class="flex justify-between gap-2 rounded-xl bg-slate-950 px-3 py-2"><div class="min-w-0"><p class="truncate font-bold text-white">${esc(p.display_label || p.purpose)}</p><p class="text-[10px] text-slate-400">${esc(fmtDT(p.paid_at))}</p></div><b class="shrink-0 font-mono text-emerald-400">₹${Number(p.amount_inr || 0).toFixed(0)}</b></div>`).join("") || `<p class="py-4 text-center text-slate-500">No payments.</p>`}</div>
    </section>

    <section class="rounded-2xl border border-amber-500/35 bg-slate-900 p-4 space-y-2.5">
      <h3 class="text-xs font-black uppercase text-amber-300">📢 Notice Ticker Messages (${st.tickers.length})</h3>
      ${st.tickers.map((t) => `<div class="flex items-center justify-between gap-2 rounded-xl bg-slate-950 px-3 py-2"><p class="min-w-0 flex-1 truncate text-slate-200">${esc(t.message_en || t.message)}</p><button type="button" data-tkdel="${esc(t.id)}" class="text-red-400 font-bold text-[10px]">Del</button></div>`).join("")}
      <form id="adm-tk-add" class="flex gap-1.5"><input id="adm-tk-txt" required placeholder="Add ticker notice..." class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/><button type="submit" class="rounded-xl bg-amber-400 px-3 font-black text-slate-950">Add</button></form>
    </section>

    <section class="space-y-2">
      <h3 class="text-xs font-black uppercase text-slate-300">General Support Queries (${genQ.length})</h3>
      ${renderQueryCards(genQ, "text-sky-300")}
    </section>

    
    <section class="rounded-2xl border border-cyan-500/40 bg-slate-900 p-4 space-y-2.5">
      <h3 class="text-xs font-black uppercase text-cyan-300">🎧 Live Care Representatives (${st.supportReps.length})</h3>
      ${st.supportReps.map((rep) => {
        const ft = Number(rep.floating_tickets || 0);
        return `<div class="rounded-xl bg-slate-950 p-3 space-y-1.5">
          <div class="flex justify-between gap-2"><p class="truncate font-black text-white">${esc(rep.full_name)} ${rep.is_online ? '<span class="text-emerald-400">●</span>' : ''}</p><span class="text-amber-300 font-bold">★ ${Number(rep.rating_avg || 5).toFixed(1)}</span></div>
          <p class="text-[10px] text-slate-400">${esc(rep.phone)} · ${esc(rep.city || "")} · Earned ₹${Number(rep.earnings_total || 0).toFixed(0)}</p>
          <div class="flex items-center justify-between gap-2"><span class="font-bold ${ft >= 100 ? 'text-emerald-400' : 'text-red-400'}">Floating: ${ft} / 100</span><button type="button" data-admrep-settle="${esc(rep.id)}" class="rounded-lg bg-emerald-500 px-3 py-1 text-[10px] font-black text-slate-950">Settle &amp; Reset 0</button></div>
        </div>`;
      }).join("") || '<p class="text-slate-500">No support reps yet.</p>'}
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

  const lastT = st.lastSync ? new Date(st.lastSync).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—";
  const pendKyc = st.kycs.filter((k) => k.kyc_status === "pending").length;
  const pendCare = st.supportReps.filter((r) => !r.is_approved && !r.is_blocked).length;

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
            ["food", "🍔", "Food", 0],
            ["kirana", "🛒", "Kirana", 0],
            ["care", "🎧", "Care", pendCare],
            ["others", "⚙️", "Others", 0],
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
          <img src="${esc(st.docModal.url)}" class="max-h-[65vh] w-full rounded-2xl object-contain bg-slate-950"/>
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

function bindApp() {
  document.getElementById("sel-lang")?.addEventListener("change", (e) => { setCrwoLanguage((e.target as HTMLSelectElement).value); });
  document.getElementById("adm-theme")?.addEventListener("click", () => { st.theme = st.theme === "dark" ? "light" : "dark"; applyTheme(); render(); });
  document.getElementById("adm-refresh")?.addEventListener("click", async () => { await loadAllData(); toast("Refreshed ✓"); render(); });
  document.getElementById("adm-signout-2")?.addEventListener("click", async () => { await sb.auth.signOut(); st.user = null; st.profile = null; if (rtCh) { try { sb.removeChannel(rtCh); } catch {} rtCh = null; } render(); });
  document.getElementById("adm-doc-x")?.addEventListener("click", () => { st.docModal = null; render(); });

  document.querySelectorAll<HTMLElement>("[data-mtab]").forEach((b) => { b.onclick = () => { st.tab = b.dataset.mtab as MainTab; localStorage.setItem("crwo_admin_tab", st.tab); render(); }; });
  document.querySelectorAll<HTMLElement>("[data-rpsub]").forEach((b) => { b.onclick = () => { st.rpSub = b.dataset.rpsub as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-fksub]").forEach((b) => { b.onclick = () => { st.foodSub = b.dataset.fksub as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-gksub]").forEach((b) => { b.onclick = () => { st.groSub = b.dataset.gksub as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-fksf]").forEach((b) => { b.onclick = () => { st.foodScanFilter = b.dataset.fksf || "all"; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-gksf]").forEach((b) => { b.onclick = () => { st.groScanFilter = b.dataset.gksf || "all"; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-pfilt]").forEach((b) => { b.onclick = () => { st.payFilter = b.dataset.pfilt || "all"; render(); }; });

  const refocusEnd = (id: string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) { el.focus(); const len = el.value.length; try { el.setSelectionRange(len, len); } catch {} }
  };
  document.getElementById("adm-rq")?.addEventListener("input", (e) => { st.riderQ = (e.target as HTMLInputElement).value; render(); refocusEnd("adm-rq"); });
  document.getElementById("adm-rs")?.addEventListener("change", (e) => { st.riderStatus = (e.target as HTMLSelectElement).value; render(); });
  document.getElementById("fk-sq")?.addEventListener("input", (e) => { st.foodScanQ = (e.target as HTMLInputElement).value; render(); refocusEnd("fk-sq"); });
  document.getElementById("gk-sq")?.addEventListener("input", (e) => { st.groScanQ = (e.target as HTMLInputElement).value; render(); refocusEnd("gk-sq"); });

  document.querySelectorAll<HTMLElement>("[data-docurl]").forEach((b) => { b.onclick = () => { st.docModal = { title: b.dataset.doctitle || "Document", url: b.dataset.docurl || "" }; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-kdoc]").forEach((b) => {
    b.onclick = async () => {
      const sg = await sb.storage.from("rider-kyc").createSignedUrl(b.dataset.kdoc || "", 300);
      if (sg.data?.signedUrl) { st.docModal = { title: b.dataset.doctitle || "KYC Doc", url: sg.data.signedUrl }; render(); }
      else toast("Document unavailable.");
    };
  });
  document.querySelectorAll<HTMLElement>("[data-kapp]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("rider_kyc").update({ kyc_status: "approved", reviewed_at: new Date().toISOString() }).eq("id", b.dataset.kycid || "");
      await sb.from("profiles").update({ is_verified: true }).eq("id", b.dataset.kapp || "");
      toast("Rider KYC approved ✓"); await loadAllData(); render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-krej]").forEach((b) => {
    b.onclick = async () => {
      const rs = prompt("Rejection reason:", "Unclear documents"); if (!rs) return;
      await sb.from("rider_kyc").update({ kyc_status: "rejected", rejection_reason: rs, reviewed_at: new Date().toISOString() }).eq("id", b.dataset.krej || "");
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

  // Autoscan Clear Paid
  document.querySelectorAll<HTMLElement>("[data-scanclear]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm(`Mark ${b.dataset.scancode || "order"} PAID via Company?`)) return;
      const r = await sb.rpc("merchant_confirm_cod_settlement", { p_order_id: b.dataset.scanclear, p_collected_by: "company", p_utr_no: "ADMIN COMPANY CLEAR" });
      if (r.error) toast(r.error.message); else { toast("Marked PAID ✓"); await loadAllData(); render(); }
    };
  });

  // Company Payout Form
  document.getElementById("apay-merc")?.addEventListener("change", (e) => { st.payMercId = (e.target as HTMLSelectElement).value; });
  document.getElementById("apay-amt")?.addEventListener("input", (e) => { st.payAmt = (e.target as HTMLInputElement).value; });
  document.getElementById("apay-utr")?.addEventListener("input", (e) => { st.payUtr = (e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 12); (e.target as HTMLInputElement).value = st.payUtr; });
  document.getElementById("apay-file")?.addEventListener("change", (e) => { st.payFile = (e.target as HTMLInputElement).files?.[0] || null; render(); });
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
      const res = await sb.rpc("admin_record_company_merchant_payment", { p_merchant_id: st.payMercId, p_amount: Number(st.payAmt), p_utr_no: st.payUtr, p_proof_url: proofUrl, p_rider_id: null, p_company_name: "CRWO" });
      if (res.error) throw res.error;
      st.payAmt = ""; st.payUtr = ""; st.payFile = null; toast("Company payout recorded ✓"); await loadAllData();
    } catch (err: any) { toast(err?.message || "Payout failed"); }
    finally { st.payBusy = false; render(); }
  });

  // Rate card saves
  document.querySelectorAll<HTMLFormElement>("[data-rfsave]").forEach((frm) => {
    frm.onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(frm);
      await sb.from("fare_settings").update({ base_fare: Number(fd.get("base")), per_km_rate: Number(fd.get("perkm")), min_fare: Number(fd.get("minf")) }).eq("vehicle_type", frm.dataset.rfsave || "");
      toast("Ride rate updated ✓"); await loadAllData(); render();
    };
  });
  document.querySelectorAll<HTMLFormElement>("[data-pfsave]").forEach((frm) => {
    frm.onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(frm);
      await sb.from("parcel_rate_cards").update({ base_fare: Number(fd.get("base")), per_km_rate: Number(fd.get("perkm")), per_kg_rate: Number(fd.get("perkg")) }).eq("vehicle_type", frm.dataset.pfsave || "");
      toast("Parcel rate updated ✓"); await loadAllData(); render();
    };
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

  // Tickers
  document.getElementById("adm-tk-add")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const txt = (document.getElementById("adm-tk-txt") as HTMLInputElement).value.trim(); if (!txt) return;
    await sb.from("ticker_messages").insert({ message_en: txt, message: txt, sort_order: st.tickers.length + 1, is_active: true });
    toast("Ticker added ✓"); await loadAllData(); render();
  });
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
  document.querySelectorAll<HTMLElement>("[data-admrep-settle]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm("Settle all floating tickets for this representative and reset to 0?")) return;
      const res = await sb.rpc("admin_settle_support_rep", { p_rep_id: b.dataset.admrepSettle || "", p_note: "Company Settlement (Admin APK)" });
      if (res.error) toast(res.error.message); else { toast(`Settled ${res.data.settled_tickets} tickets (₹${res.data.amount}) ✓`); await loadAllData(); render(); }
    };
  });
  document.querySelectorAll<HTMLElement>("[data-tkdel]").forEach((b) => {
    b.onclick = async () => { await sb.from("ticker_messages").delete().eq("id", b.dataset.tkdel || ""); toast("Ticker removed."); await loadAllData(); render(); };
  });
}

async function boot() {
  applyTheme();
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
        await loadAllData();
        ensureRealtime();
      }
    }
  } catch {}
  st.ready = true;
  render();
  if (Capacitor.isNativePlatform()) {
    void notifyUpdaterReady();
    void runUpdaterCheck({ sb, appKey: "admin", appLabel: "CRWO Admin", nativeVersion: APP_VERSION, fallbackManifestUrl: VERSION_MANIFEST_URL, accentClass: "black" });
    CapApp.addListener("appStateChange", (s) => {
      if (s.isActive) {
        void runUpdaterCheck({ sb, appKey: "admin", appLabel: "CRWO Admin", nativeVersion: APP_VERSION, fallbackManifestUrl: VERSION_MANIFEST_URL, accentClass: "black" });
        if (st.profile?.role === "admin") void loadAllData().then(render);
      }
    }).catch(() => {});
  }
}

void boot();
