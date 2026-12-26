import { startCrwoVoiceCall, startDirectCallListener, stopDirectCallListener } from "./crwoVoiceCall";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

export interface LiveHelpOptions {
  sb: SupabaseClient;
  appRole: "customer" | "rider" | "restaurant" | "kirana";
}

interface PeerInfo {
  id: string;
  role: "customer" | "rider" | "restaurant" | "kirana";
  label: string;
  name: string;
  phone: string;
  showPhone?: boolean;
}

interface ActiveOrderRef {
  type: string;
  id: string;
  code: string;
  reqRole: string;
  status: string;
  customerId?: string | null;
  riderId?: string | null;
  merchantId?: string | null;
  peers: PeerInfo[];
}

let started = false;
let opt: LiveHelpOptions | null = null;
let myUid = "";
let myName = "";
let myPhone = "";
let myShowPhone = false;
let liveOrder: ActiveOrderRef | null = null;
let cachedPeerKey = "";
let cachedPeers: PeerInfo[] = [];
let ticket: any = null;
let msgs: any[] = [];
let modalOpen = false;
let msgCh: RealtimeChannel | null = null;
let ordCh: RealtimeChannel | null = null;

function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function showMiniToast(msg: string) {
  document.getElementById("crwo-lhw-toast")?.remove();
  const t = document.createElement("div");
  t.id = "crwo-lhw-toast";
  t.style.cssText = "position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:100090;background:#0f172a;color:#f8fafc;border:1px solid rgba(52,211,153,.6);padding:8px 14px;border-radius:9999px;font-size:11px;font-weight:800;white-space:nowrap;box-shadow:0 8px 28px rgba(0,0,0,.55);";
  t.textContent = msg;
  document.body.appendChild(t);
  window.setTimeout(() => t.remove(), 2800);
}


function digitsOnly(v: unknown): string {
  return String(v ?? "").replace(/\D/g, "").slice(-10);
}

function maskTelLinksForPrivacy() {
  if (typeof document === "undefined") return;
  const links = document.querySelectorAll<HTMLAnchorElement>('a[href^="tel:"]');
  links.forEach((a) => {
    if (a.closest("footer") || a.dataset.crwoAllowTel === "1") return;
    const rawHref = a.getAttribute("href") || "";
    const rawNum = rawHref.replace(/^tel:/i, "").replace(/\D/g, "");
    if (/^(112|100|101|102|108|1091|1098)$/.test(rawNum)) return;
    const telDigits = digitsOnly(rawNum);
    if (!a.dataset.crwoTel && telDigits) a.dataset.crwoTel = telDigits;
    // Remove direct dialer href so phone number is NEVER leaked to dialer!
    a.setAttribute("href", "#crwo-private-call");
    const txt = (a.textContent || "").trim();
    if (/\d{7,}/.test(txt)) {
      a.textContent = "📞 Private Call";
    }
    a.title = "Private CRWO Web Call (Number Hidden)";
  });
}

function attachPrivateCallInterceptor() {
  if ((window as any).__crwoPrivCallHooked) return;
  (window as any).__crwoPrivCallHooked = true;
  document.addEventListener("click", (e) => {
    const tgt = e.target as HTMLElement | null;
    const a = tgt?.closest?.('a[href^="tel:"], a[href="#crwo-private-call"]') as HTMLAnchorElement | null;
    if (!a || a.closest("footer") || a.dataset.crwoAllowTel === "1") return;
    e.preventDefault();
    e.stopPropagation();
    const rawClick = (a.getAttribute("href") || "").replace(/^tel:/i, "").replace(/\D/g, "");
    if (/^(112|100|101|102|108|1091|1098)$/.test(rawClick)) return;
    const wantDigits = a.dataset.crwoTel || digitsOnly(rawClick);
    if (!liveOrder || !opt || !myUid) {
      showMiniToast("🔒 Number hidden — Web Call works on active orders.");
      return;
    }
    const peers = (liveOrder.peers || []).filter((p) => p.id && p.id !== myUid);
    const exact = wantDigits ? peers.find((p) => digitsOnly(p.phone) === wantDigits) : null;
    if (exact) {
      void startCrwoVoiceCall({
        sb: opt.sb,
        orderType: liveOrder.type,
        orderId: liveOrder.id,
        myId: myUid,
        myName: myName || opt.appRole,
        myRole: opt.appRole,
        myPhone,
        calleeId: exact.id,
        calleeRole: exact.role,
        peerName: exact.name || exact.label,
        peerRole: exact.role,
        peerPhone: exact.showPhone ? (exact.phone || "") : "",
        peerShowPhone: Boolean(exact.showPhone),
        mode: "outgoing",
      });
    } else {
      openDirectCallPicker(liveOrder);
    }
  }, true);
}


function findPrivacyHostElement(): HTMLElement | null {
  const headings = Array.from(document.querySelectorAll("h1,h2,h3,h4")).filter(
    (el) => !el.closest('[role="dialog"], .fixed, #crwo-lhw-modal, #modal')
  ) as HTMLElement[];
  const heading =
    headings.find((el) =>
      /^(captain profile|my profile|customer profile|owner profile|restaurant profile|shop profile|kirana store profile|my account|account details)\b/i.test(
        (el.textContent || "").trim()
      )
    ) ||
    headings.find((el) =>
      /\b(profile|saved address|owner profile|restaurant profile|shop profile|my account|account details)\b/i.test(
        (el.textContent || "").trim()
      )
    );
  if (!heading) return null;
  let host: HTMLElement | null = (heading.closest(".surface-card,form,section") || heading.closest("div")) as HTMLElement | null;
  let guard = 0;
  while (host && host.parentElement && guard++ < 6) {
    const pEl = host.parentElement;
    if (pEl === document.body || pEl.tagName === "MAIN") break;
    const cs = window.getComputedStyle(pEl);
    const isHorizFlex = (cs.display === "flex" || cs.display === "inline-flex") && cs.flexDirection.startsWith("row");
    const isGrid = cs.display === "grid" || cs.display === "inline-grid";
    if (isHorizFlex || isGrid) host = pEl;
    else break;
  }
  return host && host.parentElement ? host : null;
}

function syncPrivacyToggleCard() {
  if (!opt || !myUid) {
    document.getElementById("crwo-lhw-priv-card")?.remove();
    return;
  }
  const host = findPrivacyHostElement();
  if (!host || !host.parentElement) {
    document.getElementById("crwo-lhw-priv-card")?.remove();
    return;
  }
  let card = document.getElementById("crwo-lhw-priv-card");
  if (card && card.dataset.sp === (myShowPhone ? "1" : "0") && card.nextElementSibling === host) return;
  card?.remove();
  card = document.createElement("div");
  card.id = "crwo-lhw-priv-card";
  card.dataset.sp = myShowPhone ? "1" : "0";
  card.style.cssText = "width:100%;box-sizing:border-box;flex:0 0 auto;margin:10px 0;padding:12px 14px;border-radius:16px;border:1px solid rgba(16,185,129,.45);background:rgba(15,23,42,.92);display:flex;align-items:center;justify-content:space-between;gap:12px;color:#f8fafc;font-size:12px;";
  card.innerHTML = `<div style="min-width:0;flex:1;">
    <div style="font-weight:900;color:#6ee7b7;">${myShowPhone ? "📱 Phone Number Visible" : "🔒 Phone Number Hidden (Private)"}</div>
    <div style="font-size:10px;color:#cbd5e1;margin-top:2px;">${myShowPhone ? "ON — Other party sees Ph Call next to Web Call." : "OFF (Default) — Only private Web Call allowed."}</div>
  </div>
  <button id="crwo-lhw-priv-btn" type="button" style="flex-shrink:0;padding:6px 14px;border-radius:9999px;border:none;font-size:11px;font-weight:900;cursor:pointer;background:${myShowPhone ? "#059669" : "#334155"};color:#ffffff;">${myShowPhone ? "ON" : "OFF"}</button>`;
  host.parentElement.insertBefore(card, host);

  document.getElementById("crwo-lhw-priv-btn")?.addEventListener("click", async () => {
    const next = !myShowPhone;
    try {
      await opt!.sb.from("profiles").update({ show_phone: next }).eq("id", myUid);
      if (opt!.appRole === "restaurant" || opt!.appRole === "kirana") {
        await opt!.sb.from("merchants").update({ show_phone: next }).eq("id", myUid);
      }
      myShowPhone = next;
      showMiniToast(next ? "📱 Phone number visible (Ph Call enabled)" : "🔒 Phone number hidden (Web Call only)");
      syncPrivacyToggleCard();
    } catch {
      showMiniToast("Failed to update privacy setting");
    }
  });
}


let fcmRegisteredFor = "";
async function registerFcmTokenSafe(sb: SupabaseClient, uid: string, appRole: string) {
  if (!uid || fcmRegisteredFor === uid) return;
  try {
    const cap = (window as any).Capacitor;
    if (!cap || typeof cap.isNativePlatform !== "function" || !cap.isNativePlatform()) return;
    const PN = cap.Plugins?.PushNotifications;
    if (!PN) return;
    fcmRegisteredFor = uid;
    const perm = await PN.requestPermissions();
    if (perm?.receive !== "granted") return;
    await PN.addListener("registration", async (tok: any) => {
      const val = String(tok?.value || "");
      if (!val) return;
      try {
        await sb.from("profiles").update({ fcm_token: val, fcm_token_updated_at: new Date().toISOString() }).eq("id", uid);
        if (appRole === "restaurant" || appRole === "kirana") {
          await sb.from("merchants").update({ fcm_token: val }).eq("id", uid);
        }
      } catch {}
    });
    await PN.register();
  } catch {}
}


let lastBubbleState: boolean | null = null;
async function syncFloatingBubble() {
  try {
    const nat = (window as any).CrwoNative;
    if (!nat || typeof nat.setBubbleOnline !== "function") return;
    if (!opt || !myUid) {
      if (lastBubbleState !== false) { lastBubbleState = false; nat.setBubbleOnline(false); }
      return;
    }
    let shouldShow = false;
    if (opt.appRole === "customer") {
      shouldShow = Boolean(liveOrder);
    } else if (opt.appRole === "rider") {
      const r = await opt.sb.from("profiles").select("is_online").eq("id", myUid).maybeSingle();
      shouldShow = Boolean(r.data?.is_online) || Boolean(liveOrder);
    } else {
      const r = await opt.sb.from("merchants").select("is_online").eq("id", myUid).maybeSingle();
      shouldShow = Boolean(r.data?.is_online) || Boolean(liveOrder);
    }
    if (lastBubbleState !== shouldShow) {
      lastBubbleState = shouldShow;
      nat.setBubbleOnline(shouldShow);
    }
  } catch {}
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
    #crwo-lhw-bar{position:relative;z-index:45;display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:4px 10px;background:linear-gradient(90deg,rgba(80,7,36,.96),rgba(15,23,42,.96));border-bottom:1px solid rgba(244,114,182,.45);font-size:11px;color:#fdf2f8;}
    #crwo-lhw-actions{display:flex;align-items:center;gap:6px;flex-shrink:0;}
    #crwo-lhw-call-btn{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 10px;border-radius:9999px;border:1px solid rgba(110,231,183,.85);background:#059669;color:#ffffff;font-size:10px;font-weight:900;cursor:pointer;flex-shrink:0;white-space:nowrap;}
    #crwo-lhw-call-btn:active{transform:scale(.95)}
    #crwo-lhw-ph-btn{display:inline-flex;align-items:center;gap:3px;height:24px;padding:0 9px;border-radius:9999px;border:1px solid rgba(56,189,248,.85);background:#0284c7;color:#ffffff;font-size:10px;font-weight:900;text-decoration:none;flex-shrink:0;white-space:nowrap;}
    #crwo-lhw-hdr-btn{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 9px;border-radius:9999px;border:1px solid rgba(254,240,138,.75);background:#dc2626;color:#ffffff;font-size:10px;font-weight:900;cursor:pointer;flex-shrink:0;white-space:nowrap;animation:crwoTriGlow 2s infinite ease-in-out;}
    #crwo-lhw-hdr-btn:active{transform:scale(.95)}
  `;
  document.head.appendChild(st);
}

function removeBar() {
  document.getElementById("crwo-lhw-bar")?.remove();
  document.getElementById("crwo-lhw-hdr-btn")?.remove();
  document.getElementById("crwo-lhw-call-btn")?.remove();
}

function openDirectCallPicker(order: ActiveOrderRef) {
  if (!opt || !myUid) return;
  const peers = (order.peers || []).filter((p) => p.id && p.id !== myUid);
  if (peers.length === 0) {
    showMiniToast(order.type === "ride" || order.type === "parcel" ? "Waiting for rider to accept order..." : "Peer not assigned yet — try again shortly.");
    return;
  }
  const dialPeer = (p: PeerInfo) => {
    document.getElementById("crwo-lhw-picker")?.remove();
    void startCrwoVoiceCall({
      sb: opt!.sb,
      orderType: order.type,
      orderId: order.id,
      myId: myUid,
      myName: myName || opt!.appRole,
      myRole: opt!.appRole,
      myPhone,
      calleeId: p.id,
      calleeRole: p.role,
      peerName: p.name || p.label,
      peerRole: p.role,
      peerPhone: p.showPhone ? (p.phone || "") : "",
      peerShowPhone: Boolean(p.showPhone),
      mode: "outgoing",
    });
  };
  if (peers.length === 1) {
    dialPeer(peers[0]);
    return;
  }
  document.getElementById("crwo-lhw-picker")?.remove();
  const pk = document.createElement("div");
  pk.id = "crwo-lhw-picker";
  pk.className = "fixed inset-0 z-[100080] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm";
  pk.innerHTML = `<div class="w-full max-w-xs rounded-3xl border border-emerald-500/50 bg-slate-950 p-5 text-white shadow-2xl space-y-3">
    <div class="flex items-center justify-between">
      <h3 class="text-sm font-black text-emerald-300">📞 Direct Web Call</h3>
      <button id="crwo-lhw-pkx" type="button" class="text-xs font-bold text-slate-400">Close</button>
    </div>
    <p class="text-[11px] text-slate-300">Call directly without creating a Help Support ticket:</p>
    <div class="space-y-2">
      ${peers.map((p, idx) => `<div class="w-full flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5">
        <div class="min-w-0"><p class="text-xs font-black text-white truncate">${esc(p.name || p.label)}</p><p class="text-[10px] font-bold uppercase text-emerald-300">${esc(p.label)} • ${p.showPhone && p.phone ? esc(p.phone) : "🔒 Hidden"}</p></div>
        <div class="flex shrink-0 gap-1.5">
          <button type="button" data-pidx="${idx}" class="rounded-full bg-emerald-500 px-2.5 py-1 text-[10px] font-black text-slate-950">Web Call</button>
          ${p.showPhone && p.phone ? `<a href="tel:${esc(p.phone)}" data-crwo-allow-tel="1" class="rounded-full bg-sky-500 px-2.5 py-1 text-[10px] font-black text-white">Ph Call</a>` : ""}
        </div>
      </div>`).join("")}
    </div>
  </div>`;
  document.body.appendChild(pk);
  document.getElementById("crwo-lhw-pkx")?.addEventListener("click", () => pk.remove());
  pk.addEventListener("click", (e) => { if (e.target === pk) pk.remove(); });
  pk.querySelectorAll<HTMLElement>("[data-pidx]").forEach((btn) => {
    btn.onclick = () => {
      const p = peers[Number(btn.dataset.pidx)];
      if (p) dialPeer(p);
    };
  });
}

function syncHeaderBar() {
  if (!myUid || !liveOrder) {
    removeBar();
    return;
  }
  const peersOut = liveOrder.peers.filter((p) => p.id && p.id !== myUid);
  const hasPeerFlag = peersOut.length > 0 ? "1" : "0";
  const singlePh = peersOut.length === 1 && peersOut[0].showPhone && peersOut[0].phone ? peersOut[0].phone : "";
  const existing = document.getElementById("crwo-lhw-bar") as HTMLDivElement | null;
  if (existing && existing.dataset.oid === liveOrder.id && existing.dataset.st === liveOrder.status && existing.dataset.hp === hasPeerFlag && existing.dataset.ph === (singlePh ? "1" : "0")) return;
  removeBar();

  const header = document.querySelector("header");
  const bar = document.createElement("div");
  bar.id = "crwo-lhw-bar";
  bar.dataset.oid = liveOrder.id;
  bar.dataset.st = liveOrder.status;
  bar.dataset.hp = hasPeerFlag;
  bar.dataset.ph = singlePh ? "1" : "0";

  const left = document.createElement("div");
  left.style.cssText = "display:flex;align-items:center;gap:5px;min-width:0;overflow:hidden;";
  left.innerHTML = `<span style="display:inline-block;width:7px;height:7px;border-radius:9999px;background:#34d399;flex-shrink:0;"></span><span style="font-weight:900;letter-spacing:.02em;white-space:nowrap;color:#fbcfe8;">LIVE ${esc(liveOrder.type.toUpperCase())}</span><span style="font-family:monospace;font-size:10px;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(liveOrder.code)}</span>`;

  const actions = document.createElement("div");
  actions.id = "crwo-lhw-actions";

  // Standalone Web Call button (NO Help Support ticket required!)
  const callBtn = document.createElement("button");
  callBtn.id = "crwo-lhw-call-btn";
  callBtn.type = "button";
  callBtn.innerHTML = `<span>📞</span><span>Web Call</span>`;
  callBtn.style.opacity = hasPeerFlag === "1" ? "1" : "0.65";
  callBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (liveOrder) openDirectCallPicker(liveOrder);
  };

  const btn = document.createElement("button");
  btn.id = "crwo-lhw-hdr-btn";
  btn.type = "button";
  btn.innerHTML = `<svg viewBox="0 0 24 22" width="12" height="11"><path d="M12 1L23 21H1L12 1z" fill="#fef08a" stroke="#7f1d1d" stroke-width="1.4" stroke-linejoin="round"/><rect x="11" y="7" width="2" height="7" rx="1" fill="#7f1d1d"/><circle cx="12" cy="17.2" r="1.4" fill="#7f1d1d"/></svg><span>Help</span>`;
  btn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (liveOrder) void startTicket(liveOrder.type, liveOrder.id, liveOrder.reqRole);
  };

  actions.appendChild(callBtn);
  if (singlePh) {
    const phBtn = document.createElement("a");
    phBtn.id = "crwo-lhw-ph-btn";
    phBtn.href = `tel:${singlePh}`;
    phBtn.dataset.crwoAllowTel = "1";
    phBtn.innerHTML = `<span>📱</span><span>Ph Call</span>`;
    actions.appendChild(phBtn);
  }
  actions.appendChild(btn);
  bar.appendChild(left);
  bar.appendChild(actions);

  if (header && header.parentNode) {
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

async function resolvePeers(orderType: string, orderId: string, customerId?: string | null, riderId?: string | null, merchantId?: string | null): Promise<PeerInfo[]> {
  if (!opt) return [];
  const key = `${orderType}:${orderId}:${customerId || ""}:${riderId || ""}:${merchantId || ""}`;
  if (key === cachedPeerKey && cachedPeers.length >= 0) return cachedPeers;
  const sb = opt.sb;
  const peers: PeerInfo[] = [];
  try {
    const profIds = [customerId, riderId].filter((x): x is string => Boolean(x && x !== myUid));
    const profMap: Record<string, { full_name: string; phone: string; show_phone: boolean }> = {};
    if (profIds.length > 0) {
      const pr = await sb.from("profiles").select("id,full_name,phone,show_phone").in("id", profIds);
      (pr.data || []).forEach((u: any) => { profMap[u.id] = { full_name: u.full_name || "", phone: u.phone || "", show_phone: Boolean(u.show_phone) }; });
    }
    if (customerId && customerId !== myUid) {
      peers.push({ id: customerId, role: "customer", label: "Customer", name: profMap[customerId]?.full_name || "Customer", phone: profMap[customerId]?.phone || "", showPhone: Boolean(profMap[customerId]?.show_phone) });
    }
    if (riderId && riderId !== myUid) {
      peers.push({ id: riderId, role: "rider", label: "Rider", name: profMap[riderId]?.full_name || "Rider", phone: profMap[riderId]?.phone || "", showPhone: Boolean(profMap[riderId]?.show_phone) });
    }
    if (merchantId && merchantId !== myUid) {
      const mr = await sb.from("merchants").select("shop_name,owner_name,phone,show_phone").eq("id", merchantId).maybeSingle();
      const isKir = orderType === "grocery" || orderType === "kirana";
      peers.push({
        id: merchantId,
        role: isKir ? "kirana" : "restaurant",
        label: isKir ? "Kirana Store" : "Restaurant",
        name: mr.data?.shop_name || mr.data?.owner_name || (isKir ? "Kirana Store" : "Restaurant"),
        phone: mr.data?.phone || "",
        showPhone: Boolean(mr.data?.show_phone),
      });
    }
    cachedPeerKey = key;
    cachedPeers = peers;
  } catch {}
  return peers;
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
        sb.from("rides").select("id,status,customer_id,rider_id").eq(col, myUid).in("status", ["searching", "accepted", "arrived", "started", "reached_drop"]).order("created_at", { ascending: false }).limit(1),
        sb.from("parcel_orders").select("id,status,customer_id,rider_id").eq(col, myUid).in("status", ["searching", "accepted", "arrived", "picked_up", "started", "reached_drop"]).order("created_at", { ascending: false }).limit(1),
        sb.from("commerce_orders").select("id,order_type,order_code,status,customer_id,rider_id,merchant_id").eq(col, myUid).not("status", "in", "(delivered,cancelled)").order("created_at", { ascending: false }).limit(1),
      ]);
      if (r1.data?.[0]) {
        const d = r1.data[0];
        const peers = await resolvePeers("ride", d.id, d.customer_id, d.rider_id, null);
        found = { type: "ride", id: d.id, code: "RD" + String(d.id).slice(0, 6).toUpperCase(), reqRole: role, status: d.status, customerId: d.customer_id, riderId: d.rider_id, peers };
      } else if (r2.data?.[0]) {
        const d = r2.data[0];
        const peers = await resolvePeers("parcel", d.id, d.customer_id, d.rider_id, null);
        found = { type: "parcel", id: d.id, code: "PK" + String(d.id).slice(0, 6).toUpperCase(), reqRole: role, status: d.status, customerId: d.customer_id, riderId: d.rider_id, peers };
      } else if (r3.data?.[0]) {
        const d = r3.data[0];
        const peers = await resolvePeers(d.order_type, d.id, d.customer_id, d.rider_id, d.merchant_id);
        found = { type: d.order_type, id: d.id, code: d.order_code || "", reqRole: role, status: d.status, customerId: d.customer_id, riderId: d.rider_id, merchantId: d.merchant_id, peers };
      }
    } else {
      const oType = role === "kirana" ? "grocery" : "food";
      const r = await sb.from("commerce_orders").select("id,order_type,order_code,status,customer_id,rider_id,merchant_id").eq("merchant_id", myUid).eq("order_type", oType).not("status", "in", "(delivered,cancelled)").order("created_at", { ascending: false }).limit(1);
      if (r.data?.[0]) {
        const d = r.data[0];
        const peers = await resolvePeers(oType, d.id, d.customer_id, d.rider_id, d.merchant_id);
        found = { type: oType, id: d.id, code: d.order_code || "", reqRole: role, status: d.status, customerId: d.customer_id, riderId: d.rider_id, merchantId: d.merchant_id, peers };
      }
    }
  } catch {}
  liveOrder = found;
  syncHeaderBar();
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


let cancelSearchingPending = false;
async function cancelSearchingTicketNow(tid?: string) {
  const id = tid || (ticket && ticket.status === "searching" ? ticket.id : "");
  if (!id || !opt) return;
  try {
    await opt.sb.from("live_support_tickets")
      .update({ status: "cancelled", closed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("status", "searching");
  } catch {}
  try { if (msgCh) { opt.sb.removeChannel(msgCh); msgCh = null; } } catch {}
  if (ticket && ticket.id === id) { ticket = null; msgs = []; }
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
  cancelSearchingPending = false;
  document.getElementById("crwo-lhw-waitx")?.addEventListener("click", () => { cancelSearchingPending = true; modalOpen = false; m.classList.add("hidden"); void cancelSearchingTicketNow(); });

  try {
    const r = await opt.sb.rpc("create_live_support_ticket", { p_order_type: orderType, p_order_id: orderId, p_requester_role: reqRole, p_note: "" });
    if (r.error) throw r.error;
    ticket = r.data;
    if (cancelSearchingPending && ticket?.id && ticket?.status === "searching") { cancelSearchingPending = false; await cancelSearchingTicketNow(ticket.id); return; }
    const ms = await opt.sb.from("live_support_messages").select("*").eq("ticket_id", ticket.id).order("created_at", { ascending: true });
    msgs = ms.data || [];
    if (msgCh) { try { opt.sb.removeChannel(msgCh); } catch {} }
    msgCh = opt.sb.channel(`lhw-${ticket.id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "live_support_tickets", filter: `id=eq.${ticket.id}` }, (p: any) => { ticket = p.new; renderModal(); })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "live_support_messages", filter: `ticket_id=eq.${ticket.id}` }, (p: any) => { if (!msgs.some((x) => x.id === p.new.id)) { msgs.push(p.new); renderModal(); } })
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
      <p class="text-[11px] text-pink-200/70">Stay on this screen to connect. Closing cancels this request.</p>
      <button id="crwo-lhw-bg" type="button" class="rounded-xl border border-red-500/60 bg-red-600/20 px-4 py-2.5 text-xs font-black text-red-200">✕ Cancel Request</button>
    </div>`;
    document.getElementById("crwo-lhw-bg")?.addEventListener("click", async () => { modalOpen = false; m.classList.add("hidden"); await cancelSearchingTicketNow(); showMiniToast("Help request cancelled."); });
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
        return `<div style="display:flex;justify-content:${me ? "flex-end" : "flex-start"};margin:3px 0;"><div style="max-width:85%;padding:7px 11px;border-radius:14px;font-size:12px;font-weight:700;color:#fff;background:${me ? "#2563eb" : "#db2777"};">${esc(x.body)}</div></div>`;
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
    void startCrwoVoiceCall({
      sb: opt.sb,
      room,
      orderType: "care",
      orderId: ticket.order_id || null,
      myId: myUid,
      myName,
      myRole: opt.appRole,
      myPhone,
      calleeId: ticket.representative_id || undefined,
      calleeRole: "care",
      peerName: ticket.representative_name || "CRWO Care",
      peerRole: "care",
      peerPhone: ticket.representative_phone || "",
      mode: "outgoing",
    });
  });
  document.getElementById("crwo-lhw-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = document.getElementById("crwo-lhw-inp") as HTMLInputElement;
    const body = inp.value.trim(); if (!body) return; inp.value = "";
    const im = await opt!.sb.from("live_support_messages").insert({ ticket_id: ticket.id, sender_id: myUid, sender_role: ticket.requester_role, sender_name: myName, body }).select("*").single();
    if (im.data && !msgs.some((x) => x.id === im.data.id)) { msgs.push(im.data); renderModal(); }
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
    if (myUid) {
      myName = u?.user_metadata?.full_name || opt.appRole;
      try {
        const pr = await opt.sb.from("profiles").select("full_name,phone,show_phone").eq("id", myUid).maybeSingle();
        if (pr.data?.full_name) myName = pr.data.full_name;
        if (pr.data?.phone) myPhone = pr.data.phone;
        myShowPhone = Boolean(pr.data?.show_phone);
        if (opt.appRole === "restaurant" || opt.appRole === "kirana") {
          const mr = await opt.sb.from("merchants").select("show_phone").eq("id", myUid).maybeSingle();
          if (mr.data) myShowPhone = Boolean(mr.data.show_phone);
        }
      } catch {}
      // Start root direct_calls incoming listener (NO Help ticket needed!)
      startDirectCallListener(opt.sb, myUid, myName);
      void registerFcmTokenSafe(opt.sb, myUid, opt.appRole);
      ensureOrderRealtime();
      await detectLiveOrder();
      void syncFloatingBubble();
      await checkPenaltiesBanner();
    } else {
      stopDirectCallListener(opt.sb);
      liveOrder = null;
      cachedPeerKey = "";
      cachedPeers = [];
      removeBar();
      void syncFloatingBubble();
    }
  } catch {}
}

export function startLiveHelpWidget(options: LiveHelpOptions): void {
  opt = options;
  if (started) { void syncUser(); return; }
  started = true;
  injectStyles();
  attachPrivateCallInterceptor();
  (window as any).__crwoSyncPrivCard = syncPrivacyToggleCard;
  void syncUser();
  options.sb.auth.onAuthStateChange(() => { void syncUser(); });
  if (!(window as any).crwoLhwPageHide) { (window as any).crwoLhwPageHide = true; window.addEventListener("pagehide", () => { if (ticket && ticket.status === "searching") void cancelSearchingTicketNow(ticket.id); }); }
  window.setInterval(() => { syncHeaderBar(); maskTelLinksForPrivacy(); syncPrivacyToggleCard(); }, 1000);
  window.setInterval(() => { void detectLiveOrder(); void syncFloatingBubble(); }, 5000);
  window.setInterval(async () => {
    if (!opt || !ticket || !modalOpen) return;
    try {
      const ms = await opt.sb.from("live_support_messages").select("*").eq("ticket_id", ticket.id).order("created_at", { ascending: true });
      if (!ms.error && Array.isArray(ms.data) && ms.data.length !== msgs.length) { msgs = ms.data; renderModal(); }
    } catch {}
  }, 2500);
}
