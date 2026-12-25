import { startCrwoVoiceCall, listenForIncomingCrwoCalls } from "./crwoVoiceCall";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

export interface LiveHelpOptions {
  sb: SupabaseClient;
  appRole: "customer" | "rider" | "restaurant" | "kirana";
}

interface ActiveOrderRef {
  type: string;
  id: string;
  code: string;
  reqRole: string;
  status: string;
}

let started = false;
let opt: LiveHelpOptions | null = null;
let myUid = "";
let myName = "";
let liveOrder: ActiveOrderRef | null = null;
let ticket: any = null;
let msgs: any[] = [];
let modalOpen = false;
let msgCh: RealtimeChannel | null = null;
let ordCh: RealtimeChannel | null = null;

function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function injectStyles() {
  if (document.getElementById("crwo-lhw-css")) return;
  const st = document.createElement("style");
  st.id = "crwo-lhw-css";
  st.textContent = `
    @keyframes crwoLhwPulse{0%{transform:scale(.55);opacity:.9}100%{transform:scale(2.1);opacity:0}}
    .crwo-lhw-ring{position:absolute;inset:0;border-radius:9999px;border:2px solid #f472b6;animation:crwoLhwPulse 2.1s infinite ease-out;}
    .crwo-lhw-r2{animation-delay:.7s}.crwo-lhw-r3{animation-delay:1.4s}
    @keyframes crwoTriGlow{0%,100%{box-shadow:0 0 0 0 rgba(220,38,38,.45)}50%{box-shadow:0 0 10px 1px rgba(244,114,182,.65)}}
    #crwo-lhw-bar{position:relative;z-index:45;display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:4px 12px;background:linear-gradient(90deg,rgba(80,7,36,.96),rgba(15,23,42,.96));border-bottom:1px solid rgba(244,114,182,.45);font-size:11px;color:#fdf2f8;}
    #crwo-lhw-hdr-btn{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 10px;border-radius:9999px;border:1px solid rgba(254,240,138,.75);background:#dc2626;color:#ffffff;font-size:10px;font-weight:900;cursor:pointer;flex-shrink:0;white-space:nowrap;animation:crwoTriGlow 2s infinite ease-in-out;}
    #crwo-lhw-hdr-btn:active{transform:scale(.95)}
  `;
  document.head.appendChild(st);
}

function removeBar() {
  document.getElementById("crwo-lhw-bar")?.remove();
  document.getElementById("crwo-lhw-hdr-btn")?.remove();
}

function syncHeaderBar() {
  if (!myUid || !liveOrder) {
    removeBar();
    return;
  }
  const existing = document.getElementById("crwo-lhw-bar") as HTMLDivElement | null;
  if (existing && existing.dataset.oid === liveOrder.id && existing.dataset.st === liveOrder.status) return;
  removeBar();

  const header = document.querySelector("header");
  const bar = document.createElement("div");
  bar.id = "crwo-lhw-bar";
  bar.dataset.oid = liveOrder.id;
  bar.dataset.st = liveOrder.status;

  const left = document.createElement("div");
  left.style.cssText = "display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;";
  left.innerHTML = `<span style="display:inline-block;width:7px;height:7px;border-radius:9999px;background:#34d399;flex-shrink:0;"></span><span style="font-weight:900;letter-spacing:.03em;white-space:nowrap;color:#fbcfe8;">LIVE ${esc(liveOrder.type.toUpperCase())}</span><span style="font-family:monospace;font-size:10px;color:#cbd5e1;white-space:nowrap;">${esc(liveOrder.code)}</span>`;

  const btn = document.createElement("button");
  btn.id = "crwo-lhw-hdr-btn";
  btn.type = "button";
  btn.innerHTML = `<svg viewBox="0 0 24 22" width="12" height="11"><path d="M12 1L23 21H1L12 1z" fill="#fef08a" stroke="#7f1d1d" stroke-width="1.4" stroke-linejoin="round"/><rect x="11" y="7" width="2" height="7" rx="1" fill="#7f1d1d"/><circle cx="12" cy="17.2" r="1.4" fill="#7f1d1d"/></svg><span>Help Support</span>`;
  btn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (liveOrder) void startTicket(liveOrder.type, liveOrder.id, liveOrder.reqRole);
  };

  bar.appendChild(left);
  bar.appendChild(btn);

  if (header && header.parentNode) {
    // Insert right inside header bottom (NEVER clipped by inner flex row overflow!)
    header.appendChild(bar);
  } else {
    bar.style.position = "fixed";
    bar.style.top = "0";
    bar.style.left = "0";
    bar.style.right = "0";
    bar.style.zIndex = "9940";
    document.body.appendChild(bar);
  }
}

function ensureModal(): HTMLElement {
  let m = document.getElementById("crwo-lhw-modal");
  if (!m) {
    m = document.createElement("div");
    m.id = "crwo-lhw-modal";
    m.className = "hidden fixed inset-0 z-[100020] flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm";
    document.body.appendChild(m);
  }
  return m;
}

function openJitsi(room: string, title: string) {
  const clean = String(room || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!clean) return;
  const url = `https://meet.jit.si/${clean}#config.prejoinPageEnabled=false&config.startWithVideoMuted=true`;
  let jm = document.getElementById("crwo-lhw-jitsi");
  if (!jm) {
    jm = document.createElement("div");
    jm.id = "crwo-lhw-jitsi";
    jm.className = "fixed inset-0 z-[100060] flex items-center justify-center bg-black/95 p-2";
    document.body.appendChild(jm);
  }
  jm.classList.remove("hidden");
  jm.innerHTML = `<div class="w-full h-[86vh] max-w-2xl flex flex-col rounded-3xl border border-pink-500/60 bg-black overflow-hidden">
    <div class="flex items-center justify-between gap-2 border-b border-pink-900/60 px-3 py-2 text-xs">
      <p class="truncate font-black text-pink-300">📞 ${esc(title)}</p>
      <div class="flex shrink-0 gap-1.5">
        <a href="${esc(url)}" target="_blank" rel="noopener" class="rounded-lg bg-pink-600 px-2.5 py-1.5 font-black text-white">Open ↗</a>
        <button id="crwo-lhw-jend" type="button" class="rounded-lg bg-red-600 px-3 py-1.5 font-black text-white">End</button>
      </div>
    </div>
    <iframe src="${esc(url)}" allow="camera; microphone; fullscreen; autoplay" class="w-full flex-1 border-0 bg-black"></iframe>
  </div>`;
  document.getElementById("crwo-lhw-jend")?.addEventListener("click", () => { jm!.innerHTML = ""; jm!.classList.add("hidden"); });
}

async function detectLiveOrder() {
  if (!opt || !myUid) { liveOrder = null; syncHeaderBar(); return; }
  const sb = opt.sb;
  const role = opt.appRole;
  let found: ActiveOrderRef | null = null;
  try {
    if (role === "customer" || role === "rider") {
      const col = role === "rider" ? "rider_id" : "customer_id";
      const [r1, r2, r3] = await Promise.all([
        sb.from("rides").select("id,status").eq(col, myUid).in("status", ["searching", "accepted", "arrived", "started", "reached_drop"]).order("created_at", { ascending: false }).limit(1),
        sb.from("parcel_orders").select("id,status").eq(col, myUid).in("status", ["searching", "accepted", "arrived", "picked_up", "started", "reached_drop"]).order("created_at", { ascending: false }).limit(1),
        sb.from("commerce_orders").select("id,order_type,order_code,status").eq(col, myUid).not("status", "in", "(delivered,cancelled)").order("created_at", { ascending: false }).limit(1),
      ]);
      if (r1.data?.[0]) found = { type: "ride", id: r1.data[0].id, code: "RD" + String(r1.data[0].id).slice(0, 6).toUpperCase(), reqRole: role, status: r1.data[0].status };
      else if (r2.data?.[0]) found = { type: "parcel", id: r2.data[0].id, code: "PK" + String(r2.data[0].id).slice(0, 6).toUpperCase(), reqRole: role, status: r2.data[0].status };
      else if (r3.data?.[0]) found = { type: r3.data[0].order_type, id: r3.data[0].id, code: r3.data[0].order_code || "", reqRole: role, status: r3.data[0].status };
    } else {
      const oType = role === "kirana" ? "grocery" : "food";
      const r = await sb.from("commerce_orders").select("id,order_type,order_code,status").eq("merchant_id", myUid).eq("order_type", oType).not("status", "in", "(delivered,cancelled)").order("created_at", { ascending: false }).limit(1);
      if (r.data?.[0]) found = { type: oType, id: r.data[0].id, code: r.data[0].order_code || "", reqRole: role, status: r.data[0].status };
    }
  } catch {}
  liveOrder = found;
  syncHeaderBar();
  if (found && myUid) {
    try {
      const tkRes = await sb.from("live_support_tickets").select("id,jitsi_room,representative_phone,status").eq("order_id", found.id).eq("status", "assigned").order("created_at", { ascending: false }).limit(1);
      const actTk = tkRes.data?.[0];
      if (actTk) listenForIncomingCrwoCalls(sb, String(actTk.jitsi_room || actTk.id), myUid, myName, actTk.representative_phone || "");
    } catch {}
  }
}

async function checkPenaltiesBanner() {
  if (!opt || !myUid) return;
  try {
    const r = await opt.sb.from("account_penalties_warnings").select("*").eq("target_id", myUid).eq("is_active", true).eq("acknowledged", false).order("created_at", { ascending: false }).limit(1);
    const p = r.data?.[0];
    if (!p || document.getElementById("crwo-lhw-warn")) return;
    const b = document.createElement("div");
    b.id = "crwo-lhw-warn";
    b.className = "fixed inset-x-3 top-20 z-[9995] rounded-2xl border border-red-500/70 bg-red-950/95 p-3.5 text-xs text-white shadow-2xl space-y-2";
    const rest = p.restore_at ? `<p class="text-[10px] text-amber-300 font-bold">Restore Date: ${esc(new Date(p.restore_at).toLocaleString("en-IN"))}</p>` : "";
    const pen = Number(p.penalty_amount || 0) > 0 ? `<p class="text-[11px] font-black text-amber-300">Penalty added: ₹${Number(p.penalty_amount).toFixed(0)}</p>` : "";
    b.innerHTML = `<p class="font-black uppercase text-red-300">⚠️ CRWO Care Notice · ${esc(String(p.action_type).replace(/_/g, " "))}</p><p>${esc(p.reason)}</p>${rest}${pen}<button id="crwo-lhw-wack" type="button" class="rounded-lg bg-white px-3 py-1 text-[10px] font-black text-slate-950">I Understand</button>`;
    document.body.appendChild(b);
    document.getElementById("crwo-lhw-wack")?.addEventListener("click", async () => {
      await opt!.sb.from("account_penalties_warnings").update({ acknowledged: true }).eq("id", p.id);
      b.remove();
    });
  } catch {}
}

async function startTicket(orderType: string, orderId: string, reqRole: string) {
  if (!opt) return;
  modalOpen = true;
  const m = ensureModal();
  m.classList.remove("hidden");
  m.innerHTML = `<div class="w-full max-w-sm rounded-3xl border border-pink-500/50 bg-[#14040d] p-6 text-center space-y-4 text-white">
    <div class="relative mx-auto h-28 w-28 flex items-center justify-center"><span class="crwo-lhw-ring"></span><span class="crwo-lhw-ring crwo-lhw-r2"></span><span class="crwo-lhw-ring crwo-lhw-r3"></span><div class="relative h-14 w-14 rounded-full bg-pink-600 flex items-center justify-center text-white font-black text-xl">▲</div></div>
    <p class="text-sm font-black text-pink-300">Searching Live Care Representative...</p>
    <p class="text-xs text-pink-100/70">Linked to live ${esc(orderType.toUpperCase())} order.</p>
    <button id="crwo-lhw-waitx" type="button" class="rounded-xl border border-pink-500/40 px-4 py-2 text-xs font-bold text-pink-200">Cancel</button>
  </div>`;
  document.getElementById("crwo-lhw-waitx")?.addEventListener("click", () => { modalOpen = false; m.classList.add("hidden"); });

  try {
    const r = await opt.sb.rpc("create_live_support_ticket", { p_order_type: orderType, p_order_id: orderId, p_requester_role: reqRole, p_note: "" });
    if (r.error) throw r.error;
    ticket = r.data;
    const rm = String(ticket.jitsi_room || ticket.id).replace(/[^a-zA-Z0-9_-]/g, "");
    listenForIncomingCrwoCalls(opt.sb, rm, myUid, myName, ticket.representative_phone || "");
    const ms = await opt.sb.from("live_support_messages").select("*").eq("ticket_id", ticket.id).order("created_at", { ascending: true });
    msgs = ms.data || [];
    if (msgCh) { try { opt.sb.removeChannel(msgCh); } catch {} }
    msgCh = opt.sb.channel(`lhw-${ticket.id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "live_support_tickets", filter: `id=eq.${ticket.id}` }, (p: any) => { ticket = p.new; renderModal(); })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "live_support_messages", filter: `ticket_id=eq.${ticket.id}` }, (p: any) => { msgs.push(p.new); renderModal(); })
      .subscribe();
    renderModal();
  } catch (e: any) {
    alert(e?.message || "Unable to connect live support");
    modalOpen = false;
    m.classList.add("hidden");
  }
}

function renderModal() {
  if (!modalOpen || !ticket || !opt) return;
  const m = ensureModal();
  if (ticket.status === "closed") {
    m.innerHTML = `<div class="w-full max-w-sm rounded-3xl border border-emerald-500/50 bg-[#14040d] p-6 text-center text-white space-y-4">
      <h3 class="text-lg font-black text-emerald-400">✓ Ticket Resolved &amp; Closed</h3>
      <p class="text-xs text-slate-300">Live chat history cleared from this order. Rate your experience:</p>
      ${ticket.rating ? `<p class="text-sm font-black text-amber-300">Rated ${ticket.rating}/5 ★</p>` : `<div class="flex justify-center gap-2">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-lhwr="${n}" class="h-10 w-10 rounded-xl border border-amber-400/50 bg-amber-400/15 font-black text-amber-300">${n}★</button>`).join("")}</div>`}
      <button id="crwo-lhw-done" type="button" class="w-full rounded-xl bg-pink-600 py-2.5 text-xs font-black text-white">Done</button>
    </div>`;
    document.getElementById("crwo-lhw-done")?.addEventListener("click", () => { modalOpen = false; ticket = null; msgs = []; m.classList.add("hidden"); });
    m.querySelectorAll<HTMLElement>("[data-lhwr]").forEach((b) => {
      b.onclick = async () => {
        const s = Number(b.dataset.lhwr || 5);
        await opt!.sb.rpc("submit_support_rating", { p_ticket_id: ticket.id, p_rating: s, p_comment: "" });
        ticket.rating = s; renderModal();
      };
    });
    return;
  }
  if (ticket.status === "searching") {
    m.innerHTML = `<div class="w-full max-w-sm rounded-3xl border border-pink-500/50 bg-[#14040d] p-6 text-center space-y-4 text-white">
      <div class="relative mx-auto h-28 w-28 flex items-center justify-center"><span class="crwo-lhw-ring"></span><span class="crwo-lhw-ring crwo-lhw-r2"></span><span class="crwo-lhw-ring crwo-lhw-r3"></span><div class="relative h-14 w-14 rounded-full bg-pink-600 flex items-center justify-center text-white font-black text-xl">▲</div></div>
      <p class="text-[10px] font-black text-pink-300 uppercase">${esc(ticket.ticket_code)} · ${esc(String(ticket.order_type).toUpperCase())}</p>
      <p class="text-sm font-black">Searching Live Representative...</p>
      <button id="crwo-lhw-bg" type="button" class="rounded-xl border border-pink-500/40 px-4 py-2 text-xs font-bold text-pink-200">Keep Searching</button>
    </div>`;
    document.getElementById("crwo-lhw-bg")?.addEventListener("click", () => { modalOpen = false; m.classList.add("hidden"); });
    return;
  }
  m.innerHTML = `<div class="w-full max-w-sm max-h-[85vh] flex flex-col rounded-3xl border border-pink-500/60 bg-[#14040d] text-xs text-white overflow-hidden">
    <div class="flex items-center justify-between gap-2 bg-pink-950/45 border-b border-pink-500/25 p-3">
      <div class="min-w-0"><p class="text-[9px] font-black uppercase text-pink-300">● Connected · ${esc(ticket.ticket_code)}</p><p class="truncate font-black">${esc(ticket.representative_name || "Representative")}</p><p class="font-mono text-[10px] text-pink-200">${esc(ticket.representative_phone || "")}</p></div>
      <div class="flex shrink-0 gap-1.5">
        <button id="crwo-lhw-call" type="button" class="rounded-xl bg-emerald-500 px-3 py-1.5 font-black text-slate-950">📞 Call</button>
        <button id="crwo-lhw-min" type="button" class="rounded-xl border border-pink-500/40 px-2 py-1.5 text-pink-200">✕</button>
      </div>
    </div>
    <div id="crwo-lhw-scroll" class="flex-1 overflow-y-auto p-3 space-y-2 min-h-[220px] max-h-[45vh]">
      ${msgs.length === 0 ? `<p class="text-center text-pink-200/40 py-6">Private chat connected. Explain your issue.</p>` : msgs.map((x) => {
        const me = x.sender_id === myUid;
        return `<div class="${me ? "text-right" : "text-left"}"><span class="inline-block max-w-[85%] rounded-2xl px-3 py-1.5 text-left ${me ? "bg-pink-600 text-white font-semibold" : "bg-slate-800 text-white"}">${esc(x.body)}</span></div>`;
      }).join("")}
    </div>
    <form id="crwo-lhw-form" class="flex gap-2 border-t border-pink-500/25 p-2">
      <input id="crwo-lhw-inp" required placeholder="Type message..." class="min-w-0 flex-1 rounded-xl border border-pink-500/35 bg-[#210715] px-3 py-2 text-white"/>
      <button type="submit" class="rounded-xl bg-pink-600 px-4 py-2 font-black text-white">Send</button>
    </form>
  </div>`;
  const sc = document.getElementById("crwo-lhw-scroll"); if (sc) sc.scrollTop = sc.scrollHeight;
  document.getElementById("crwo-lhw-min")?.addEventListener("click", () => { modalOpen = false; m.classList.add("hidden"); });
  document.getElementById("crwo-lhw-call")?.addEventListener("click", () => {
    if (!opt || !ticket) return;
    const room = String(ticket.jitsi_room || ticket.id).replace(/[^a-zA-Z0-9_-]/g, "");
    void startCrwoVoiceCall({ sb: opt.sb, room, myId: myUid, myName, peerName: ticket.representative_name || "CRWO Care", peerPhone: ticket.representative_phone || "", mode: "outgoing" });
  });
  document.getElementById("crwo-lhw-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = document.getElementById("crwo-lhw-inp") as HTMLInputElement;
    const body = inp.value.trim(); if (!body) return; inp.value = "";
    await opt!.sb.from("live_support_messages").insert({ ticket_id: ticket.id, sender_id: myUid, sender_role: ticket.requester_role, sender_name: myName, body });
  });
}

function ensureOrderRealtime() {
  if (!opt || !myUid || ordCh) return;
  ordCh = opt.sb.channel(`lhw-ord-${myUid}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "rides" }, () => { void detectLiveOrder(); })
    .on("postgres_changes", { event: "*", schema: "public", table: "parcel_orders" }, () => { void detectLiveOrder(); })
    .on("postgres_changes", { event: "*", schema: "public", table: "commerce_orders" }, () => { void detectLiveOrder(); })
    .subscribe();
}

async function syncUser() {
  if (!opt) return;
  try {
    const s = await opt.sb.auth.getSession();
    const u = s.data.session?.user;
    myUid = u?.id || "";
    myName = u?.user_metadata?.full_name || opt.appRole;
    if (myUid) {
      ensureOrderRealtime();
      await detectLiveOrder();
      await checkPenaltiesBanner();
    } else {
      liveOrder = null;
      removeBar();
    }
  } catch {}
}

export function startLiveHelpWidget(options: LiveHelpOptions): void {
  opt = options;
  if (started) { void syncUser(); return; }
  started = true;
  injectStyles();
  void syncUser();
  options.sb.auth.onAuthStateChange(() => { void syncUser(); });
  window.setInterval(() => { syncHeaderBar(); }, 1000);
  window.setInterval(() => { void detectLiveOrder(); }, 5000);
}
