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
  historyRich: [] as any[],
  ledger: { tickets: [] as any[], settlements: [] as any[] },
  activeTicket: null as any,
  activeDetails: null as any,
  activeMsgs: [] as any[],
  jitsiRoom: "",
  jitsiTitle: "",
  selectedRule: "",
  finalStatus: "",
  rulePickerOpen: false,
  actionModal: null as null | { act: string; target: string; rule: string; reason: string; amount: string; date: string; busy?: boolean },
  closeModalOpen: false,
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
function beep(orderType?: string) {
  try {
    unlockCareAudio();
    if (!audioCtx) return;
    const ctx = audioCtx!;
    const now = ctx.currentTime;
    const t = String(orderType || (st.searching[0]?.order_type) || "ride").toLowerCase();
    if (t === "parcel") {
      // Parcel: Extra-Loud Express Dispatch Double-Horn
      const bursts = [
        { freq: 1320, off: 0.0, dur: 0.16, gain: 0.58 },
        { freq: 990, off: 0.18, dur: 0.14, gain: 0.55 },
        { freq: 1320, off: 0.36, dur: 0.16, gain: 0.62 },
        { freq: 1760, off: 0.54, dur: 0.28, gain: 0.65 },
      ];
      for (const b of bursts) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "square"; o.frequency.setValueAtTime(b.freq, now + b.off);
        g.gain.setValueAtTime(0.001, now + b.off); g.gain.exponentialRampToValueAtTime(b.gain, now + b.off + 0.015); g.gain.exponentialRampToValueAtTime(0.001, now + b.off + b.dur);
        o.connect(g); g.connect(ctx.destination); o.start(now + b.off); o.stop(now + b.off + b.dur + 0.02);
        const o2 = ctx.createOscillator(), g2 = ctx.createGain();
        o2.type = "triangle"; o2.frequency.setValueAtTime(b.freq / 2, now + b.off);
        g2.gain.setValueAtTime(0.001, now + b.off); g2.gain.exponentialRampToValueAtTime(b.gain * 0.55, now + b.off + 0.015); g2.gain.exponentialRampToValueAtTime(0.001, now + b.off + b.dur);
        o2.connect(g2); g2.connect(ctx.destination); o2.start(now + b.off); o2.stop(now + b.off + b.dur + 0.02);
      }
      if (navigator.vibrate) navigator.vibrate([260, 80, 260, 80, 360]);
    } else if (t === "grocery" || t === "kirana") {
      // Kirana: Loud Metallic Store-Bell Triple Chime
      const notes = [
        { freq: 1046.5, off: 0.0, dur: 0.16, gain: 0.52 },
        { freq: 1568.0, off: 0.14, dur: 0.18, gain: 0.55 },
        { freq: 1318.5, off: 0.34, dur: 0.16, gain: 0.52 },
        { freq: 1760.0, off: 0.5, dur: 0.34, gain: 0.58 },
      ];
      for (const n of notes) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "sawtooth"; o.frequency.setValueAtTime(n.freq, now + n.off);
        g.gain.setValueAtTime(0.001, now + n.off); g.gain.exponentialRampToValueAtTime(n.gain, now + n.off + 0.012); g.gain.exponentialRampToValueAtTime(0.001, now + n.off + n.dur);
        o.connect(g); g.connect(ctx.destination); o.start(now + n.off); o.stop(now + n.off + n.dur + 0.02);
      }
      if (navigator.vibrate) navigator.vibrate([200, 90, 200, 90, 280]);
    } else if (t === "food") {
      // Food: Urgent Two-Tone Siren (no vibration)
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(680, now);
      o.frequency.linearRampToValueAtTime(1120, now + 0.3);
      o.frequency.linearRampToValueAtTime(680, now + 0.6);
      o.frequency.linearRampToValueAtTime(1120, now + 0.9);
      g.gain.setValueAtTime(0.001, now); g.gain.exponentialRampToValueAtTime(0.45, now + 0.03);
      g.gain.setValueAtTime(0.45, now + 0.88); g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      o.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + 0.98);
    } else {
      // Ride: Classic Temple Bell
      const partials = [
        { freq: 659.25, gain: 0.34, dur: 1.3 },
        { freq: 1318.5, gain: 0.2, dur: 1.0 },
        { freq: 1975.5, gain: 0.12, dur: 0.75 },
      ];
      for (const p of partials) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "sine"; o.frequency.setValueAtTime(p.freq, now);
        g.gain.setValueAtTime(0.001, now); g.gain.exponentialRampToValueAtTime(p.gain, now + 0.02); g.gain.exponentialRampToValueAtTime(0.0008, now + p.dur);
        o.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + p.dur + 0.05);
      }
      if (navigator.vibrate) navigator.vibrate([240, 120, 240]);
    }
  } catch {}
}
function syncCareRingtone() {
  const shouldRing = Boolean(st.rep && st.rep.is_approved && !st.rep.is_blocked && st.rep.is_online && !st.activeTicket && st.searching.length > 0);
  if (shouldRing && !ringActive) {
    ringActive = true;
    beep(st.searching[0]?.order_type);
    ringTimer = window.setInterval(() => { beep(st.searching[0]?.order_type); }, 1350);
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


let careFcmUid = "";
async function registerCareFcm(uid: string) {
  if (!uid || careFcmUid === uid || !Capacitor.isNativePlatform()) return;
  try {
    const PN = (window as any).Capacitor?.Plugins?.PushNotifications;
    if (!PN) return;
    careFcmUid = uid;
    const perm = await PN.requestPermissions();
    if (perm?.receive !== "granted") return;
    await PN.addListener("registration", async (tok: any) => {
      const val = String(tok?.value || "");
      if (!val) return;
      try { await sb.from("profiles").update({ fcm_token: val, fcm_token_updated_at: new Date().toISOString() }).eq("id", uid); } catch {}
    });
    await PN.register();
  } catch {}
}

async function loadData() {
  const sess = await sb.auth.getSession();
  const uid = sess.data.session?.user?.id;
  if (!uid) { st.rep = null; return; }
  const r = await sb.from("support_representatives").select("*").eq("id", uid).maybeSingle();
  st.rep = r.data || null;
  if (!st.rep) return;
  startDirectCallListener(sb, st.rep.id, st.rep.full_name || "CRWO Care");
  try { (window as any).CrwoNative?.setBubbleOnline?.(Boolean(st.rep.is_approved && !st.rep.is_blocked && st.rep.is_online)); } catch {}
  void registerCareFcm(st.rep.id);

  const q1 = await sb.from("live_support_tickets").select("*").eq("status", "searching").order("created_at", { ascending: true });
  const nextIds: Record<string, boolean> = {};
  st.searching = (q1.data || []).filter((tk: any) => {
    if ((tk.denied_by || []).includes(st.rep.id)) return false;
    const _ageMs = Date.now() - new Date(tk.created_at || 0).getTime();
    if (_ageMs > 5 * 60 * 1000) return false;
    if (tk.order_type === "ride" && !st.rep.accept_ride) return false;
    if (tk.order_type === "parcel" && !st.rep.accept_parcel) return false;
    if (tk.order_type === "food" && !st.rep.accept_food) return false;
    if (tk.order_type === "grocery" && !st.rep.accept_grocery) return false;
    nextIds[tk.id] = true;
    if (!lastIds[tk.id] && st.rep.is_online) { beep(tk.order_type); try { (window as any).CrwoNative?.bringToFront?.(); } catch {} }
    return true;
  });
  lastIds = nextIds;
  syncCareRingtone();

  const [q2, richRes, ledRes] = await Promise.all([
    sb.from("live_support_tickets").select("*").eq("representative_id", st.rep.id).order("created_at", { ascending: false }).limit(80),
    sb.rpc("get_rep_ticket_history_details"),
    sb.rpc("get_rep_wallet_ledger"),
  ]);
  const mine = q2.data || [];
  st.history = mine.filter((x: any) => x.status === "closed");
  if (!richRes.error && Array.isArray(richRes.data)) {
    const rawMap: Record<string, any> = {};
    st.history.forEach((x: any) => { rawMap[x.id] = x; });
    st.historyRich = richRes.data.map((r: any) => {
      const fb = rawMap[r.id] || {};
      return {
        ...fb,
        ...r,
        action_rule: r.action_rule || fb.action_rule || "",
        action_reason: r.action_reason || fb.action_reason || "",
        action_type: r.action_type || fb.action_type || "",
        final_order_status: r.final_order_status || fb.final_order_status || "",
      };
    });
  } else {
    st.historyRich = st.history;
  }
  if (!ledRes.error && ledRes.data) {
    st.ledger = {
      tickets: Array.isArray(ledRes.data.tickets) ? ledRes.data.tickets : [],
      settlements: Array.isArray(ledRes.data.settlements) ? ledRes.data.settlements : [],
    };
  }
  const open = mine.find((x: any) => x.status === "assigned");
  if (open && (!st.activeTicket || st.activeTicket.id !== open.id)) {
    st.activeTicket = open;
    st.selectedRule = open.action_rule || (RULES[open.order_type] || RULES.ride)[0] || "";
    st.finalStatus = open.final_order_status || "";
    st.rulePickerOpen = false;
    st.actionModal = null;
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
    .on("postgres_changes", { event: "*", schema: "public", table: "support_settlements", filter: `representative_id=eq.${st.rep.id}` }, async () => { await loadData(); render(); })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "live_support_messages" }, (p: any) => {
      if (st.activeTicket && p.new.ticket_id === st.activeTicket.id && !st.activeMsgs.some((x) => x.id === p.new.id)) { st.activeMsgs.push(p.new); render(); }
    })
    .subscribe();
}

function actionBadgeHtml(actType?: string): string {
  const t = String(actType || "").toLowerCase();
  if (!t) return `<span class="rounded-full border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-0.5 text-[9px] font-black uppercase text-emerald-300">✓ RESOLVED</span>`;
  if (t.includes("perm_block")) return `<span class="rounded-full bg-red-600 px-2.5 py-0.5 text-[9px] font-black uppercase text-white">⛔ PERM BLOCK</span>`;
  if (t.includes("temp_block")) return `<span class="rounded-full bg-orange-500 px-2.5 py-0.5 text-[9px] font-black uppercase text-slate-950">⏳ TEMP BLOCK</span>`;
  if (t.includes("penalty")) return `<span class="rounded-full bg-amber-400 px-2.5 py-0.5 text-[9px] font-black uppercase text-slate-950">💸 PENALTY</span>`;
  if (t.includes("warning")) return `<span class="rounded-full border border-yellow-400/70 bg-yellow-500/25 px-2.5 py-0.5 text-[9px] font-black uppercase text-yellow-200">⚠️ WARNING</span>`;
  if (t.includes("cancel")) return `<span class="rounded-full bg-rose-700 px-2.5 py-0.5 text-[9px] font-black uppercase text-white">✕ CANCELLED</span>`;
  if (t.includes("transfer")) return `<span class="rounded-full bg-sky-500 px-2.5 py-0.5 text-[9px] font-black uppercase text-slate-950">🔄 TRANSFER</span>`;
  if (t.includes("reschedule")) return `<span class="rounded-full bg-fuchsia-600 px-2.5 py-0.5 text-[9px] font-black uppercase text-white">📅 RESCHEDULE</span>`;
  return `<span class="rounded-full bg-pink-600 px-2.5 py-0.5 text-[9px] font-black uppercase text-white">${esc(t.replace(/_/g, " "))}</span>`;
}

function renderAuth(): string {
  return `<div class="min-h-screen bg-pink-deep flex items-center justify-center p-4">
    <div class="bg-card w-full max-w-sm rounded-3xl border border-pink-500/45 bg-[#210715] p-6 shadow-2xl space-y-4">
      <div class="text-center space-y-2">
        <img src="./crwo-care-logo.png" alt="CRWO Care" class="mx-auto h-20 w-20 rounded-2xl object-contain ring-2 ring-pink-400/70 shadow-lg"/>
        <div>
          <p class="text-[10px] font-black uppercase tracking-[0.2em] text-pink-300">Support Representative</p>
          <h1 class="text-2xl font-black text-white">CRWO Care</h1>
          <p class="text-xs text-pink-200/80">Live Radar · Private Call · ₹1/Chat Rate Card</p>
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
        <div class="bg-sub rounded-xl border border-blue-500/35 bg-blue-950/35 p-2.5"><p class="text-[9px] text-blue-300 font-black uppercase">Customer</p><p class="font-bold text-white truncate">${esc(d.customer_name || t.requester_name)}</p><p class="font-mono text-blue-200">${esc(d.customer_phone || t.requester_phone)}</p></div>
        <div class="bg-sub rounded-xl border border-emerald-500/35 bg-emerald-950/35 p-2.5"><p class="text-[9px] text-emerald-300 font-black uppercase">Rider</p><p class="font-bold text-white truncate">${esc(d.rider_name || "—")}</p><p class="font-mono text-emerald-200">${esc(d.rider_phone || "—")}</p></div>
        <div class="bg-sub rounded-xl border border-amber-500/30 bg-[#14040d] p-2.5"><p class="text-[9px] text-amber-300 font-black">ORDER FARE</p><p class="font-mono text-lg font-black text-emerald-400">₹${Number(d.fare || t.order_amount || 0).toFixed(0)}</p></div>
        <div class="bg-sub rounded-xl border border-pink-500/30 bg-[#14040d] p-2.5"><p class="text-[9px] text-pink-300 font-black">TOTAL DIST.</p><p class="font-mono text-lg font-black text-pink-200">${(Number(d.distance_km || 0) + Number(d.pickup_distance_km || 0)).toFixed(1)} km</p></div>
      </div>`
    : isParcel
    ? `<div class="grid grid-cols-2 gap-2">
        <div class="bg-sub rounded-xl border border-blue-500/35 bg-blue-950/35 p-2.5"><p class="text-[9px] text-blue-300 font-black">CUSTOMER</p><p class="font-bold text-white truncate">${esc(d.customer_name || t.requester_name)}</p><p class="font-mono text-blue-200">${esc(d.customer_phone || t.requester_phone)}</p></div>
        <div class="bg-sub rounded-xl border border-emerald-500/35 bg-emerald-950/35 p-2.5"><p class="text-[9px] text-emerald-300 font-black">RIDER</p><p class="font-bold text-white truncate">${esc(d.rider_name || "—")}</p><p class="font-mono text-emerald-200">${esc(d.rider_phone || "—")}</p></div>
        <div class="bg-sub rounded-xl border border-amber-500/30 bg-[#14040d] p-2.5"><p class="text-[9px] text-amber-300 font-black">OTP P / D</p><p class="font-mono font-black text-white">${esc(d.pickup_otp || "—")} / ${esc(d.drop_otp || "—")}</p></div>
        <div class="bg-sub rounded-xl border border-pink-500/30 bg-[#14040d] p-2.5"><p class="text-[9px] text-pink-300 font-black">FARE / WT</p><p class="font-mono font-black text-emerald-400">₹${Number(d.fare || t.order_amount || 0).toFixed(0)} · ${esc(d.weight_kg || "?")}kg</p></div>
      </div>
      ${d.transfer_status === "searching" ? `<div class="rounded-xl border border-amber-400/60 bg-amber-950/40 p-2.5 text-amber-200"><p class="font-black">🔄 Transfer OTP: ${esc(d.transfer_otp || "—")}</p><button type="button" data-act="transfer_waive|rider" class="mt-2 w-full rounded-lg bg-red-600 py-1.5 text-[10px] font-black text-white">No Rider → Auto-Reschedule (₹0 Fee)</button></div>` : ""}`
    : `<div class="grid grid-cols-3 gap-1.5 text-[10px]">
        <div class="bg-sub rounded-xl border border-blue-500/35 bg-blue-950/35 p-2"><p class="text-blue-300 font-black">CUST</p><p class="font-bold truncate text-white">${esc(d.customer_name || t.requester_name)}</p><p class="font-mono text-blue-200 truncate">${esc(d.customer_phone || "")}</p></div>
        <div class="bg-sub rounded-xl border border-emerald-500/35 bg-emerald-950/35 p-2"><p class="text-emerald-300 font-black">RIDER</p><p class="font-bold truncate text-white">${esc(d.rider_name || "—")}</p><p class="font-mono text-emerald-200 truncate">${esc(d.rider_phone || "")}</p></div>
        <div class="bg-sub rounded-xl border border-amber-500/35 bg-amber-950/35 p-2"><p class="text-amber-300 font-black">${mLbl}</p><p class="font-bold truncate text-white">${esc(d.merchant_name || "—")}</p><p class="font-mono text-amber-200 truncate">${esc(d.merchant_phone || "")}</p></div>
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

  return `<div class="bg-card rounded-3xl border border-pink-500/60 bg-gradient-to-b from-[#2b091e] via-[#1b0614] to-[#12040e] p-3.5 space-y-3 text-xs shadow-2xl">
    <div class="flex flex-wrap justify-between items-center gap-2 border-b border-pink-500/30 pb-2.5">
      <div><p class="text-[9px] font-black uppercase text-pink-300">● ACTIVE · ${esc(t.ticket_code)}</p><h3 class="text-sm font-black text-white">${esc(String(t.order_type).toUpperCase())} · ${esc(d.order_code || t.order_code || "")} · <span class="text-emerald-400">₹${Number(d.fare || t.order_amount || 0).toFixed(0)}</span></h3></div>
      <div class="flex gap-1.5">
        <button data-call="Customer" class="rounded-xl bg-blue-600 px-2.5 py-1.5 text-[10px] font-black text-white">📞 Cust</button>
        ${d.rider_id ? `<button data-call="Rider" class="rounded-xl bg-emerald-500 px-2.5 py-1.5 text-[10px] font-black text-slate-950">📞 Rider</button>` : ""}
        ${isComm ? `<button data-call="${mLbl}" class="rounded-xl bg-amber-400 px-2.5 py-1.5 text-[10px] font-black text-slate-950">📞 ${mLbl}</button>` : ""}
      </div>
    </div>
    ${sheet}
    <div class="space-y-1.5">
      <div class="flex items-center justify-between">
        <label class="text-[10px] font-black uppercase tracking-wider text-pink-300">🎯 Select Action Rule / Issue Type</label>
        <span class="rounded-full bg-fuchsia-500/25 border border-fuchsia-400/50 px-2 py-0.5 text-[8px] font-black text-fuchsia-200 uppercase">Required</span>
      </div>
      <button id="care-rule-btn" type="button" class="care-rule-trigger w-full rounded-2xl px-3.5 py-3 text-left flex items-center justify-between gap-2 transition active:scale-[0.99]">
        <div class="min-w-0">
          <p class="text-[9px] font-black uppercase tracking-widest text-pink-200/80">Selected Rule</p>
          <p class="truncate text-xs font-black text-white">${esc(st.selectedRule || t.action_rule || rules[0])}</p>
        </div>
        <span class="shrink-0 rounded-xl bg-pink-500/35 border border-pink-300/60 px-2.5 py-1 text-[10px] font-black text-white">Change ▾</span>
      </button>
    </div>
    <div class="grid ${isComm ? "grid-cols-3" : "grid-cols-2"} gap-1.5 text-[10px]">${btns}</div>
    ${isComm ? `<div class="space-y-1.5 pt-1 rounded-2xl border border-fuchsia-500/40 bg-gradient-to-r from-[#260725] to-[#130b2d] p-2.5">
      <div class="flex items-center justify-between">
        <span class="text-[9px] font-black uppercase text-fuchsia-200">📦 Final Order Status</span>
        <button id="care-svst" type="button" class="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-3 py-1 text-[10px] font-black text-slate-950 shadow">Save Status</button>
      </div>
      <div class="grid grid-cols-2 gap-1.5 text-[10px]">
        ${([["prepared","📦 Packed"],["picked_up","🛵 Collected"],["delivered","✅ Delivered"],["cancelled","✕ Cancelled"]] as const).map(([v, lbl]) =>
          `<button type="button" data-care-fst="${v}" class="rounded-xl py-2 font-black border transition ${st.finalStatus === v ? "border-emerald-300 bg-gradient-to-r from-pink-600 to-fuchsia-600 text-white shadow-lg" : "border-pink-500/30 bg-[#1a061b] text-pink-200/80"}">${lbl}</button>`
        ).join("")}
      </div>
    </div>` : ""}
    <div class="rounded-2xl border border-fuchsia-500/45 bg-gradient-to-b from-[#1a0720] to-[#0f0618] overflow-hidden shadow-lg">
      <div class="flex items-center justify-between bg-gradient-to-r from-pink-700/45 to-violet-700/45 px-3 py-1.5 border-b border-pink-500/25">
        <span class="text-[10px] font-black uppercase text-pink-200">💬 Private Live Chat</span>
        <span class="text-[9px] font-bold text-emerald-300">● Connected</span>
      </div>
      <div id="care-chat-box" class="max-h-52 overflow-y-auto p-3 space-y-2">
        ${st.activeMsgs.map((m) => {
          const mine = m.sender_id === st.rep.id;
          return `<div style="display:flex;justify-content:${mine ? "flex-end" : "flex-start"};margin:4px 0;"><div style="max-width:85%;padding:8px 12px;border-radius:16px;font-size:12px;font-weight:700;line-height:1.35;color:#ffffff;background:${mine ? "linear-gradient(135deg,#db2777,#f43f5e)" : "linear-gradient(135deg,#2563eb,#0ea5e9)"};box-shadow:0 3px 10px rgba(0,0,0,0.35);"><div style="font-size:9px;opacity:0.8;margin-bottom:2px;text-transform:uppercase;">${esc(m.sender_name || (mine ? "Care" : "User"))}</div><div>${esc(m.body)}</div></div></div>`;
        }).join("") || `<p class="py-5 text-center text-pink-200/55">Private chat started. Type your reply below.</p>`}
      </div>
      <form id="care-chat-form" class="flex gap-2 border-t border-pink-500/30 bg-[#190517] p-2.5">
        <input id="care-msg-inp" required placeholder="Type reply message..." class="care-chat-inp min-w-0 flex-1 rounded-xl px-3.5 py-2.5 text-xs outline-none"/>
        <button type="submit" class="rounded-xl bg-gradient-to-r from-pink-600 via-rose-500 to-fuchsia-600 px-4 py-2.5 font-black text-white keep-white shadow-lg">Send</button>
      </form>
    </div>
    <button id="care-close-tk" type="button" class="w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 py-3 font-black text-slate-950 shadow-xl">✓ Close Ticket &amp; Mark Resolved (+₹1 Credit)</button>
  </div>
  ${st.rulePickerOpen ? `
    <div id="care-rule-ov" class="care-modal-backdrop">
      <div class="care-modal-card p-4 space-y-3">
        <div class="flex items-center justify-between border-b border-pink-500/35 pb-2.5">
          <div>
            <p class="text-[9px] font-black uppercase tracking-widest text-pink-300">🎯 ${esc(String(t.order_type).toUpperCase())} RULES</p>
            <h3 class="text-sm font-black text-white">Select Action Rule / Issue</h3>
          </div>
          <button id="care-rule-x" type="button" class="rounded-xl border border-pink-400/50 bg-pink-600/25 px-3 py-1.5 text-[11px] font-black text-white">✕ Close</button>
        </div>
        <div class="space-y-2 max-h-[60vh] overflow-y-auto pr-0.5">
          ${rules.map((r, i) => {
            const cur = (st.selectedRule || t.action_rule || rules[0]) === r;
            const palette = ["from-rose-900/80 to-pink-950/90 border-rose-400/55","from-fuchsia-900/80 to-purple-950/90 border-fuchsia-400/55","from-indigo-900/80 to-slate-950/90 border-sky-400/55","from-amber-900/75 to-stone-950/90 border-amber-400/55"][i % 4];
            return `<button type="button" data-pick-rule="${esc(r)}" class="w-full rounded-2xl border p-3 text-left text-xs font-bold flex items-center justify-between gap-2 transition active:scale-[0.98] ${cur ? "border-emerald-300 bg-gradient-to-r from-pink-600 via-fuchsia-600 to-emerald-600 text-white shadow-xl" : `bg-gradient-to-r ${palette} text-pink-50`}">
              <span class="leading-snug">${i + 1}. ${esc(r)}</span>
              ${cur ? `<span class="shrink-0 rounded-full bg-white/25 px-2 py-0.5 text-[10px] font-black text-white">✓</span>` : `<span class="shrink-0 text-pink-300/70">›</span>`}
            </button>`;
          }).join("")}
        </div>
      </div>
    </div>` : ""}
  ${st.actionModal ? (() => {
    const am = st.actionModal;
    const isPerm = am.act.includes("perm");
    const isTemp = am.act.includes("temp");
    const isPen = am.act === "penalty_charge";
    const isResch = am.act === "reschedule";
    const isCanc = am.act.includes("cancel");
    const hdrGrad = isPerm ? "from-red-600 to-rose-700" : isTemp ? "from-orange-500 to-amber-600" : isPen ? "from-amber-400 to-orange-500" : isCanc ? "from-rose-700 to-pink-700" : isResch ? "from-fuchsia-600 to-pink-600" : "from-blue-600 to-emerald-500";
    const btnGrad = isPerm ? "from-red-600 to-rose-600 text-white" : isTemp ? "from-orange-500 to-amber-500 text-slate-950" : isPen ? "from-amber-400 to-yellow-300 text-slate-950" : "from-pink-600 via-fuchsia-600 to-emerald-500 text-white";
    return `<div id="care-act-ov" class="care-modal-backdrop">
      <form id="care-act-form" class="care-modal-card p-4 space-y-3 text-xs">
        <div class="rounded-2xl bg-gradient-to-r ${hdrGrad} p-3 flex items-center justify-between gap-2 shadow-lg">
          <div class="min-w-0">
            <p class="text-[9px] font-black uppercase tracking-widest text-white/90">TARGET: ${esc(am.target.toUpperCase())}</p>
            <h3 class="text-sm font-black text-white">${esc(am.act.replace(/_/g, " ").toUpperCase())}</h3>
          </div>
          <button id="care-act-x" type="button" class="shrink-0 rounded-xl bg-black/30 px-2.5 py-1 text-[11px] font-black text-white">✕</button>
        </div>
        <div class="rounded-2xl border border-amber-400/55 bg-gradient-to-r from-amber-950/60 to-fuchsia-950/60 px-3 py-2">
          <p class="text-[9px] font-black uppercase text-amber-300">🎯 Selected Action Rule</p>
          <p class="text-xs font-black text-white">${esc(am.rule || "General Resolution")}</p>
        </div>
        <div class="space-y-1">
          <label class="text-[10px] font-black uppercase text-pink-200">💬 Message / Reason (Displayed in App)</label>
          <textarea id="care-act-reason" rows="3" required placeholder="Type clear message to display..." class="care-modal-inp">${esc(am.reason)}</textarea>
        </div>
        ${(isPen || isResch) ? `<div class="space-y-1">
          <label class="text-[10px] font-black uppercase text-amber-300">₹ Extra Charge / Penalty Amount</label>
          <input id="care-act-amt" type="number" min="0" step="1" value="${esc(am.amount)}" class="care-modal-inp font-mono"/>
        </div>` : ""}
        ${(isTemp || isResch) ? `<div class="space-y-1">
          <label class="text-[10px] font-black uppercase text-emerald-300">📅 ${isTemp ? "Restore Date" : "Next Attempt Date"}</label>
          <input id="care-act-date" type="date" value="${esc(am.date)}" class="care-modal-inp font-mono"/>
        </div>` : ""}
        <div class="grid grid-cols-2 gap-2 pt-1">
          <button id="care-act-can" type="button" class="rounded-2xl border border-pink-400/40 bg-slate-900/80 py-3 font-black text-pink-100">Cancel</button>
          <button type="submit" ${am.busy ? "disabled" : ""} class="rounded-2xl bg-gradient-to-r ${btnGrad} py-3 font-black shadow-xl disabled:opacity-50">${am.busy ? "Applying..." : "✓ Apply Action"}</button>
        </div>
      </form>
    </div>`;
  })() : ""}
  ${st.closeModalOpen ? `
    <div id="care-cls-ov" class="care-modal-backdrop">
      <div class="care-modal-card p-5 space-y-3 text-center">
        <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-400 text-2xl shadow-lg">✓</div>
        <h3 class="text-base font-black text-white">Close Ticket &amp; Mark Resolved?</h3>
        <div class="rounded-2xl border border-amber-400/50 bg-amber-950/40 px-3 py-2 text-left">
          <p class="text-[9px] font-black uppercase text-amber-300">🎯 Action Rule Recorded</p>
          <p class="text-xs font-bold text-white">${esc(st.selectedRule || t.action_rule || "General Resolution")}</p>
        </div>
        <p class="text-[11px] text-pink-200/85">+₹1 will be credited to your wallet &amp; live chat will clear from the order screen.</p>
        <div class="grid grid-cols-2 gap-2 pt-1">
          <button id="care-cls-no" type="button" class="rounded-2xl border border-pink-400/40 bg-slate-900 py-3 text-xs font-black text-pink-100">Keep Open</button>
          <button id="care-cls-yes" type="button" class="rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 py-3 text-xs font-black text-slate-950 shadow-xl">✓ Yes, Resolve (+₹1)</button>
        </div>
      </div>
    </div>` : ""}`;
}

function renderRadarTab(): string {
  if (st.activeTicket) return renderWorkspace();
  const nextReq = st.searching.length > 0 ? st.searching[0] : null;
  const isOn = Boolean(st.rep.is_online);
  return `
    <!-- 1. Rep Profile Header + Rating + Instant Online/Offline Toggle -->
    <div class="bg-card rounded-3xl border border-pink-500/45 bg-gradient-to-r from-[#260719] via-[#1c0716] to-[#170a24] p-3.5 shadow-xl">
      <div class="flex items-center justify-between gap-2.5">
        <div class="flex items-center gap-2.5 min-w-0">
          ${st.rep.avatar_url
            ? `<img src="${esc(st.rep.avatar_url)}" class="h-12 w-12 shrink-0 rounded-2xl object-cover ring-2 ${isOn ? "ring-emerald-400" : "ring-pink-400/50"} shadow-lg"/>`
            : `<div class="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-600 to-rose-500 text-base font-black text-white keep-white ring-2 ${isOn ? "ring-emerald-400" : "ring-pink-400/40"}">${esc(String(st.rep.full_name || "C").slice(0, 2).toUpperCase())}</div>`}
          <div class="min-w-0">
            <p class="truncate text-sm font-black text-white">${esc(st.rep.full_name || "Representative")}</p>
            <p class="truncate font-mono text-[10px] text-pink-200">${esc(st.rep.phone || "")}</p>
            <div class="mt-0.5 flex items-center gap-1.5">
              <span class="rounded-full bg-amber-400/20 border border-amber-400/50 px-2 py-0.5 text-[9px] font-black text-amber-300">★ ${Number(st.rep.rating_avg || 5).toFixed(1)}</span>
              <span class="text-[9px] font-bold ${isOn ? "text-emerald-400" : "text-slate-400"}">${isOn ? "● Online" : "○ Offline"}</span>
            </div>
          </div>
        </div>
        <button id="care-tog" type="button" class="shrink-0 flex flex-col items-center justify-center rounded-2xl px-3.5 py-2 text-[10px] font-black transition shadow-lg ${isOn ? "bg-emerald-500 text-slate-950" : "bg-slate-700 text-slate-200 keep-white"}">
          <span class="text-xs leading-none">${isOn ? "ON" : "OFF"}</span>
          <span class="mt-0.5 text-[8px] uppercase tracking-wider">${isOn ? "Tap Offline" : "Go Online"}</span>
        </button>
      </div>
    </div>

    <!-- 2. Full-Width Today's Total Earning Badge -->
    <div class="w-full rounded-3xl border border-emerald-400/50 bg-gradient-to-r from-pink-700 via-fuchsia-700 to-emerald-600 p-4 text-center shadow-xl keep-white">
      <p class="text-[10px] font-black uppercase tracking-[0.2em] text-pink-100">Today's Total Earning</p>
      <p class="mt-0.5 font-mono text-4xl font-black tracking-tight text-white drop-shadow">₹${Number(st.rep.earnings_today || 0).toFixed(0)}</p>
      <p class="mt-0.5 text-[10px] font-bold text-emerald-100">Flat ₹${Number(st.rep.rate_per_minute_inr || 1).toFixed(0)} / Resolved Chat · Floating: ${Number(st.rep.floating_tickets || 0)}/100</p>
    </div>

    <!-- 3. Radar Title + Pure Circle-Only Scanning Animation (NO Antenna!) -->
    <div class="bg-card rounded-3xl border border-pink-500/45 bg-[#1b0513] px-4 py-5 text-center space-y-2 shadow-xl">
      <p class="text-sm font-black uppercase tracking-[0.18em] text-pink-300">Radar</p>
      <p class="text-[11px] font-bold ${isOn ? "text-emerald-300" : "text-slate-400"}">${isOn ? "Scanning live requests..." : "Turn ON toggle above to scan"}</p>
      <div class="crwo-radar-stage">
        <div class="crwo-radar-static-ring" style="width:128px;height:128px;"></div>
        <div class="crwo-radar-static-ring" style="width:76px;height:76px;"></div>
        ${isOn ? `<div class="crwo-radar-sweep"></div><span class="crwo-pink-ring"></span><span class="crwo-pink-ring crwo-pink-r2"></span><span class="crwo-pink-ring crwo-pink-r3"></span><div class="crwo-radar-core"></div>` : `<div class="crwo-radar-core-off"></div>`}
      </div>
      <p class="text-[10px] text-pink-200/65">Accepting: ${[st.rep.accept_ride ? "Ride" : "", st.rep.accept_parcel ? "Parcel" : "", st.rep.accept_food ? "Food" : "", st.rep.accept_grocery ? "Kirana" : ""].filter(Boolean).join(" · ") || "None"}</p>
    </div>

    <!-- 4. Incoming Request INLINE Below Radar (NO Overlay, Strictly 1 at a Time!) -->
    ${nextReq ? `
      <div class="bg-card rounded-3xl border-2 border-pink-400 bg-gradient-to-b from-[#2f0820] to-[#1a0513] p-4 space-y-3 text-xs shadow-[0_0_30px_rgba(236,72,153,0.35)]">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <span class="rounded-full bg-red-600 px-2.5 py-0.5 text-[9px] font-black uppercase text-white keep-white animate-pulse">🚨 LIVE 1 / ${st.searching.length}</span>
            <span class="rounded-full bg-pink-500/25 border border-pink-400/50 px-2.5 py-0.5 text-[9px] font-black uppercase text-pink-200">by ${esc(nextReq.requester_role)}</span>
          </div>
          <span class="rounded-full bg-amber-400/20 border border-amber-400/50 px-2.5 py-0.5 text-[9px] font-black uppercase text-amber-300">${esc(nextReq.order_type)}</span>
        </div>
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-base font-black text-white truncate">${esc(nextReq.requester_name || "Live User")}</p>
            <p class="mt-0.5 text-[11px] text-pink-200/80">📍 ${esc([nextReq.requester_city, nextReq.requester_district, nextReq.requester_state, nextReq.requester_pin].filter(Boolean).join(", ") || "Live Order Location")}</p>
            ${nextReq.order_code ? `<p class="mt-0.5 font-mono text-[10px] text-slate-300">Order: ${esc(nextReq.order_code)}</p>` : ""}
          </div>
          <div class="text-right shrink-0">
            <p class="text-[9px] font-bold uppercase text-emerald-300">Order Amt</p>
            <p class="font-mono text-2xl font-black text-emerald-400">₹${Number(nextReq.order_amount || 0).toFixed(0)}</p>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2.5 pt-1">
          <button type="button" data-deny="${esc(nextReq.id)}" class="rounded-2xl border border-slate-500/70 bg-slate-800/80 py-3 text-xs font-black text-slate-200 keep-white">✕ Deny</button>
          <button type="button" data-acc="${esc(nextReq.id)}" class="rounded-2xl bg-gradient-to-r from-pink-600 to-rose-500 py-3 text-xs font-black text-white keep-white shadow-lg">✓ Resolve →</button>
        </div>
      </div>`
    : `<div class="rounded-2xl border border-dashed border-pink-500/30 bg-[#1a0513]/60 py-6 text-center text-xs text-pink-200/55">No pending requests right now. Next request will appear right here below the radar.</div>`}`;
}

function renderHistoryTab(): string {
  const list = st.historyRich.length > 0 ? st.historyRich : st.history;
  if (list.length === 0) return `<p class="py-10 text-center text-xs text-pink-200/55">No resolved tickets yet.</p>`;
  return list.map((h) => {
    const isComm = h.order_type === "food" || h.order_type === "grocery";
    const mLbl = h.order_type === "grocery" ? "Kirana" : "Restaurant";
    const hasParties = Boolean(h.customer_name || h.rider_name || h.merchant_name);
    const cols = isComm && h.merchant_name ? "grid-cols-3" : (h.rider_name ? "grid-cols-2" : "grid-cols-1");
    return `<div class="bg-card rounded-2xl border border-pink-500/40 bg-gradient-to-b from-[#250719] to-[#170512] p-3.5 text-xs space-y-2.5 shadow-lg">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-mono font-black text-pink-300">${esc(h.ticket_code)}</span>
            <span class="rounded-full bg-pink-500/20 px-2 py-0.5 text-[9px] font-black uppercase text-pink-200">${esc(h.order_type)}</span>
            ${actionBadgeHtml(h.action_type)}
          </div>
          <p class="mt-1 text-[10px] text-slate-300">${esc(fmtDT(h.closed_at))} · ${fmtDur(h.duration_seconds)}${h.rating ? ` · ★${h.rating}` : ""}</p>
        </div>
        <div class="text-right shrink-0">
          <p class="font-mono text-sm font-black text-emerald-400">₹${Number(h.order_amount || 0).toFixed(0)}</p>
          <p class="text-[9px] font-black text-pink-300">Earned +₹${Number(h.earned_inr || 1).toFixed(0)}</p>
        </div>
      </div>

      ${hasParties ? `<div class="grid ${cols} gap-1.5 text-[10px]">
        ${h.customer_name ? `<div class="bg-sub rounded-xl border border-blue-500/35 bg-blue-950/35 p-2 min-w-0"><p class="text-[8px] font-black uppercase text-blue-300">Customer</p><p class="font-bold text-white truncate">${esc(h.customer_name)}</p><p class="font-mono text-blue-200 truncate">${esc(h.customer_phone || "—")}</p></div>` : ""}
        ${h.rider_name ? `<div class="bg-sub rounded-xl border border-emerald-500/35 bg-emerald-950/35 p-2 min-w-0"><p class="text-[8px] font-black uppercase text-emerald-300">Rider</p><p class="font-bold text-white truncate">${esc(h.rider_name)}</p><p class="font-mono text-emerald-200 truncate">${esc(h.rider_phone || "—")}</p></div>` : ""}
        ${h.merchant_name ? `<div class="bg-sub rounded-xl border border-amber-500/35 bg-amber-950/35 p-2 min-w-0"><p class="text-[8px] font-black uppercase text-amber-300">${mLbl}</p><p class="font-bold text-white truncate">${esc(h.merchant_name)}</p><p class="font-mono text-amber-200 truncate">${esc(h.merchant_phone || "—")}</p></div>` : ""}
      </div>` : `<p class="font-bold text-white">${esc(h.requester_name)} (${esc(h.requester_role)}) · ${esc(h.requester_phone || "")}</p>`}

      <div class="rounded-2xl border border-fuchsia-400/55 bg-gradient-to-r from-[#3b0764]/85 via-[#4c0519]/80 to-[#1e1b4b]/85 px-3 py-2 text-[10px] space-y-1 shadow">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="rounded-md bg-amber-400 px-1.5 py-0.5 text-[8px] font-black uppercase text-slate-950">ACTION RULE</span>
          <span class="font-black text-amber-200">${esc(h.action_rule || "General Resolve / No Rule Selected")}</span>
        </div>
        ${h.action_reason ? `<p class="text-pink-100 leading-snug"><b class="text-pink-300">Reason:</b> ${esc(h.action_reason)}</p>` : ""}
      </div>
      ${h.final_order_status ? `<p class="text-[10px] font-bold text-emerald-300">Final Order Status: <span class="uppercase">${esc(h.final_order_status)}</span></p>` : ""}
    </div>`;
  }).join("");
}

function renderWalletTab(): string {
  const flt = Number(st.rep.floating_tickets || 0);
  const deliv = st.history.filter((h) => h.final_order_status === "delivered").length;
  const canc = st.history.filter((h) => h.final_order_status === "cancelled").length;

  // Build chronological ledger combining tickets (+₹1 RED) and settlements (-₹XX GREEN CREDITED)
  const combined = [
    ...(st.ledger.tickets || []).map((t: any) => ({ ...t, ts: new Date(t.created_at || 0).getTime() })),
    ...(st.ledger.settlements || []).map((s: any) => ({ ...s, ts: new Date(s.created_at || 0).getTime() })),
  ].sort((a, b) => a.ts - b.ts);

  let running = 0;
  let totalCredited = 0;
  let totalEarned = 0;
  const withBal = combined.map((item) => {
    const amt = Number(item.amount || 0);
    if (item.entry_type === "ticket") {
      running += amt;
      totalEarned += amt;
    } else {
      running = Math.max(0, running - amt);
      totalCredited += amt;
    }
    return { ...item, balAfter: running };
  }).reverse();

  return `<div class="space-y-3 text-xs">
    <div class="grid grid-cols-3 gap-2 text-center">
      <div class="bg-card rounded-2xl border border-pink-500/40 bg-[#210715] p-3"><p class="text-[9px] text-pink-300 font-bold">RESOLVED</p><p class="font-mono text-2xl font-black text-white">${st.history.length}</p></div>
      <div class="bg-card rounded-2xl border border-emerald-500/40 bg-[#210715] p-3"><p class="text-[9px] text-emerald-300 font-bold">DELIVERED</p><p class="font-mono text-2xl font-black text-emerald-400">${deliv}</p></div>
      <div class="bg-card rounded-2xl border border-red-500/40 bg-[#210715] p-3"><p class="text-[9px] text-red-300 font-bold">CANCELLED</p><p class="font-mono text-2xl font-black text-red-400">${canc}</p></div>
    </div>

    <div class="bg-card rounded-3xl border border-emerald-500/35 bg-[#210715] p-4 space-y-2"><p class="text-[10px] font-black uppercase text-emerald-300">Earnings Summary</p>
      <div class="grid grid-cols-4 gap-1.5 text-center">${[["TODAY", st.rep.earnings_today], ["WEEK", st.rep.earnings_week], ["MONTH", st.rep.earnings_month], ["YEAR", st.rep.earnings_year]].map(([l, v]) => `<div class="bg-sub rounded-xl bg-[#14040d] p-2"><p class="text-[8px] text-slate-400">${l}</p><p class="font-mono font-black text-emerald-400">₹${Number(v || 0).toFixed(0)}</p></div>`).join("")}</div>
    </div>

    <!-- Floating Cash Window -->
    <div class="bg-card rounded-3xl border border-pink-500/60 bg-gradient-to-b from-[#2c091c] to-[#17040f] p-4 space-y-3 shadow-xl">
      <div class="flex justify-between items-center">
        <div>
          <p class="text-[10px] font-black uppercase text-pink-300">Floating Cash Window</p>
          <p class="text-[10px] text-slate-300">Each ticket adds <span class="font-black text-red-400">+₹1</span> · Company pay deducts in <span class="font-black text-emerald-400">Green</span></p>
        </div>
        <span class="rounded-full px-3 py-1 font-mono text-xs font-black ${flt >= 100 ? "bg-emerald-500 text-slate-950" : "bg-red-600 text-white keep-white"}">₹${flt} DUE</span>
      </div>
      <div class="grid grid-cols-2 gap-2 text-center">
        <div class="rounded-2xl border border-red-500/40 bg-red-950/35 p-2.5">
          <p class="text-[9px] font-black uppercase text-red-300">Total Added (+1)</p>
          <p class="font-mono text-xl font-black text-red-400">₹${totalEarned.toFixed(0)}</p>
        </div>
        <div class="rounded-2xl border border-emerald-500/40 bg-emerald-950/35 p-2.5">
          <p class="text-[9px] font-black uppercase text-emerald-300">Company Credited</p>
          <p class="font-mono text-xl font-black text-emerald-400">₹${totalCredited.toFixed(0)}</p>
        </div>
      </div>
      <div class="h-3 rounded-full bg-[#14040d] overflow-hidden"><div class="h-full ${flt >= 100 ? "bg-emerald-500" : "bg-gradient-to-r from-red-500 to-pink-500"}" style="width:${Math.min(100, flt)}%"></div></div>
      ${st.rep.last_settled_at ? `<p class="text-[10px] font-bold text-emerald-400">✓ Last Payment by Company: ₹${st.rep.last_settled_amount || 0} credited (${esc(fmtDT(st.rep.last_settled_at))})</p>` : ""}
    </div>

    <!-- Detailed Floating Cash History Ledger -->
    <div class="bg-card rounded-3xl border border-pink-500/40 bg-[#1a0513] p-3.5 space-y-2">
      <div class="flex items-center justify-between">
        <h3 class="text-xs font-black uppercase text-pink-300">Detailed Floating Cash History</h3>
        <span class="font-mono text-[10px] font-bold text-slate-400">${withBal.length} entries</span>
      </div>
      <div class="space-y-1.5 max-h-96 overflow-y-auto">
        ${withBal.length === 0 ? `<p class="py-5 text-center text-[11px] text-pink-200/45">No floating cash transactions yet.</p>` : withBal.map((e) => {
          const isTicket = e.entry_type === "ticket";
          return isTicket
            ? `<div class="flex items-center justify-between gap-2 rounded-xl border border-red-500/35 bg-red-950/25 px-3 py-2">
                <div class="min-w-0">
                  <p class="truncate text-[11px] font-black text-white">${esc(e.title)}</p>
                  <p class="truncate text-[10px] text-pink-200/75">${esc(e.subtitle)} · ${esc(fmtDT(e.created_at))}</p>
                </div>
                <div class="text-right shrink-0">
                  <span class="inline-block rounded-full bg-red-600 px-2 py-0.5 font-mono text-[10px] font-black text-white keep-white">+₹${Number(e.amount || 1).toFixed(0)}</span>
                  <p class="mt-0.5 font-mono text-[9px] text-slate-400">Bal: ₹${Number(e.balAfter || 0).toFixed(0)}</p>
                </div>
              </div>`
            : `<div class="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/55 bg-emerald-950/40 px-3 py-2.5">
                <div class="min-w-0">
                  <p class="truncate text-[11px] font-black text-emerald-300">✓ ${esc(e.title)} · CREDITED</p>
                  <p class="truncate text-[10px] text-emerald-100/80">${esc(e.subtitle)} · ${esc(fmtDT(e.created_at))}</p>
                  ${e.proof_url ? `<a href="${esc(e.proof_url)}" target="_blank" class="text-[9px] font-bold text-sky-300 underline">View Proof ↗</a>` : ""}
                </div>
                <div class="text-right shrink-0">
                  <span class="inline-block rounded-full bg-emerald-500 px-2.5 py-0.5 font-mono text-[10px] font-black text-slate-950">-₹${Number(e.amount || 0).toFixed(0)} PAID</span>
                  <p class="mt-0.5 font-mono text-[9px] text-emerald-300">Bal: ₹${Number(e.balAfter || 0).toFixed(0)}</p>
                </div>
              </div>`;
        }).join("")}
      </div>
    </div>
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
    document.getElementById("care-pend-out")?.addEventListener("click", async () => { try { (window as any).CrwoNative?.setBubbleOnline?.(false); } catch {}
    await sb.auth.signOut(); st.rep = null; if (rtCh) { try { sb.removeChannel(rtCh); } catch {} rtCh = null; } render(); });
    return;
  }

  let body = "";
  syncCareRingtone();
  const flt = Number(st.rep.floating_tickets || 0);
  if (st.tab === "radar") {
    body = renderRadarTab();
  } else if (st.tab === "history") {
    body = renderHistoryTab();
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
    body = renderWalletTab();
  }

  root.innerHTML = `<div class="min-h-screen bg-pink-deep pb-24">
    <header class="sticky top-0 z-40 border-b border-pink-500/25 bg-[#14040d]/95 backdrop-blur-md px-3 py-2.5" style="padding-top:max(10px,env(safe-area-inset-top,10px))">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0"><img src="./crwo-care-logo.png" class="h-9 w-9 shrink-0 rounded-xl object-cover ring-1 ring-pink-400/70"/><div class="min-w-0"><p class="truncate text-sm font-black text-white">CRWO Care</p><p class="truncate text-[9px] font-bold text-pink-300">${st.rep.is_online ? "● Live Radar" : "○ Offline"}</p></div></div>
        <div class="flex items-center gap-1.5 shrink-0">${renderCrwoLangSelectHtml("border-pink-400/50 text-pink-200")}<button id="care-theme" class="rounded-xl border border-pink-500/40 bg-[#210715] px-2.5 py-1.5 text-xs">${st.theme === "dark" ? "☀️" : "🌙"}</button><button id="care-ref" class="rounded-xl bg-pink-600/25 border border-pink-400/40 px-2.5 py-1.5 text-xs font-black text-pink-200">↻</button></div>
      </div>
    </header>
    <main class="p-3 space-y-3">${body}</main>
    <nav class="fixed bottom-0 inset-x-0 z-40 border-t border-pink-500/25 bg-[#14040d]/95 px-2 pt-1.5" style="padding-bottom:max(8px,env(safe-area-inset-bottom,8px))">
      <div class="grid grid-cols-4 gap-1">${([["radar","◎","Radar",st.searching.length],["history","📜","History",0],["profile","👤","Rate Card",0],["wallet","💰","Wallet",flt]] as Array<[TabId,string,string,number]>).map(([id,ic,lb,b]) => `<button data-tab="${id}" class="relative flex flex-col items-center rounded-2xl py-2 text-[10px] font-black ${st.tab === id ? "bg-pink-600 text-white" : "text-pink-200/60"}"><span class="text-base leading-none">${ic}</span><span class="mt-1">${lb}</span>${b > 0 ? `<span class="absolute right-2 top-1 rounded-full bg-red-600 px-1.5 text-[8px] text-white keep-white">${b}</span>` : ""}</button>`).join("")}</div>
    </nav>
    <div id="care-toast" class="fixed bottom-20 left-1/2 -translate-x-1/2 z-[9999] rounded-xl bg-pink-600 px-4 py-2 text-xs font-black text-white shadow-2xl ${st.toastMsg ? "" : "hidden"}">${esc(st.toastMsg)}</div>
  </div>`;
  bindApp();
}

function bindAuth() {
  document.querySelectorAll<HTMLElement>("[data-amode]").forEach((b) => { b.onclick = () => { st.authMode = b.dataset.amode as any; st.err = ""; render(); }; });
  document.getElementById("care-si")?.addEventListener("submit", async (e) => {
    e.preventDefault();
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
  document.getElementById("care-rule-btn")?.addEventListener("click", () => { st.rulePickerOpen = true; render(); });
  document.getElementById("care-rule-x")?.addEventListener("click", () => { st.rulePickerOpen = false; render(); });
  document.getElementById("care-rule-ov")?.addEventListener("click", (e) => { if ((e.target as HTMLElement)?.id === "care-rule-ov") { st.rulePickerOpen = false; render(); } });
  document.querySelectorAll<HTMLElement>("[data-pick-rule]").forEach((b) => {
    b.onclick = async () => {
      const rl = b.dataset.pickRule || "";
      st.selectedRule = rl;
      st.rulePickerOpen = false;
      if (st.activeTicket) {
        st.activeTicket.action_rule = rl;
        void sb.from("live_support_tickets").update({ action_rule: rl }).eq("id", st.activeTicket.id);
      }
      toast("Rule selected ✓");
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-care-fst]").forEach((b) => {
    b.onclick = () => { st.finalStatus = b.dataset.careFst || ""; render(); };
  });
  document.querySelectorAll<HTMLElement>("[data-act]").forEach((b) => {
    b.onclick = () => {
      const [act, target] = (b.dataset.act || "").split("|");
      const curRules = RULES[st.activeTicket?.order_type] || RULES.ride;
      const rule = st.selectedRule || st.activeTicket?.action_rule || curRules[0] || "";
      st.actionModal = {
        act,
        target,
        rule,
        reason: rule,
        amount: "50",
        date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        busy: false,
      };
      render();
    };
  });
  document.getElementById("care-act-x")?.addEventListener("click", () => { st.actionModal = null; render(); });
  document.getElementById("care-act-can")?.addEventListener("click", () => { st.actionModal = null; render(); });
  document.getElementById("care-act-reason")?.addEventListener("input", (e) => { if (st.actionModal) st.actionModal.reason = (e.target as HTMLTextAreaElement).value; });
  document.getElementById("care-act-amt")?.addEventListener("input", (e) => { if (st.actionModal) st.actionModal.amount = (e.target as HTMLInputElement).value; });
  document.getElementById("care-act-date")?.addEventListener("input", (e) => { if (st.actionModal) st.actionModal.date = (e.target as HTMLInputElement).value; });
  document.getElementById("care-act-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const am = st.actionModal;
    if (!am || !st.activeTicket || am.busy) return;
    const reason = (am.reason || "").trim();
    if (!reason) { toast("Please enter a message / reason."); return; }
    am.busy = true; render();
    try {
      const amount = (am.act === "penalty_charge" || am.act === "reschedule") ? Number(am.amount || 0) : 0;
      const restoreAt = ((am.act === "temp_block" || am.act === "reschedule") && am.date)
        ? new Date(`${am.date}T10:00:00+05:30`).toISOString()
        : null;
      const r = await sb.rpc("rep_apply_support_action", {
        p_ticket_id: st.activeTicket.id,
        p_action_rule: am.rule,
        p_action_type: am.act,
        p_target_role: am.target,
        p_reason: reason,
        p_amount: amount,
        p_restore_at: restoreAt,
        p_final_status: null,
      });
      if (r.error) { toast(r.error.message); am.busy = false; render(); return; }
      st.activeTicket.action_rule = am.rule;
      st.actionModal = null;
      toast(r.data?.transfer_otp ? `Transfer OTP: ${r.data.transfer_otp}` : "Action applied & pushed ✓");
      await loadData(); await loadActiveDetails(); render();
    } catch (er: any) {
      toast(er?.message || "Action failed");
      if (st.actionModal) st.actionModal.busy = false;
      render();
    }
  });
  document.getElementById("care-svst")?.addEventListener("click", async () => {
    const fv = st.finalStatus;
    if (!fv) { toast("Select a Final Order Status first."); return; }
    await sb.rpc("rep_apply_support_action", { p_ticket_id: st.activeTicket.id, p_action_rule: st.selectedRule || "Final Status", p_action_type: "final_status", p_target_role: "order", p_reason: `Status set to ${fv}`, p_amount: 0, p_restore_at: null, p_final_status: fv });
    toast(`Status → ${fv} ✓`); await loadActiveDetails(); render();
  });
  document.getElementById("care-chat-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = document.getElementById("care-msg-inp") as HTMLInputElement;
    const body = inp.value.trim(); if (!body) return; inp.value = "";
    const insM = await sb.from("live_support_messages").insert({ ticket_id: st.activeTicket.id, sender_id: st.rep.id, sender_role: "support", sender_name: st.rep.full_name, body }).select("*").single();
    if (insM.error) { toast(insM.error.message); return; }
    if (insM.data && !st.activeMsgs.some((x) => x.id === insM.data.id)) { st.activeMsgs.push(insM.data); render(); }
  });
  document.getElementById("care-close-tk")?.addEventListener("click", () => { st.closeModalOpen = true; render(); });
  document.getElementById("care-cls-no")?.addEventListener("click", () => { st.closeModalOpen = false; render(); });
  document.getElementById("care-cls-yes")?.addEventListener("click", async () => {
    st.closeModalOpen = false;
    const fv = st.finalStatus || null;
    const r = await sb.rpc("rep_close_support_ticket", { p_ticket_id: st.activeTicket.id, p_final_status: fv });
    if (r.error) { toast(r.error.message); render(); return; }
    toast(`Resolved! +₹${Number(r.data.earned_inr || 1).toFixed(0)} ✓`);
    st.activeTicket = null; st.activeDetails = null; st.activeMsgs = []; st.selectedRule = ""; st.finalStatus = "";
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
  window.setInterval(async () => {
    if (!st.rep || !st.activeTicket) return;
    try {
      const ms = await sb.from("live_support_messages").select("*").eq("ticket_id", st.activeTicket.id).order("created_at", { ascending: true });
      if (!ms.error && Array.isArray(ms.data) && ms.data.length !== st.activeMsgs.length) {
        st.activeMsgs = ms.data;
        render();
      }
    } catch {}
  }, 2500);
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
