import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

export interface LiveHelpOptions {
  sb: SupabaseClient;
  appRole: "customer" | "rider" | "restaurant" | "kirana";
}

let started = false;
let opt: LiveHelpOptions | null = null;
let myUid = "";
let myName = "";
let ticket: any = null;
let msgs: any[] = [];
let modalOpen = false;
let msgCh: RealtimeChannel | null = null;

function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function injectStyles() {
  if (document.getElementById("crwo-lhw-css")) return;
  const st = document.createElement("style");
  st.id = "crwo-lhw-css";
  st.textContent = `
    @keyframes crwoLhwPulse{0%{transform:scale(.55);opacity:.9}100%{transform:scale(2.1);opacity:0}}
    .crwo-lhw-ring{position:absolute;inset:0;border-radius:9999px;border:2px solid #06b6d4;animation:crwoLhwPulse 2.1s infinite ease-out;}
    .crwo-lhw-r2{animation-delay:.7s}.crwo-lhw-r3{animation-delay:1.4s}
    #crwo-lhw-btn{position:fixed;right:12px;bottom:86px;z-index:9940;width:46px;height:46px;display:flex;align-items:center;justify-content:center;background:transparent;border:0;padding:0;filter:drop-shadow(0 5px 14px rgba(220,38,38,.55));cursor:pointer;}
    #crwo-lhw-btn:active{transform:scale(.92)}
  `;
  document.head.appendChild(st);
}

function ensureBtn() {
  if (!myUid) {
    document.getElementById("crwo-lhw-btn")?.remove();
    return;
  }
  if (document.getElementById("crwo-lhw-btn")) return;
  const btn = document.createElement("button");
  btn.id = "crwo-lhw-btn";
  btn.type = "button";
  btn.title = "Live Order Help & Call Support";
  btn.innerHTML = `<svg viewBox="0 0 48 44" width="44" height="40"><path d="M24 3L45 41H3L24 3z" fill="#dc2626" stroke="#fef08a" stroke-width="2.6" stroke-linejoin="round"/><rect x="22" y="15" width="4" height="14" rx="2" fill="#ffffff"/><circle cx="24" cy="34" r="2.6" fill="#fef08a"/></svg>`;
  btn.onclick = () => { void openPickerOrConnect(); };
  document.body.appendChild(btn);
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
  jm.innerHTML = `
    <div class="w-full h-[86vh] max-w-2xl flex flex-col rounded-3xl border border-cyan-500/60 bg-black overflow-hidden">
      <div class="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2 text-xs">
        <p class="truncate font-black text-cyan-300">📞 ${esc(title)}</p>
        <div class="flex shrink-0 gap-1.5">
          <a href="${esc(url)}" target="_blank" rel="noopener" class="rounded-lg bg-cyan-500 px-2.5 py-1.5 font-black text-slate-950">Open ↗</a>
          <button id="crwo-lhw-jend" type="button" class="rounded-lg bg-red-600 px-3 py-1.5 font-black text-white">End</button>
        </div>
      </div>
      <iframe src="${esc(url)}" allow="camera; microphone; fullscreen; autoplay" class="w-full flex-1 border-0 bg-black"></iframe>
    </div>`;
  document.getElementById("crwo-lhw-jend")?.addEventListener("click", () => {
    jm!.innerHTML = "";
    jm!.classList.add("hidden");
  });
}

async function checkPenaltiesBanner() {
  if (!opt || !myUid) return;
  try {
    const r = await opt.sb
      .from("account_penalties_warnings")
      .select("*")
      .eq("target_id", myUid)
      .eq("is_active", true)
      .eq("acknowledged", false)
      .order("created_at", { ascending: false })
      .limit(1);
    const p = r.data?.[0];
    if (!p || document.getElementById("crwo-lhw-warn")) return;
    const b = document.createElement("div");
    b.id = "crwo-lhw-warn";
    b.className = "fixed inset-x-3 top-14 z-[9995] rounded-2xl border border-red-500/70 bg-red-950/95 p-3.5 text-xs text-white shadow-2xl space-y-2";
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

async function openPickerOrConnect() {
  if (!opt || !myUid) return;
  const sb = opt.sb;
  const role = opt.appRole;
  const found: Array<{ type: string; id: string; label: string; reqRole: string }> = [];
  try {
    if (role === "customer" || role === "rider") {
      const col = role === "rider" ? "rider_id" : "customer_id";
      const [r1, r2, r3] = await Promise.all([
        sb.from("rides").select("id,status,fare_amount").eq(col, myUid).in("status", ["searching", "accepted", "arrived", "started", "reached_drop"]).limit(5),
        sb.from("parcel_orders").select("id,status,fare_amount").eq(col, myUid).in("status", ["searching", "accepted", "arrived", "picked_up", "started", "reached_drop"]).limit(5),
        sb.from("commerce_orders").select("id,order_type,order_code,status,total_amount").eq(col, myUid).not("status", "in", "(delivered,cancelled)").limit(6),
      ]);
      (r1.data || []).forEach((x: any) => found.push({ type: "ride", id: x.id, label: `Ride • ₹${Number(x.fare_amount || 0).toFixed(0)} • ${x.status}`, reqRole: role }));
      (r2.data || []).forEach((x: any) => found.push({ type: "parcel", id: x.id, label: `Parcel • ₹${Number(x.fare_amount || 0).toFixed(0)} • ${x.status}`, reqRole: role }));
      (r3.data || []).forEach((x: any) => found.push({ type: x.order_type, id: x.id, label: `${x.order_type === "grocery" ? "Kirana" : "Food"} ${x.order_code || ""} • ₹${Number(x.total_amount || 0).toFixed(0)}`, reqRole: role }));
    } else {
      const oType = role === "kirana" ? "grocery" : "food";
      const r = await sb.from("commerce_orders").select("id,order_type,order_code,status,total_amount").eq("merchant_id", myUid).eq("order_type", oType).not("status", "in", "(delivered,cancelled)").limit(8);
      (r.data || []).forEach((x: any) => found.push({ type: oType, id: x.id, label: `${x.order_code || oType} • ₹${Number(x.total_amount || 0).toFixed(0)} • ${x.status}`, reqRole: role }));
    }
  } catch {}

  if (found.length === 1) {
    void startTicket(found[0].type, found[0].id, found[0].reqRole);
    return;
  }
  modalOpen = true;
  const m = ensureModal();
  m.classList.remove("hidden");
  m.innerHTML = `<div class="w-full max-w-sm rounded-3xl border border-cyan-500/50 bg-slate-950 p-5 text-xs text-white space-y-3">
    <div class="flex justify-between items-center"><h3 class="text-sm font-black text-cyan-300">▲ Live Order Help Support</h3><button id="crwo-lhw-cx" class="text-slate-400 font-bold">Close</button></div>
    ${found.length === 0
      ? `<p class="text-center text-slate-400 py-5">No active live order right now. Use this red alert triangle during any live Ride, Parcel, Food, or Kirana order.</p>`
      : `<p class="text-slate-300">Tap the live order to connect a representative:</p>${found.map((f) => `<button type="button" data-lhw-pick="${esc(f.type)}|${esc(f.id)}|${esc(f.reqRole)}" class="w-full rounded-xl border border-cyan-500/40 bg-slate-900 px-3 py-2.5 text-left font-bold text-white">${esc(f.label)} →</button>`).join("")}`}
  </div>`;
  document.getElementById("crwo-lhw-cx")?.addEventListener("click", () => { modalOpen = false; m.classList.add("hidden"); });
  m.querySelectorAll<HTMLElement>("[data-lhw-pick]").forEach((el) => {
    el.onclick = () => {
      const [t, id, rr] = (el.dataset.lhwPick || "").split("|");
      void startTicket(t, id, rr);
    };
  });
}

async function startTicket(orderType: string, orderId: string, reqRole: string) {
  if (!opt) return;
  modalOpen = true;
  const m = ensureModal();
  m.classList.remove("hidden");
  m.innerHTML = `<div class="w-full max-w-sm rounded-3xl border border-cyan-500/50 bg-slate-950 p-6 text-center space-y-4 text-white">
    <div class="relative mx-auto h-28 w-28 flex items-center justify-center"><span class="crwo-lhw-ring"></span><span class="crwo-lhw-ring crwo-lhw-r2"></span><span class="crwo-lhw-ring crwo-lhw-r3"></span><div class="relative h-14 w-14 rounded-full bg-cyan-500 flex items-center justify-center text-slate-950 font-black text-xl">▲</div></div>
    <p class="text-sm font-black text-cyan-300">Searching Live Representative...</p>
    <p class="text-xs text-slate-400">Your emergency alert is ringing on CRWO Care Radar.</p>
    <button id="crwo-lhw-waitx" type="button" class="rounded-xl border border-slate-700 px-4 py-2 text-xs font-bold text-slate-300">Cancel</button>
  </div>`;
  document.getElementById("crwo-lhw-waitx")?.addEventListener("click", () => { modalOpen = false; m.classList.add("hidden"); });

  try {
    const r = await opt.sb.rpc("create_live_support_ticket", { p_order_type: orderType, p_order_id: orderId, p_requester_role: reqRole, p_note: "" });
    if (r.error) throw r.error;
    ticket = r.data;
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
    m.innerHTML = `<div class="w-full max-w-sm rounded-3xl border border-emerald-500/50 bg-slate-950 p-6 text-center text-white space-y-4">
      <h3 class="text-lg font-black text-emerald-400">✓ Ticket Resolved &amp; Closed</h3>
      <p class="text-xs text-slate-300">Live chat history cleared from this order. Rate your experience:</p>
      ${ticket.rating ? `<p class="text-sm font-black text-amber-300">Rated ${ticket.rating}/5 ★</p>` : `<div class="flex justify-center gap-2">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-lhwr="${n}" class="h-10 w-10 rounded-xl border border-amber-400/50 bg-amber-400/15 font-black text-amber-300">${n}★</button>`).join("")}</div>`}
      <button id="crwo-lhw-done" type="button" class="w-full rounded-xl bg-cyan-500 py-2.5 text-xs font-black text-slate-950">Done</button>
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
    m.innerHTML = `<div class="w-full max-w-sm rounded-3xl border border-cyan-500/50 bg-slate-950 p-6 text-center space-y-4 text-white">
      <div class="relative mx-auto h-28 w-28 flex items-center justify-center"><span class="crwo-lhw-ring"></span><span class="crwo-lhw-ring crwo-lhw-r2"></span><span class="crwo-lhw-ring crwo-lhw-r3"></span><div class="relative h-14 w-14 rounded-full bg-cyan-500 flex items-center justify-center text-slate-950 font-black text-xl">▲</div></div>
      <p class="text-[10px] font-black text-cyan-400 uppercase">${esc(ticket.ticket_code)} · ${esc(String(ticket.order_type).toUpperCase())}</p>
      <p class="text-sm font-black">Searching Live Representative...</p>
      <button id="crwo-lhw-bg" type="button" class="rounded-xl border border-slate-700 px-4 py-2 text-xs font-bold text-slate-300">Keep Searching</button>
    </div>`;
    document.getElementById("crwo-lhw-bg")?.addEventListener("click", () => { modalOpen = false; m.classList.add("hidden"); });
    return;
  }
  m.innerHTML = `<div class="w-full max-w-sm max-h-[85vh] flex flex-col rounded-3xl border border-cyan-500/60 bg-slate-950 text-xs text-white overflow-hidden">
    <div class="flex items-center justify-between gap-2 bg-cyan-950/40 border-b border-slate-800 p-3">
      <div class="min-w-0"><p class="text-[9px] font-black uppercase text-cyan-300">● Connected · ${esc(ticket.ticket_code)}</p><p class="truncate font-black">${esc(ticket.representative_name || "Representative")}</p><p class="font-mono text-[10px] text-cyan-200">${esc(ticket.representative_phone || "")}</p></div>
      <div class="flex shrink-0 gap-1.5">
        <button id="crwo-lhw-call" type="button" class="rounded-xl bg-emerald-500 px-3 py-1.5 font-black text-slate-950">📞 Call</button>
        <button id="crwo-lhw-min" type="button" class="rounded-xl border border-slate-700 px-2 py-1.5 text-slate-400">✕</button>
      </div>
    </div>
    <div id="crwo-lhw-scroll" class="flex-1 overflow-y-auto p-3 space-y-2 min-h-[220px] max-h-[45vh]">
      ${msgs.length === 0 ? `<p class="text-center text-slate-500 py-6">Private chat connected. Explain your issue.</p>` : msgs.map((x) => {
        const me = x.sender_id === myUid;
        return `<div class="${me ? "text-right" : "text-left"}"><span class="inline-block max-w-[85%] rounded-2xl px-3 py-1.5 text-left ${me ? "bg-cyan-500 text-slate-950 font-semibold" : "bg-slate-800 text-white"}">${esc(x.body)}</span></div>`;
      }).join("")}
    </div>
    <form id="crwo-lhw-form" class="flex gap-2 border-t border-slate-800 p-2">
      <input id="crwo-lhw-inp" required placeholder="Type message..." class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"/>
      <button type="submit" class="rounded-xl bg-cyan-500 px-4 py-2 font-black text-slate-950">Send</button>
    </form>
  </div>`;
  const sc = document.getElementById("crwo-lhw-scroll"); if (sc) sc.scrollTop = sc.scrollHeight;
  document.getElementById("crwo-lhw-min")?.addEventListener("click", () => { modalOpen = false; m.classList.add("hidden"); });
  document.getElementById("crwo-lhw-call")?.addEventListener("click", () => openJitsi(ticket.jitsi_room, `CRWO Care · ${ticket.representative_name || ""}`));
  document.getElementById("crwo-lhw-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = document.getElementById("crwo-lhw-inp") as HTMLInputElement;
    const body = inp.value.trim(); if (!body) return; inp.value = "";
    await opt!.sb.from("live_support_messages").insert({ ticket_id: ticket.id, sender_id: myUid, sender_role: ticket.requester_role, sender_name: myName, body });
  });
}

async function syncUser() {
  if (!opt) return;
  try {
    const s = await opt.sb.auth.getSession();
    const u = s.data.session?.user;
    myUid = u?.id || "";
    myName = u?.user_metadata?.full_name || opt.appRole;
    ensureBtn();
    if (myUid) await checkPenaltiesBanner();
  } catch {}
}

export function startLiveHelpWidget(options: LiveHelpOptions): void {
  opt = options;
  if (started) { void syncUser(); return; }
  started = true;
  injectStyles();
  void syncUser();
  options.sb.auth.onAuthStateChange(() => { void syncUser(); });
  window.setInterval(() => { void syncUser(); }, 15000);
}
