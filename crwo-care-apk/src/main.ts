import { startCrwoVoiceCall, listenForIncomingCrwoCalls, startDirectCallListener } from "./crwoVoiceCall";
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
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "crwo_care_auth_v1" },
});

type TabId = "radar" | "history" | "profile" | "wallet";

const RULES: Record<string, string[]> = {
  ride: [
    "Customer rude / misbehaving",
    "Rider rode while drunk",
    "Rider calling multiple times / contacting without permission",
    "Rider drove without helmet and safety",
    "Rider vehicle number mismatch",
    "Rider profile photo mismatch",
    "Casual enquiry",
    "Rider is minor (below 18+)",
    "Other (type message)",
  ],
  parcel: [
    "Rider delivered to wrong person",
    "Customer gave parcel above 25 kg",
    "Rider vehicle not compatible for parcel",
    "Vehicle number not matching",
    "Rider profile mismatch",
    "Minor rider (below 18+)",
    "Calling multiple times / contacting on social platform",
    "Drop customer is not responding",
    "Drop and pickup customer both not responding",
    "Customer insisted to ride along with parcel",
    "Rider delayed more than 2h from expected time",
    "VEHICLE ISSUE — URGENT TRANSFER",
    "Other (type message)",
  ],
  food: [
    "Outlet is closed",
    "Delayed more than 10-30 min to handover",
    "Rider asking for extra fare",
    "Order is spoiled when delivered",
    "Rider drunk when delivered",
    "Paid order but customer wants to cancel",
    "Customer not responding more than 10 min (COD)",
    "Wrong drop location of customer",
    "Order accepted but some material out of stock",
    "General enquiry of app function",
    "Other (type message)",
  ],
  grocery: [
    "Outlet / Kirana store is closed",
    "Delayed more than 10-30 min to handover",
    "Rider asking for extra fare",
    "Grocery weight is more than 25 kg",
    "Order is spoiled / damaged when delivered",
    "Rider drunk when delivered",
    "Paid order but customer wants to cancel",
    "Customer not responding more than 10 min (COD)",
    "Wrong drop location of customer",
    "Order accepted but some material out of stock",
    "General enquiry of app function",
    "Other (type message)",
  ],
};

const st = {
  ready: false,
  busy: false,
  err: "",
  theme: (localStorage.getItem("crwo_care_theme") || "dark") as "dark" | "light",
  authMode: "signin" as "signin" | "signup",
  tab: (localStorage.getItem("crwo_care_tab") || "radar") as TabId,
  rep: null as any,
  searching: [] as any[],
  history: [] as any[],
  activeTicket: null as any,
  activeDetails: null as any,
  activeMsgs: [] as any[],
  jitsiRoom: "",
  jitsiTitle: "",
  toastMsg: "",
  toastTimer: 0 as any,
};

let rtCh: RealtimeChannel | null = null;
let audioCtx: AudioContext | null = null;
let lastIds: Record<string, boolean> = {};

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c));
}
function fmtDT(iso?: string | null): string {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); }
  catch { return String(iso); }
}
function fmtDur(sec?: number): string {
  const s = Math.max(0, Number(sec || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
function toast(msg: string) {
  st.toastMsg = msg;
  clearTimeout(st.toastTimer);
  const el = document.getElementById("care-toast");
  if (el) { el.textContent = msg; el.classList.remove("hidden"); }
  st.toastTimer = setTimeout(() => { st.toastMsg = ""; document.getElementById("care-toast")?.classList.add("hidden"); }, 3200);
}
let ringTimer: number | null = null;
let ringActive = false;
function unlockCareAudio() {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx || new Ctx();
    if (audioCtx!.state === "suspended") void audioCtx!.resume();
  } catch {}
}
function beep() {
  try {
    unlockCareAudio();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const playTone = (freq: number, start: number, dur: number) => {
      const o = audioCtx!.createOscillator(), g = audioCtx!.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.32, start + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, start + dur);
      o.connect(g); g.connect(audioCtx!.destination);
      o.start(start); o.stop(start + dur);
    };
    playTone(880, now, 0.28);
    playTone(1175, now + 0.30, 0.28);
    playTone(988, now + 0.62, 0.38);
    if (navigator.vibrate) navigator.vibrate([350, 120, 350]);
  } catch {}
}
function syncCareRingtone() {
  const shouldRing = Boolean(st.rep && st.rep.is_approved && !st.rep.is_blocked && st.rep.is_online && !st.activeTicket && st.searching.length > 0);
  if (shouldRing && !ringActive) {
    ringActive = true;
    beep();
    ringTimer = window.setInterval(() => { beep(); }, 1800);
  } else if (!shouldRing && ringActive) {
    ringActive = false;
    if (ringTimer) { window.clearInterval(ringTimer); ringTimer = null; }
  }
}
function applyTheme() {
  document.documentElement.classList.toggle("crwo-light", st.theme === "light");
  localStorage.setItem("crwo_care_theme", st.theme);
  if (Capacitor.isNativePlatform()) {
    StatusBar.setStyle({ style: st.theme === "light" ? Style.Light : Style.Dark }).catch(() => {});
    StatusBar.setBackgroundColor({ color: st.theme === "light" ? "#fdf2f8" : "#14040d" }).catch(() => {});
  }
}

async function loadData() {
  const sess = await sb.auth.getSession();
  const uid = sess.data.session?.user?.id;
  if (!uid) { st.rep = null; return; }
  const r = await sb.from("support_representatives").select("*").eq("id", uid).maybeSingle();
  st.rep = r.data || null;
  if (!st.rep) return;
  startDirectCallListener(sb, st.rep.id, st.rep.full_name || "CRWO Care");

  const q1 = await sb.from("live_support_tickets").select("*").eq("status", "searching").order("created_at", { ascending: true });
  const nextIds: Record<string, boolean> = {};
  st.searching = (q1.data || []).filter((tk: any) => {
    if ((tk.denied_by || []).includes(st.rep.id)) return false;
    if (tk.order_type === "ride" && !st.rep.accept_ride) return false;
    if (tk.order_type === "parcel" && !st.rep.accept_parcel) return false;
    if (tk.order_type === "food" && !st.rep.accept_food) return false;
    if (tk.order_type === "grocery" && !st.rep.accept_grocery) return false;
    nextIds[tk.id] = true;
    if (!lastIds[tk.id] && st.rep.is_online) beep();
    return true;
  });
  lastIds = nextIds;
  syncCareRingtone();

  const q2 = await sb.from("live_support_tickets").select("*").eq("representative_id", st.rep.id).order("created_at", { ascending: false }).limit(80);
  const mine = q2.data || [];
  st.history = mine.filter((x: any) => x.status === "closed");
  const open = mine.find((x: any) => x.status === "assigned");
  if (open && (!st.activeTicket || st.activeTicket.id !== open.id)) {
    st.activeTicket = open;
    await loadActiveDetails();
  } else if (!open && st.activeTicket && st.activeTicket.status === "assigned") {
    st.activeTicket = null; st.activeDetails = null; st.activeMsgs = [];
  }
}

async function loadActiveDetails() {
  if (!st.activeTicket) return;
  const d = await sb.rpc("get_live_support_order_details", { p_ticket_id: st.activeTicket.id });
  if (!d.error) st.activeDetails = d.data;
  const room = String(st.activeTicket.jitsi_room || st.activeTicket.id).replace(/[^a-zA-Z0-9_-]/g, "");
  if (st.rep) listenForIncomingCrwoCalls(sb, room, st.rep.id, st.rep.full_name || "CRWO Care", st.activeTicket.requester_phone || "");
  const ms = await sb.from("live_support_messages").select("*").eq("ticket_id", st.activeTicket.id).order("created_at", { ascending: true });
  st.activeMsgs = ms.data || [];
}

function ensureRealtime() {
  if (rtCh || !st.rep) return;
  rtCh = sb.channel("crwo-care-apk-rt")
    .on("postgres_changes", { event: "*", schema: "public", table: "live_support_tickets" }, async () => { await loadData(); render(); })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "support_representatives", filter: `id=eq.${st.rep.id}` }, async () => { await loadData(); render(); })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "live_support_messages" }, (p: any) => {
      if (st.activeTicket && p.new.ticket_id === st.activeTicket.id) { st.activeMsgs.push(p.new); render(); }
    })
    .subscribe();
}

function renderAuth(): string {
  return `<div class="min-h-screen bg-pink-deep flex items-center justify-center p-4">
    <div class="bg-card w-full max-w-sm rounded-3xl border border-pink-500/45 bg-[#210715] p-6 shadow-2xl space-y-4">
      <div class="text-center space-y-2">
        <img src="./crwo-care-logo.png" alt="CRWO Care" class="mx-auto h-20 w-20 rounded-2xl object-contain ring-2 ring-pink-400/70 shadow-lg"/>
        <div>
          <p class="text-[10px] font-black uppercase tracking-[0.2em] text-pink-300">Support Representative</p>
          <h1 class="text-2xl font-black text-white">CRWO Care</h1>
          <p class="text-xs text-pink-200/80">Live Radar · WebRTC Call · ₹1/Chat Rate Card</p>
        </div>
      </div>
      ${st.err ? `<div class="rounded-xl border border-red-500/50 bg-red-950/50 px-3 py-2 text-xs font-bold text-red-200">${esc(st.err)}</div>` : ""}
      <div class="grid grid-cols-2 gap-1 rounded-xl bg-sub bg-[#14040d] p-1 text-xs font-black">
        <button type="button" data-amode="signin" class="rounded-lg py-2 ${st.authMode === "signin" ? "bg-pink-600 text-white" : "text-pink-200/70"}">Sign In</button>
        <button type="button" data-amode="signup" class="rounded-lg py-2 ${st.authMode === "signup" ? "bg-pink-600 text-white" : "text-pink-200/70"}">Sign Up</button>
      </div>
      ${st.authMode === "signin"
        ? `<form id="care-si" class="space-y-2.5 text-xs">
            <input id="csi-em" type="email" required placeholder="Gmail / Email *" class="w-full rounded-xl border border-pink-500/40 bg-[#14040d] px-3.5 py-3 text-white outline-none focus:border-pink-400"/>
            <input id="csi-pw" type="password" required placeholder="Password *" class="w-full rounded-xl border border-pink-500/40 bg-[#14040d] px-3.5 py-3 text-white outline-none focus:border-pink-400"/>
            <button type="submit" ${st.busy ? "disabled" : ""} class="w-full rounded-2xl bg-pink-600 py-3.5 text-sm font-black text-white shadow-lg disabled:opacity-60">${st.busy ? "Signing In..." : "Sign In to Care Radar"}</button>
          </form>`
        : `<form id="care-su" class="space-y-2 text-xs">
            <input id="csu-nm" required placeholder="Full Name *" class="w-full rounded-xl border border-pink-500/40 bg-[#14040d] px-3 py-2.5 text-white"/>
            <input id="csu-ph" required placeholder="Phone Number *" class="w-full rounded-xl border border-pink-500/40 bg-[#14040d] px-3 py-2.5 text-white"/>
            <input id="csu-em" type="email" required placeholder="Gmail Address *" class="w-full rounded-xl border border-pink-500/40 bg-[#14040d] px-3 py-2.5 text-white"/>
            <div class="grid grid-cols-3 gap-1.5">
              <input id="csu-st" required placeholder="State *" class="rounded-xl border border-pink-500/40 bg-[#14040d] px-2 py-2.5 text-white"/>
              <input id="csu-dt" required placeholder="District *" class="rounded-xl border border-pink-500/40 bg-[#14040d] px-2 py-2.5 text-white"/>
              <input id="csu-ct" required placeholder="City *" class="rounded-xl border border-pink-500/40 bg-[#14040d] px-2 py-2.5 text-white"/>
            </div>
            <input id="csu-upi" required placeholder="UPI ID for Payouts (e.g. name@ybl) *" class="w-full rounded-xl border border-pink-500/40 bg-[#14040d] px-3 py-2.5 font-mono text-white"/>
            <div class="grid grid-cols-2 gap-1.5">
              <input id="csu-ac" required placeholder="Bank A/C No *" class="rounded-xl border border-pink-500/40 bg-[#14040d] px-2.5 py-2.5 font-mono text-white"/>
              <input id="csu-ifsc" required placeholder="IFSC Code *" class="rounded-xl border border-pink-500/40 bg-[#14040d] px-2.5 py-2.5 font-mono uppercase text-white"/>
            </div>
            <div class="grid grid-cols-2 gap-1.5">
              <input id="csu-pan" required maxlength="10" placeholder="PAN Number *" class="rounded-xl border border-pink-500/40 bg-[#14040d] px-2.5 py-2.5 font-mono uppercase text-white"/>
              <input id="csu-aad" required maxlength="12" placeholder="Aadhaar (12 digits) *" class="rounded-xl border border-pink-500/40 bg-[#14040d] px-2.5 py-2.5 font-mono text-white"/>
            </div>
            <input id="csu-pw" type="password" minlength="6" required placeholder="Password (min 6) *" class="w-full rounded-xl border border-pink-500/40 bg-[#14040d] px-3 py-2.5 text-white"/>
            <button type="submit" ${st.busy ? "disabled" : ""} class="w-full rounded-2xl bg-pink-600 py-3.5 text-sm font-black text-white shadow-lg disabled:opacity-60">${st.busy ? "Submitting..." : "Submit & Join CRWO Care"}</button>
          </form>`}
      <p class="text-center text-[10px] text-pink-200/60">v${esc(APP_VERSION)} · CRWO Pink Care Console</p>
    </div>
  </div>`;
}

function renderWorkspace(): string {
  const t = st.activeTicket, d = st.activeDetails || {};
  const rules = RULES[t.order_type] || RULES.ride;
  const isRide = t.order_type === "ride", isParcel = t.order_type === "parcel";
  const isComm = t.order_type === "food" || t.order_type === "grocery";
  const mRole = t.order_type === "grocery" ? "kirana" : "restaurant";
  const mLbl = t.order_type === "grocery" ? "Kirana" : "Restaurant";

  const sheet = isRide
    ? `<div class="grid grid-cols-2 gap-2">
        <div class="bg-sub rounded-xl bg-[#14040d] p-2.5"><p class="text-[9px] text-blue-400 font-black uppercase">Customer</p><p class="font-bold text-white truncate">${esc(d.customer_name || t.requester_name)}</p><p class="font-mono text-pink-300">${esc(d.customer_phone || t.requester_phone)}</p></div>
        <div class="bg-sub rounded-xl bg-[#14040d] p-2.5"><p class="text-[9px] text-emerald-400 font-black uppercase">Rider</p><p class="font-bold text-white truncate">${esc(d.rider_name || "—")}</p><p class="font-mono text-emerald-300">${esc(d.rider_phone || "—")}</p></div>
        <div class="bg-sub rounded-xl bg-[#14040d] p-2.5"><p class="text-[9px] text-slate-400">FARE</p><p class="font-mono text-lg font-black text-white">₹${Number(d.fare || t.order_amount || 0).toFixed(0)}</p></div>
        <div class="bg-sub rounded-xl bg-[#14040d] p-2.5"><p class="text-[9px] text-slate-400">TOTAL DIST.</p><p class="font-mono text-lg font-black text-pink-300">${(Number(d.distance_km || 0) + Number(d.pickup_distance_km || 0)).toFixed(1)} km</p></div>
      </div>`
    : isParcel
    ? `<div class="grid grid-cols-2 gap-2">
        <div class="bg-sub rounded-xl bg-[#14040d] p-2.5"><p class="text-[9px] text-blue-400 font-black">CUSTOMER</p><p class="font-bold text-white truncate">${esc(d.customer_name || t.requester_name)}</p><p class="font-mono text-pink-300">${esc(d.customer_phone || t.requester_phone)}</p></div>
        <div class="bg-sub rounded-xl bg-[#14040d] p-2.5"><p class="text-[9px] text-emerald-400 font-black">RIDER</p><p class="font-bold text-white truncate">${esc(d.rider_name || "—")}</p><p class="font-mono text-emerald-300">${esc(d.rider_phone || "—")}</p></div>
        <div class="bg-sub rounded-xl bg-[#14040d] p-2.5"><p class="text-[9px] text-amber-300 font-black">OTP P / D</p><p class="font-mono font-black text-white">${esc(d.pickup_otp || "—")} / ${esc(d.drop_otp || "—")}</p></div>
        <div class="bg-sub rounded-xl bg-[#14040d] p-2.5"><p class="text-[9px] text-slate-400">FARE / WT</p><p class="font-mono font-black text-white">₹${Number(d.fare || t.order_amount || 0).toFixed(0)} · ${esc(d.weight_kg || "?")}kg</p></div>
      </div>
      ${d.transfer_status === "searching" ? `<div class="rounded-xl border border-amber-400/60 bg-amber-950/40 p-2.5 text-amber-200"><p class="font-black">🔄 Transfer OTP: ${esc(d.transfer_otp || "—")}</p><button type="button" data-act="transfer_waive|rider" class="mt-2 w-full rounded-lg bg-red-600 py-1.5 text-[10px] font-black text-white">No Rider → Auto-Reschedule (₹0 Fee)</button></div>` : ""}`
    : `<div class="grid grid-cols-3 gap-1.5 text-[10px]">
        <div class="bg-sub rounded-xl bg-[#14040d] p-2"><p class="text-blue-400 font-black">CUST</p><p class="font-bold truncate text-white">${esc(d.customer_name || t.requester_name)}</p><p class="font-mono text-pink-300 truncate">${esc(d.customer_phone || "")}</p></div>
        <div class="bg-sub rounded-xl bg-[#14040d] p-2"><p class="text-emerald-400 font-black">RIDER</p><p class="font-bold truncate text-white">${esc(d.rider_name || "—")}</p><p class="font-mono text-emerald-300 truncate">${esc(d.rider_phone || "")}</p></div>
        <div class="bg-sub rounded-xl bg-[#14040d] p-2"><p class="text-amber-300 font-black">${mLbl}</p><p class="font-bold truncate text-white">${esc(d.merchant_name || "—")}</p><p class="font-mono text-amber-300 truncate">${esc(d.merchant_phone || "")}</p></div>
      </div>
      <div class="grid grid-cols-4 gap-1.5 text-center text-[10px]">
        <div class="bg-sub rounded-xl bg-[#14040d] p-1.5"><p class="text-[8px] text-slate-400">P</p><p class="font-mono font-black text-amber-300">${esc(d.pickup_otp || "—")}</p></div>
        <div class="bg-sub rounded-xl bg-[#14040d] p-1.5"><p class="text-[8px] text-slate-400">D</p><p class="font-mono font-black text-emerald-400">${esc(d.drop_otp || "—")}</p></div>
        <div class="bg-sub rounded-xl bg-[#14040d] p-1.5"><p class="text-[8px] text-slate-400">R</p><p class="font-mono font-black text-red-400">${esc(d.return_otp || "—")}</p></div>
        <div class="bg-sub rounded-xl bg-[#14040d] p-1.5"><p class="text-[8px] text-slate-400">T</p><p class="font-mono font-black text-pink-300">${esc(d.transfer_otp || "—")}</p></div>
      </div>`;

  const btns = isRide
    ? `<button data-act="perm_block|rider" class="rounded-xl bg-red-600 py-2 font-black text-white">Rider Block</button>
       <button data-act="temp_block|rider" class="rounded-xl bg-orange-500 py-2 font-black text-slate-950">Rider Temp</button>
       <button data-act="penalty_charge|customer" class="rounded-xl bg-amber-400 py-2 font-black text-slate-950">Cust Penalty ₹</button>
       <button data-act="perm_block|customer" class="rounded-xl bg-red-700 py-2 font-black text-white">Cust Ban</button>
       <button data-act="warning|customer" class="rounded-xl border border-blue-400/50 bg-blue-500/20 py-2 font-black text-blue-300">Warn Cust</button>
       <button data-act="warning|rider" class="rounded-xl border border-emerald-400/50 bg-emerald-500/20 py-2 font-black text-emerald-300">Warn Rider</button>`
    : isParcel
    ? `<button data-act="warning|customer" class="rounded-xl border border-blue-400/50 bg-blue-500/20 py-2 font-black text-blue-300">Warn Cust</button>
       <button data-act="warning|rider" class="rounded-xl border border-emerald-400/50 bg-emerald-500/20 py-2 font-black text-emerald-300">Warn Rider</button>
       <button data-act="temp_block|rider" class="rounded-xl bg-orange-500 py-2 font-black text-slate-950">Rider Temp</button>
       <button data-act="perm_block|rider" class="rounded-xl bg-red-600 py-2 font-black text-white">Rider Perm</button>
       <button data-act="perm_block|customer" class="rounded-xl bg-red-700 py-2 font-black text-white">Term. Cust</button>
       <button data-act="reschedule|parcel" class="rounded-xl bg-pink-600 py-2 font-black text-white">Reschedule</button>
       <button data-act="transfer_start|parcel" class="col-span-2 rounded-xl bg-amber-400 py-2 font-black text-slate-950">🔄 10-Min Urgent Transfer</button>`
    : `<button data-act="warning|${mRole}" class="rounded-xl border border-amber-400/50 bg-amber-500/20 py-2 font-black text-amber-300">Warn ${mLbl}</button>
       <button data-act="warning|rider" class="rounded-xl border border-emerald-400/50 bg-emerald-500/20 py-2 font-black text-emerald-300">Warn Rider</button>
       <button data-act="warning|customer" class="rounded-xl border border-blue-400/50 bg-blue-500/20 py-2 font-black text-blue-300">Warn Cust</button>
       <button data-act="temp_block|rider" class="rounded-xl bg-orange-500 py-2 font-black text-slate-950">Temp Rider</button>
       <button data-act="temp_block|customer" class="rounded-xl bg-orange-500 py-2 font-black text-slate-950">Temp Cust</button>
       <button data-act="temp_block|${mRole}" class="rounded-xl bg-orange-500 py-2 font-black text-slate-950">Temp ${mLbl}</button>
       <button data-act="perm_block|customer" class="rounded-xl bg-red-600 py-2 font-black text-white">Perm Cust</button>
       <button data-act="perm_block|rider" class="rounded-xl bg-red-600 py-2 font-black text-white">Perm Rider</button>
       <button data-act="perm_block|${mRole}" class="rounded-xl bg-red-600 py-2 font-black text-white">Perm ${mLbl}</button>
       <button data-act="cancel_order|order" class="col-span-3 rounded-xl bg-black border border-red-500 py-2 font-black text-red-400">Cancel Order</button>`;

  return `<div class="bg-card rounded-3xl border border-pink-500/55 bg-[#210715] p-3.5 space-y-3 text-xs">
    <div class="flex flex-wrap justify-between items-center gap-2 border-b border-pink-500/25 pb-2">
      <div><p class="text-[9px] font-black uppercase text-pink-300">● ACTIVE · ${esc(t.ticket_code)}</p><h3 class="text-sm font-black text-white">${esc(String(t.order_type).toUpperCase())} · ${esc(d.order_code || t.order_code || "")}</h3></div>
      <div class="flex gap-1.5">
        <button data-call="Customer" class="rounded-xl bg-blue-600 px-2.5 py-1.5 text-[10px] font-black text-white">📞 Cust</button>
        ${d.rider_id ? `<button data-call="Rider" class="rounded-xl bg-emerald-500 px-2.5 py-1.5 text-[10px] font-black text-slate-950">📞 Rider</button>` : ""}
        ${isComm ? `<button data-call="${mLbl}" class="rounded-xl bg-amber-400 px-2.5 py-1.5 text-[10px] font-black text-slate-950">📞 ${mLbl}</button>` : ""}
      </div>
    </div>
    ${sheet}
    <select id="care-rule" class="w-full rounded-xl border border-pink-500/40 bg-[#14040d] px-3 py-2 text-white">${rules.map((r) => `<option value="${esc(r)}"${t.action_rule === r ? " selected" : ""}>${esc(r)}</option>`).join("")}</select>
    <div class="grid ${isComm ? "grid-cols-3" : "grid-cols-2"} gap-1.5 text-[10px]">${btns}</div>
    ${isComm ? `<div class="flex gap-1.5 pt-1"><select id="care-fst" class="flex-1 rounded-lg border border-pink-500/40 bg-[#14040d] px-2 py-1.5 text-white"><option value="">Final Status</option><option value="prepared">Prepared/Packed</option><option value="picked_up">Collected</option><option value="delivered">Delivered</option><option value="cancelled">Cancelled</option></select><button id="care-svst" type="button" class="rounded-lg bg-pink-600 px-3 py-1.5 font-black text-white">Save</button></div>` : ""}
    <div class="rounded-2xl border border-pink-500/30 bg-[#14040d] overflow-hidden">
      <div id="care-chat-box" class="max-h-48 overflow-y-auto p-2.5 space-y-1.5">
        ${st.activeMsgs.map((m) => `<div class="${m.sender_id === st.rep.id ? "text-right" : "text-left"}"><span class="inline-block max-w-[85%] rounded-2xl px-3 py-1.5 ${m.sender_id === st.rep.id ? "bg-pink-600 text-white" : "bg-slate-800 text-white"}">${esc(m.body)}</span></div>`).join("") || `<p class="py-4 text-center text-pink-200/40">Private chat started.</p>`}
      </div>
      <form id="care-chat-form" class="flex gap-1.5 border-t border-pink-500/20 p-2"><input id="care-msg-inp" required placeholder="Reply..." class="min-w-0 flex-1 rounded-xl border border-pink-500/35 bg-[#210715] px-3 py-2 text-white"/><button type="submit" class="rounded-xl bg-pink-600 px-3.5 py-2 font-black text-white">Send</button></form>
    </div>
    <button id="care-close-tk" type="button" class="w-full rounded-2xl bg-emerald-500 py-3 font-black text-slate-950">✓ Close Ticket &amp; Mark Resolved (+1 Credit)</button>
  </div>`;
}

function render() {
  const root = document.getElementById("app");
  if (!root) return;
  if (!st.ready) {
    root.innerHTML = `<div class="min-h-screen bg-pink-deep flex items-center justify-center"><img src="./crwo-care-logo.png" class="h-20 w-20 rounded-2xl animate-pulse"/></div>`;
    return;
  }
  if (!st.rep) {
    root.innerHTML = renderAuth() + `<div id="care-toast" class="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9999] rounded-xl bg-pink-600 px-4 py-2 text-xs font-black text-white ${st.toastMsg ? "" : "hidden"}">${esc(st.toastMsg)}</div>`;
    bindAuth();
    return;
  }

  if (!st.rep.is_approved || st.rep.is_blocked) {
    const blocked = Boolean(st.rep.is_blocked);
    root.innerHTML = `<div class="min-h-screen bg-pink-deep flex items-center justify-center p-5">
      <div class="bg-card w-full max-w-sm rounded-3xl border ${blocked ? "border-red-500/60" : "border-pink-400/60"} bg-[#210715] p-6 text-center space-y-4 shadow-2xl">
        <img src="./crwo-care-logo.png" class="mx-auto h-16 w-16 rounded-2xl ring-2 ${blocked ? "ring-red-400" : "ring-pink-400"}"/>
        <span class="inline-block rounded-full px-3 py-1 text-[10px] font-black uppercase ${blocked ? "bg-red-600 text-white" : "bg-amber-400 text-slate-950"}">${blocked ? "Account Rejected / Blocked" : "Pending Admin Approval"}</span>
        <h2 class="text-lg font-black text-white">${esc(st.rep.full_name)}</h2>
        <p class="text-xs text-pink-200/80">${blocked ? "Your representative application was rejected or blocked by CRWO Admin." : "Your application has been submitted! Once CRWO Admin approves your account from the Care tab, your live Radar will unlock automatically."}</p>
        <p class="text-[11px] font-mono text-pink-300">${esc(st.rep.phone)} · ${esc(st.rep.email)}<br/>${esc([st.rep.city, st.rep.district, st.rep.state].filter(Boolean).join(", "))}</p>
        <div class="grid grid-cols-2 gap-2">
          <button id="care-pend-ref" type="button" class="rounded-xl bg-pink-600 py-2.5 text-xs font-black text-white">↻ Check Status</button>
          <button id="care-pend-out" type="button" class="rounded-xl border border-pink-500/40 py-2.5 text-xs font-bold text-pink-200">Sign Out</button>
        </div>
      </div>
    </div>`;
    document.getElementById("care-pend-ref")?.addEventListener("click", async () => { await loadData(); render(); });
    document.getElementById("care-pend-out")?.addEventListener("click", async () => { await sb.auth.signOut(); st.rep = null; if (rtCh) { try { sb.removeChannel(rtCh); } catch {} rtCh = null; } render(); });
    return;
  }

  let body = "";
  syncCareRingtone();
  const flt = Number(st.rep.floating_tickets || 0);
  const topAlert = (st.rep.is_online && !st.activeTicket && st.searching.length > 0) ? st.searching[0] : null;
  if (st.tab === "radar") {
    body = st.activeTicket ? renderWorkspace() : `
      <div class="bg-card rounded-3xl border border-pink-500/45 bg-[#210715] p-5 text-center space-y-3">
        <div class="flex justify-between items-center gap-2">
          <div class="text-left"><p class="text-[10px] font-black uppercase text-pink-300">CRWO Care Radar</p><p class="text-sm font-black text-white">${st.rep.is_online ? "🟢 ONLINE — Scanning" : "⚫ OFFLINE"}</p></div>
          <button id="care-tog" type="button" class="rounded-2xl px-4 py-2 text-xs font-black ${st.rep.is_online ? "bg-red-600 text-white" : "bg-pink-600 text-white"}">${st.rep.is_online ? "Go Offline" : "Go Online"}</button>
        </div>
        <div class="relative mx-auto my-2 h-32 w-32 flex items-center justify-center">
          ${st.rep.is_online ? `<span class="crwo-pink-ring"></span><span class="crwo-pink-ring crwo-pink-r2"></span><span class="crwo-pink-ring crwo-pink-r3"></span>` : ""}
          <div class="relative h-14 w-14 rounded-full flex items-center justify-center text-2xl ${st.rep.is_online ? "bg-pink-600 text-white shadow-xl" : "bg-slate-800 text-slate-500"}">📡</div>
        </div>
      </div>
      <div class="space-y-2.5">${st.searching.map((tk) => `
        <div class="bg-card rounded-2xl border border-pink-400 bg-[#210715] p-4 space-y-2 text-xs shadow-xl">
          <div class="flex justify-between"><span class="rounded-full bg-red-600 px-2.5 py-0.5 text-[9px] font-black uppercase text-white">by ${esc(tk.requester_role)}</span><span class="rounded-full bg-pink-500/25 px-2.5 py-0.5 text-[9px] font-black uppercase text-pink-200">${esc(tk.order_type)}</span></div>
          <div class="flex justify-between"><div><p class="font-black text-white">${esc(tk.requester_name)}</p><p class="text-[10px] text-pink-200/70">📍 ${esc([tk.requester_city, tk.requester_district, tk.requester_state, tk.requester_pin].filter(Boolean).join(", "))}</p></div><b class="font-mono text-lg text-emerald-400">₹${Number(tk.order_amount || 0).toFixed(0)}</b></div>
          <div class="grid grid-cols-2 gap-2"><button data-deny="${esc(tk.id)}" class="rounded-xl border border-pink-500/35 py-2 font-black text-pink-200">Deny</button><button data-acc="${esc(tk.id)}" class="rounded-xl bg-pink-600 py-2 font-black text-white">Resolve →</button></div>
        </div>`).join("") || `<p class="py-8 text-center text-xs text-pink-200/50">No live requests right now. Alerts ring instantly here.</p>`}</div>`;
  } else if (st.tab === "history") {
    body = st.history.map((h) => `<div class="bg-card rounded-2xl border border-pink-500/30 bg-[#210715] p-3.5 text-xs space-y-1"><div class="flex justify-between"><span class="font-mono font-black text-pink-300">${esc(h.ticket_code)} · ${esc(String(h.order_type).toUpperCase())}</span><b class="text-emerald-400">+₹${Number(h.earned_inr || 0).toFixed(0)}</b></div><p class="font-bold text-white">${esc(h.requester_name)} (${esc(h.requester_role)})</p><p class="text-[10px] text-pink-200/70">${esc(fmtDT(h.closed_at))} · ${fmtDur(h.duration_seconds)}${h.rating ? ` · ★${h.rating}` : ""}</p></div>`).join("") || `<p class="py-8 text-center text-xs text-pink-200/50">No resolved tickets yet.</p>`;
  } else if (st.tab === "profile") {
    body = `<div class="space-y-3 text-xs">
      <div class="bg-card rounded-3xl border border-pink-500/35 bg-[#210715] p-4 space-y-3"><h3 class="font-black text-pink-300 uppercase">Profile &amp; Payout Details</h3>
        <div class="flex items-center gap-3">
          ${st.rep.avatar_url ? `<img src="${esc(st.rep.avatar_url)}" class="h-16 w-16 shrink-0 rounded-2xl object-cover ring-2 ring-pink-400/70"/>` : `<div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-pink-600/30 ring-2 ring-pink-400/50 text-xl font-black text-pink-200">${esc(String(st.rep.full_name || "C").slice(0,2).toUpperCase())}</div>`}
          <div class="min-w-0 flex-1 space-y-1">
            <p class="truncate font-black text-white text-sm">${esc(st.rep.full_name)}</p>
            <p class="truncate font-mono text-[10px] text-pink-200">${esc(st.rep.phone)} · ${esc(st.rep.email)}</p>
            <label class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-pink-400/60 bg-pink-600/20 px-2.5 py-1 text-[10px] font-black text-pink-200">📷 Upload Photo<input id="care-avatar-inp" type="file" accept="image/*" class="hidden"/></label>
          </div>
        </div>
        <form id="care-upi-form" class="space-y-1.5 pt-1">
          <input id="care-upi-inp" value="${esc(st.rep.upi_id || "")}" placeholder="UPI ID (e.g. name@ybl)" class="w-full rounded-xl border border-pink-500/40 bg-[#14040d] px-3 py-2 font-mono text-white"/>
          <div class="grid grid-cols-2 gap-1.5">
            <input id="care-ac-inp" value="${esc(st.rep.bank_account_no || "")}" placeholder="Bank A/C No" class="rounded-xl border border-pink-500/40 bg-[#14040d] px-2.5 py-2 font-mono text-white"/>
            <input id="care-ifsc-inp" value="${esc(st.rep.bank_ifsc || "")}" placeholder="IFSC Code" class="rounded-xl border border-pink-500/40 bg-[#14040d] px-2.5 py-2 font-mono uppercase text-white"/>
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <input id="care-pan-inp" maxlength="10" value="${esc(st.rep.pan_number || "")}" placeholder="PAN Number" class="rounded-xl border border-pink-500/40 bg-[#14040d] px-2.5 py-2 font-mono uppercase text-white"/>
            <input id="care-aad-inp" maxlength="12" value="${esc(st.rep.aadhaar_number || "")}" placeholder="Aadhaar No" class="rounded-xl border border-pink-500/40 bg-[#14040d] px-2.5 py-2 font-mono text-white"/>
          </div>
          <button type="submit" class="w-full rounded-xl bg-pink-600 py-2 font-black text-white">Save Payout &amp; KYC Details</button>
        </form>
        <p class="pt-2 text-[10px] font-black uppercase text-pink-300">Accept Request Menu</p>
        <div class="grid grid-cols-2 gap-2">${[["ride", "Ride"], ["parcel", "Parcel"], ["food", "Food"], ["grocery", "Kirana"]].map(([k, l]) => `<label class="bg-sub flex items-center justify-between rounded-xl bg-[#14040d] px-3 py-2 font-bold text-white"><span>${l}</span><input type="checkbox" data-pref="${k}"${st.rep["accept_" + k] ? " checked" : ""} class="accent-pink-500"/></label>`).join("")}</div>
      </div>
      <div class="bg-card rounded-3xl border border-pink-500/35 bg-[#210715] p-4 space-y-2"><h3 class="font-black text-pink-300 uppercase">Rate Card</h3>
        <div class="grid grid-cols-2 gap-2"><div class="bg-sub rounded-xl bg-[#14040d] p-2.5"><p class="text-[9px] text-slate-400">RATING</p><p class="font-mono text-xl font-black text-amber-300">★ ${Number(st.rep.rating_avg || 5).toFixed(1)}</p></div><div class="bg-sub rounded-xl bg-[#14040d] p-2.5"><p class="text-[9px] text-slate-400">FIXED RATE / CHAT</p><p class="font-mono text-xl font-black text-emerald-400">₹${Number(st.rep.rate_per_minute_inr || 1).toFixed(0)}/Chat</p></div></div>
        <div class="grid grid-cols-4 gap-1.5 text-center">${[["TODAY", st.rep.online_seconds_today], ["WEEK", st.rep.online_seconds_week], ["MONTH", st.rep.online_seconds_month], ["YEAR", st.rep.online_seconds_year]].map(([l, v]) => `<div class="bg-sub rounded-xl bg-[#14040d] p-2"><p class="text-[8px] text-slate-400">${l}</p><p class="font-mono font-black text-white">${fmtDur(v as number)}</p></div>`).join("")}</div>
      </div>
      <button id="care-out" type="button" class="w-full rounded-2xl border border-red-500/50 bg-red-950/30 py-3 font-black text-red-300">Sign Out</button>
    </div>`;
  } else {
    const deliv = st.history.filter((h) => h.final_order_status === "delivered").length;
    const canc = st.history.filter((h) => h.final_order_status === "cancelled").length;
    body = `<div class="space-y-3 text-xs">
      <div class="grid grid-cols-3 gap-2 text-center">
        <div class="bg-card rounded-2xl border border-pink-500/40 bg-[#210715] p-3"><p class="text-[9px] text-pink-300 font-bold">RESOLVED</p><p class="font-mono text-2xl font-black text-white">${st.history.length}</p></div>
        <div class="bg-card rounded-2xl border border-emerald-500/40 bg-[#210715] p-3"><p class="text-[9px] text-emerald-300 font-bold">DELIVERED</p><p class="font-mono text-2xl font-black text-emerald-400">${deliv}</p></div>
        <div class="bg-card rounded-2xl border border-red-500/40 bg-[#210715] p-3"><p class="text-[9px] text-red-300 font-bold">CANCELLED</p><p class="font-mono text-2xl font-black text-red-400">${canc}</p></div>
      </div>
      <div class="bg-card rounded-3xl border border-emerald-500/35 bg-[#210715] p-4 space-y-2"><p class="text-[10px] font-black uppercase text-emerald-300">Earnings</p>
        <div class="grid grid-cols-4 gap-1.5 text-center">${[["TODAY", st.rep.earnings_today], ["WEEK", st.rep.earnings_week], ["MONTH", st.rep.earnings_month], ["YEAR", st.rep.earnings_year]].map(([l, v]) => `<div class="bg-sub rounded-xl bg-[#14040d] p-2"><p class="text-[8px] text-slate-400">${l}</p><p class="font-mono font-black text-emerald-400">₹${Number(v || 0).toFixed(0)}</p></div>`).join("")}</div>
      </div>
      <div class="bg-card rounded-3xl border border-pink-500/50 bg-[#210715] p-4 space-y-2">
        <div class="flex justify-between items-center"><p class="text-[10px] font-black uppercase text-pink-300">Floating Cash Tickets</p><span class="rounded-full px-2.5 py-0.5 font-mono font-black ${flt >= 100 ? "bg-emerald-500 text-slate-950" : "bg-red-600 text-white"}">${flt >= 100 ? "100 READY" : `+${flt}/100`}</span></div>
        <div class="h-3 rounded-full bg-[#14040d] overflow-hidden"><div class="h-full ${flt >= 100 ? "bg-emerald-500" : "bg-pink-500"}" style="width:${Math.min(100, flt)}%"></div></div>
        ${st.rep.last_settled_at ? `<p class="text-[10px] font-bold text-emerald-400">✓ Payment by Company: ${st.rep.last_settled_amount || 100} cleared (${esc(fmtDT(st.rep.last_settled_at))})</p>` : ""}
      </div>
    </div>`;
  }

  root.innerHTML = `<div class="min-h-screen bg-pink-deep pb-24">
    <header class="sticky top-0 z-40 border-b border-pink-500/25 bg-[#14040d]/95 backdrop-blur-md px-3 py-2.5" style="padding-top:max(10px,env(safe-area-inset-top,10px))">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0"><img src="${esc(st.rep.avatar_url || "./crwo-care-logo.png")}" class="h-9 w-9 shrink-0 rounded-xl object-cover ring-1 ring-pink-400/70"/><div class="min-w-0"><p class="truncate text-sm font-black text-white">CRWO Care</p><p class="truncate text-[9px] font-bold text-pink-300">${st.rep.is_online ? "● Live Radar" : "○ Offline"}</p></div></div>
        <div class="flex items-center gap-1.5 shrink-0">${renderCrwoLangSelectHtml("border-pink-400/50 text-pink-200")}<button id="care-theme" class="rounded-xl border border-pink-500/40 bg-[#210715] px-2.5 py-1.5 text-xs">${st.theme === "dark" ? "☀️" : "🌙"}</button><button id="care-ref" class="rounded-xl bg-pink-600/25 border border-pink-400/40 px-2.5 py-1.5 text-xs font-black text-pink-200">↻</button></div>
      </div>
    </header>
    <main class="p-3 space-y-3">${body}</main>
    <nav class="fixed bottom-0 inset-x-0 z-40 border-t border-pink-500/25 bg-[#14040d]/95 px-2 pt-1.5" style="padding-bottom:max(8px,env(safe-area-inset-bottom,8px))">
      <div class="grid grid-cols-4 gap-1">${([["radar","📡","Radar",st.searching.length],["history","📜","History",0],["profile","👤","Rate Card",0],["wallet","💰","Wallet",flt]] as Array<[TabId,string,string,number]>).map(([id,ic,lb,b]) => `<button data-tab="${id}" class="relative flex flex-col items-center rounded-2xl py-2 text-[10px] font-black ${st.tab === id ? "bg-pink-600 text-white" : "text-pink-200/60"}"><span class="text-base leading-none">${ic}</span><span class="mt-1">${lb}</span>${b > 0 ? `<span class="absolute right-2 top-1 rounded-full bg-red-600 px-1.5 text-[8px] text-white">${b}</span>` : ""}</button>`).join("")}</div>
    </nav>
    
    ${topAlert ? `<div class="fixed inset-0 z-[99998] flex items-center justify-center bg-black/92 p-4 backdrop-blur-md">
      <div class="w-full max-w-sm rounded-3xl border-4 border-pink-500 bg-[#1a0511] p-6 text-center shadow-[0_0_50px_rgba(236,72,153,0.6)] space-y-4">
        <div class="inline-flex items-center gap-2 rounded-full bg-red-600 px-4 py-1 text-[11px] font-black uppercase tracking-wider text-white animate-pulse">🚨 Incoming Help Request</div>
        <div>
          <p class="text-xs font-black uppercase text-pink-300">By ${esc(topAlert.requester_role)} · Order: ${esc(topAlert.order_type)}</p>
          <h2 class="mt-1 text-2xl font-black text-white">${esc(topAlert.requester_name || "Live User")}</h2>
          <p class="mt-1 text-xs text-pink-200/80">📍 ${esc([topAlert.requester_city, topAlert.requester_district, topAlert.requester_state, topAlert.requester_pin].filter(Boolean).join(", ") || "Live Location")}</p>
        </div>
        <div class="rounded-2xl border border-pink-500/40 bg-black/50 p-3">
          <p class="text-[10px] font-bold uppercase text-pink-300">Order Amount</p>
          <p class="font-mono text-3xl font-black text-emerald-400">₹${Number(topAlert.order_amount || 0).toFixed(0)}</p>
          <p class="mt-0.5 text-[10px] text-amber-300 font-bold">Earn ₹${Number(st.rep.rate_per_minute_inr || 1).toFixed(0)} on Resolve (Flat / Chat)</p>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <button type="button" data-deny="${esc(topAlert.id)}" class="rounded-2xl border-2 border-slate-600 bg-slate-900 py-3.5 text-sm font-black text-slate-200">✕ DENY</button>
          <button type="button" data-acc="${esc(topAlert.id)}" class="rounded-2xl bg-gradient-to-r from-pink-600 to-rose-500 py-3.5 text-sm font-black text-white shadow-xl">✓ RESOLVE</button>
        </div>
      </div>
    </div>` : ""}
    <div id="care-toast" class="fixed bottom-20 left-1/2 -translate-x-1/2 z-[9999] rounded-xl bg-pink-600 px-4 py-2 text-xs font-black text-white shadow-2xl ${st.toastMsg ? "" : "hidden"}">${esc(st.toastMsg)}</div>
  </div>`;
  bindApp();
}

function bindAuth() {
  document.querySelectorAll<HTMLElement>("[data-amode]").forEach((b) => { b.onclick = () => { st.authMode = b.dataset.amode as any; st.err = ""; render(); }; });
  document.getElementById("care-si")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    // READ INPUT VALUES *BEFORE* calling render() (prevents empty-email Anonymous sign-in error!)
    const em = (document.getElementById("csi-em") as HTMLInputElement | null)?.value.trim() || "";
    const pw = (document.getElementById("csi-pw") as HTMLInputElement | null)?.value || "";
    if (!em || !pw) { st.err = "Please enter both email and password."; render(); return; }
    st.busy = true; st.err = ""; render();
    try {
      const r = await sb.auth.signInWithPassword({ email: em, password: pw });
      if (r.error) throw r.error;
      await loadData();
      if (!st.rep) throw new Error("No representative profile found. Please Sign Up first.");
      ensureRealtime();
    } catch (er: any) { st.err = er?.message || "Sign in failed"; }
    finally { st.busy = false; render(); }
  });
  document.getElementById("care-su")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    // READ ALL INPUT VALUES *BEFORE* calling render()!
    const nm = (document.getElementById("csu-nm") as HTMLInputElement | null)?.value.trim() || "";
    const ph = (document.getElementById("csu-ph") as HTMLInputElement | null)?.value.trim() || "";
    const em = (document.getElementById("csu-em") as HTMLInputElement | null)?.value.trim() || "";
    const stName = (document.getElementById("csu-st") as HTMLInputElement | null)?.value.trim() || "";
    const dt = (document.getElementById("csu-dt") as HTMLInputElement | null)?.value.trim() || "";
    const ct = (document.getElementById("csu-ct") as HTMLInputElement | null)?.value.trim() || "";
    const upi = (document.getElementById("csu-upi") as HTMLInputElement | null)?.value.trim() || "";
    const ac = (document.getElementById("csu-ac") as HTMLInputElement | null)?.value.trim() || "";
    const ifsc = (document.getElementById("csu-ifsc") as HTMLInputElement | null)?.value.trim().toUpperCase() || "";
    const pan = (document.getElementById("csu-pan") as HTMLInputElement | null)?.value.trim().toUpperCase() || "";
    const aad = (document.getElementById("csu-aad") as HTMLInputElement | null)?.value.replace(/\D/g, "").slice(0, 12) || "";
    const pw = (document.getElementById("csu-pw") as HTMLInputElement | null)?.value || "";
    if (!em || !pw || !nm || !ph || !upi) { st.err = "Please fill Name, Phone, Email, UPI ID & Password."; render(); return; }
    st.busy = true; st.err = ""; render();
    try {
      const r = await sb.auth.signUp({ email: em, password: pw, options: { data: { full_name: nm, phone: ph, role: "support" } } });
      if (r.error) throw r.error;
      if (!r.data.session) throw new Error("Account created! Please verify email & Sign In.");
      const reg = await sb.rpc("register_support_representative", {
        p_full_name: nm, p_phone: ph, p_email: em, p_state: stName, p_district: dt, p_city: ct, p_upi_id: upi, p_bank_account_no: ac, p_bank_ifsc: ifsc, p_pan_number: pan, p_aadhaar_number: aad,
      });
      if (reg.error) throw reg.error;
      await loadData(); ensureRealtime();
    } catch (er: any) { st.err = er?.message || "Sign up failed"; }
    finally { st.busy = false; render(); }
  });
}

function bindApp() {
  document.getElementById("sel-lang")?.addEventListener("change", (e) => setCrwoLanguage((e.target as HTMLSelectElement).value));
  document.getElementById("care-theme")?.addEventListener("click", () => { st.theme = st.theme === "dark" ? "light" : "dark"; applyTheme(); render(); });
  document.getElementById("care-ref")?.addEventListener("click", async () => { await loadData(); toast("Synced ✓"); render(); });
  document.getElementById("care-avatar-inp")?.addEventListener("change", async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file || !st.rep) return;
    toast("Uploading photo...");
    const path = `${st.rep.id}/care-${Date.now()}.jpg`;
    const up = await sb.storage.from("avatars").upload(path, file, { upsert: true });
    if (up.error) { toast(up.error.message); return; }
    const url = sb.storage.from("avatars").getPublicUrl(path).data.publicUrl;
    await sb.from("support_representatives").update({ avatar_url: url, updated_at: new Date().toISOString() }).eq("id", st.rep.id);
    await sb.from("profiles").update({ avatar_url: url }).eq("id", st.rep.id);
    st.rep.avatar_url = url;
    toast("Profile photo updated ✓");
    render();
  });
  document.getElementById("care-upi-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const upi = (document.getElementById("care-upi-inp") as HTMLInputElement)?.value.trim() || "";
    const bank_account_no = (document.getElementById("care-ac-inp") as HTMLInputElement)?.value.trim() || "";
    const bank_ifsc = (document.getElementById("care-ifsc-inp") as HTMLInputElement)?.value.trim().toUpperCase() || "";
    const pan_number = (document.getElementById("care-pan-inp") as HTMLInputElement)?.value.trim().toUpperCase() || "";
    const aadhaar_number = (document.getElementById("care-aad-inp") as HTMLInputElement)?.value.replace(/\D/g, "").slice(0, 12) || "";
    if (!upi || !upi.includes("@")) { toast("Enter a valid UPI ID (e.g. name@ybl)."); return; }
    await sb.from("support_representatives").update({ upi_id: upi, bank_account_no, bank_ifsc, pan_number, aadhaar_number, updated_at: new Date().toISOString() }).eq("id", st.rep.id);
    await sb.from("profiles").update({ upi_id: upi }).eq("id", st.rep.id);
    Object.assign(st.rep, { upi_id: upi, bank_account_no, bank_ifsc, pan_number, aadhaar_number });
    toast("Payout & KYC details saved ✓");
    render();
  });
  document.getElementById("care-out")?.addEventListener("click", async () => { await sb.auth.signOut(); st.rep = null; if (rtCh) { try { sb.removeChannel(rtCh); } catch {} rtCh = null; } render(); });
  document.getElementById("care-jend")?.addEventListener("click", () => { st.jitsiRoom = ""; render(); });
  document.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => { b.onclick = () => { st.tab = b.dataset.tab as TabId; localStorage.setItem("crwo_care_tab", st.tab); render(); }; });
  document.getElementById("care-tog")?.addEventListener("click", async () => { const r = await sb.rpc("rep_toggle_online", { p_online: !st.rep.is_online }); if (!r.error) { st.rep = r.data; await loadData(); render(); } });
  document.querySelectorAll<HTMLElement>("[data-deny]").forEach((b) => { b.onclick = async () => { await sb.rpc("rep_deny_support_ticket", { p_ticket_id: b.dataset.deny }); await loadData(); render(); }; });
  document.querySelectorAll<HTMLElement>("[data-acc]").forEach((b) => { b.onclick = async () => { const r = await sb.rpc("rep_accept_support_ticket", { p_ticket_id: b.dataset.acc }); if (r.error) toast(r.error.message); else { st.activeTicket = r.data; syncCareRingtone(); await loadActiveDetails(); render(); } }; });
  document.querySelectorAll<HTMLInputElement>("[data-pref]").forEach((c) => { c.onchange = async () => { const k = "accept_" + c.dataset.pref; await sb.from("support_representatives").update({ [k]: c.checked }).eq("id", st.rep.id); st.rep[k] = c.checked; toast("Saved ✓"); }; });
  document.querySelectorAll<HTMLElement>("[data-call]").forEach((b) => {
    b.onclick = () => {
      if (!st.activeTicket || !st.rep) return;
      const who = b.dataset.call || "User";
      const d = st.activeDetails || {};
      const isMerc = who !== "Rider" && who !== "Customer";
      const peerName = who === "Rider" ? (d.rider_name || "Rider") : (who === "Customer" ? (d.customer_name || st.activeTicket.requester_name) : (d.merchant_name || who));
      const peerPhone = who === "Rider" ? d.rider_phone : (who === "Customer" ? (d.customer_phone || st.activeTicket.requester_phone) : d.merchant_phone);
      const calleeId = who === "Rider" ? d.rider_id : (who === "Customer" ? (d.customer_id || st.activeTicket.requester_id) : d.merchant_id);
      const calleeRole = who === "Rider" ? "rider" : (who === "Customer" ? "customer" : (st.activeTicket.order_type === "grocery" ? "kirana" : "restaurant"));
      const room = String(st.activeTicket.jitsi_room || st.activeTicket.id).replace(/[^a-zA-Z0-9_-]/g, "");
      void startCrwoVoiceCall({ sb, room, orderType: st.activeTicket.order_type || "care", orderId: st.activeTicket.order_id || null, myId: st.rep.id, myName: st.rep.full_name || "CRWO Care", myRole: "care", myPhone: st.rep.phone || "", calleeId: calleeId || undefined, calleeRole, peerName, peerRole: isMerc ? calleeRole : calleeRole, peerPhone, mode: "outgoing" });
    };
  });
  document.querySelectorAll<HTMLElement>("[data-act]").forEach((b) => {
    b.onclick = async () => {
      const [act, target] = (b.dataset.act || "").split("|");
      const rule = (document.getElementById("care-rule") as HTMLSelectElement)?.value || "";
      const reason = prompt(`Message / reason for ${act.toUpperCase()} (${target}):`, rule);
      if (reason === null) return;
      const amount = (act === "penalty_charge" || act === "reschedule") ? Number(prompt("Extra charge / penalty (₹):", "50") || 0) : 0;
      let restoreAt: string | null = null;
      if (act === "temp_block" || act === "reschedule") {
        const ds = prompt("Restore / next-attempt date (YYYY-MM-DD):", new Date(Date.now() + 86400000).toISOString().slice(0, 10));
        if (ds) restoreAt = new Date(`${ds}T10:00:00+05:30`).toISOString();
      }
      const r = await sb.rpc("rep_apply_support_action", { p_ticket_id: st.activeTicket.id, p_action_rule: rule, p_action_type: act, p_target_role: target, p_reason: reason, p_amount: amount, p_restore_at: restoreAt, p_final_status: null });
      if (r.error) toast(r.error.message);
      else toast(r.data?.transfer_otp ? `Transfer OTP: ${r.data.transfer_otp}` : "Action applied ✓");
      await loadData(); await loadActiveDetails(); render();
    };
  });
  document.getElementById("care-svst")?.addEventListener("click", async () => {
    const fv = (document.getElementById("care-fst") as HTMLSelectElement)?.value;
    if (!fv) return;
    await sb.rpc("rep_apply_support_action", { p_ticket_id: st.activeTicket.id, p_action_rule: "Final Status", p_action_type: "final_status", p_target_role: "order", p_reason: `Status set to ${fv}`, p_amount: 0, p_restore_at: null, p_final_status: fv });
    toast(`Status → ${fv} ✓`); await loadActiveDetails(); render();
  });
  document.getElementById("care-chat-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = document.getElementById("care-msg-inp") as HTMLInputElement;
    const body = inp.value.trim(); if (!body) return; inp.value = "";
    await sb.from("live_support_messages").insert({ ticket_id: st.activeTicket.id, sender_id: st.rep.id, sender_role: "support", sender_name: st.rep.full_name, body });
  });
  document.getElementById("care-close-tk")?.addEventListener("click", async () => {
    if (!confirm("Close ticket & mark RESOLVED? (+1 Credit & chat cleared from live order)")) return;
    const fv = (document.getElementById("care-fst") as HTMLSelectElement)?.value || null;
    const r = await sb.rpc("rep_close_support_ticket", { p_ticket_id: st.activeTicket.id, p_final_status: fv });
    if (r.error) { toast(r.error.message); return; }
    toast(`Resolved! +₹${Number(r.data.earned_inr || 0).toFixed(0)} ✓`);
    st.activeTicket = null; st.activeDetails = null; st.activeMsgs = [];
    await loadData(); render();
  });
  const cb = document.getElementById("care-chat-box"); if (cb) cb.scrollTop = cb.scrollHeight;
}

async function boot() {
  applyTheme();
  initCrwoAutoTranslator();
  startNetworkGuard({ probeUrl: `${CONFIG.SUPABASE_URL}/rest/v1/`, accentClass: "pink", appLabel: "CRWO Care", onOnline: () => { void loadData().then(render); } });
  try { await loadData(); if (st.rep) ensureRealtime(); } catch {}
  st.ready = true;
  render();
  window.setInterval(() => { if (st.rep && st.rep.is_online && !st.activeTicket) { void loadData().then(render); } }, 5000);
  if (Capacitor.isNativePlatform()) {
    void notifyUpdaterReady();
    void runUpdaterCheck({ sb, appKey: "care", appLabel: "CRWO Care", nativeVersion: APP_VERSION, fallbackManifestUrl: VERSION_MANIFEST_URL, accentClass: "pink" });
    CapApp.addListener("appStateChange", (s) => {
      if (s.isActive) {
        void runUpdaterCheck({ sb, appKey: "care", appLabel: "CRWO Care", nativeVersion: APP_VERSION, fallbackManifestUrl: VERSION_MANIFEST_URL, accentClass: "pink" });
        if (st.rep) void loadData().then(render);
      }
    }).catch(() => {});
  }
}

window.addEventListener("pointerdown", () => unlockCareAudio(), { passive: true });
void boot();