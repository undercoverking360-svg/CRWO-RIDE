import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

export interface VoiceCallParams {
  sb: SupabaseClient;
  room?: string;
  callId?: string;
  orderType?: string;
  orderId?: string | null;
  myId: string;
  myName: string;
  myRole?: string;
  myPhone?: string;
  calleeId?: string;
  calleeRole?: string;
  peerName: string;
  peerRole?: string;
  peerPhone?: string;
  mode: "outgoing" | "incoming";
  offer?: RTCSessionDescriptionInit;
}

const RTC_CFG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
  ],
};

let pc: RTCPeerConnection | null = null;
let localStream: MediaStream | null = null;
let sigCh: RealtimeChannel | null = null;
let remoteAudio: HTMLAudioElement | null = null;
let timerInt: number | null = null;
let ringInt: number | null = null;
let statusPollInt: number | null = null;
let autoMissTimer: number | null = null;
let callStart = 0;
let muted = false;
let callActive = false;
let activeCallId = "";
let activeRoom = "";
let pendingOffer: RTCSessionDescriptionInit | null = null;
let lastOfferSent: RTCSessionDescriptionInit | null = null;
let answering = false;

// Root incoming listener state
let directListenUid = "";
let directListenCh: RealtimeChannel | null = null;
let directPollInt: number | null = null;
const seenCallIds = new Set<string>();

// Legacy room listener state (kept for Care chat compatibility)
let listenCh: RealtimeChannel | null = null;
let listenRoom = "";
let callCtx: AudioContext | null = null;

function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function cleanRoom(r: string): string {
  return String(r || "").replace(/[^a-zA-Z0-9_-]/g, "");
}

function playRingTone() {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    callCtx = callCtx || new Ctx();
    if (callCtx!.state === "suspended") void callCtx!.resume();
    const now = callCtx!.currentTime;
    const tone = (f: number, st: number, d: number) => {
      const o = callCtx!.createOscillator();
      const g = callCtx!.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(f, st);
      g.gain.setValueAtTime(0.001, st);
      g.gain.linearRampToValueAtTime(0.24, st + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, st + d);
      o.connect(g);
      g.connect(callCtx!.destination);
      o.start(st);
      o.stop(st + d);
    };
    tone(440, now, 0.34);
    tone(554.37, now + 0.36, 0.34);
    tone(659.25, now + 0.72, 0.3);
    if (navigator.vibrate) navigator.vibrate([300, 140, 300]);
  } catch {}
}

function stopRing() {
  if (ringInt) { window.clearInterval(ringInt); ringInt = null; }
  if (autoMissTimer) { window.clearTimeout(autoMissTimer); autoMissTimer = null; }
}

function stopStatusPoll() {
  if (statusPollInt) { window.clearInterval(statusPollInt); statusPollInt = null; }
}

function getModal(): HTMLElement {
  let el = document.getElementById("crwo-vc-modal");
  if (!el) {
    el = document.createElement("div");
    el.id = "crwo-vc-modal";
    el.className = "fixed inset-0 z-[100085] flex items-center justify-center bg-black/95 p-5 backdrop-blur-md";
    document.body.appendChild(el);
  }
  el.classList.remove("hidden");
  return el;
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function roleLabel(r?: string): string {
  const s = String(r || "").toLowerCase();
  if (s === "rider") return "Rider";
  if (s === "customer") return "Customer";
  if (s === "restaurant") return "Restaurant";
  if (s === "kirana") return "Kirana Store";
  if (s === "care" || s === "representative") return "CRWO Care";
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}

function orderBadge(t?: string): string {
  const s = String(t || "").toLowerCase();
  if (s === "grocery" || s === "kirana") return "KIRANA CALL";
  if (s === "food") return "FOOD CALL";
  if (s === "parcel") return "PARCEL CALL";
  if (s === "care") return "CARE CALL";
  return "DIRECT VOICE";
}

export async function updateDirectCallStatus(sb: SupabaseClient | undefined, callId: string, status: string) {
  if (!sb || !callId) return;
  try {
    await sb.from("direct_calls").update({ status, updated_at: new Date().toISOString() }).eq("id", callId);
  } catch {}
}

export function endCrwoVoiceCall(sb?: SupabaseClient, sendHangup = true, dbStatus = "ended") {
  stopRing();
  stopStatusPoll();
  if (timerInt) { window.clearInterval(timerInt); timerInt = null; }
  const cid = activeCallId;
  activeCallId = "";
  activeRoom = "";
  pendingOffer = null;
  lastOfferSent = null;
  answering = false;
  if (sendHangup && sigCh) {
    try { void sigCh.send({ type: "broadcast", event: "hangup", payload: {} }); } catch {}
  }
  if (sendHangup && cid && sb) {
    void updateDirectCallStatus(sb, cid, dbStatus);
  }
  if (pc) { try { pc.close(); } catch {} pc = null; }
  if (localStream) { localStream.getTracks().forEach((t) => { try { t.stop(); } catch {} }); localStream = null; }
  if (sigCh && sb) { try { sb.removeChannel(sigCh); } catch {} }
  sigCh = null;
  if (remoteAudio) { try { remoteAudio.srcObject = null; remoteAudio.remove(); } catch {} remoteAudio = null; }
  document.getElementById("crwo-vc-modal")?.remove();
  callActive = false;
  muted = false;
}

function renderActiveCallUi(params: VoiceCallParams, statusText: string, showAnswer = false) {
  const el = getModal();
  const initials = esc(String(params.peerName || "C").trim().slice(0, 2).toUpperCase());
  const roleTxt = roleLabel(params.peerRole);
  el.innerHTML = `
    <div class="w-full max-w-xs rounded-[32px] border border-emerald-500/45 bg-gradient-to-b from-[#042117] via-slate-950 to-black p-7 text-center text-white shadow-2xl space-y-6">
      <div class="space-y-1">
        <span class="inline-block rounded-full border border-emerald-400/45 bg-emerald-500/15 px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-300">${esc(orderBadge(params.orderType))}</span>
        <p id="crwo-vc-status" class="text-xs font-bold text-amber-200">${esc(statusText)}</p>
      </div>
      <div class="relative mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-500 text-3xl font-black text-slate-950 shadow-[0_0_40px_rgba(16,185,129,0.45)] ${showAnswer ? "animate-pulse" : ""}">
        ${initials}
      </div>
      <div>
        <h3 class="text-xl font-black">${esc(params.peerName || "CRWO User")}</h3>
        ${roleTxt ? `<p class="text-[11px] font-bold uppercase tracking-wide text-emerald-300 mt-0.5">${esc(roleTxt)}</p>` : ""}
        ${params.peerPhone ? `<p class="mt-0.5 font-mono text-xs text-slate-400">${esc(params.peerPhone)}</p>` : ""}
      </div>
      ${showAnswer ? `
        <div class="grid grid-cols-2 gap-4 pt-2">
          <button id="crwo-vc-dec" type="button" class="flex flex-col items-center gap-1.5"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-xl font-black shadow-lg">✕</span><span class="text-[10px] font-bold text-red-300">Decline</span></button>
          <button id="crwo-vc-ans" type="button" class="flex flex-col items-center gap-1.5"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-xl font-black text-slate-950 shadow-lg animate-bounce">📞</span><span class="text-[10px] font-bold text-emerald-300">Answer</span></button>
        </div>
        ${params.peerPhone ? `<a href="tel:${esc(params.peerPhone)}" class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-[10px] font-bold text-emerald-300">📱 Direct SIM Call</a>` : ""}` : `
        <div class="flex items-center justify-center gap-5 pt-2">
          <button id="crwo-vc-mute" type="button" class="flex flex-col items-center gap-1"><span class="flex h-12 w-12 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-lg">${muted ? "🔇" : "🎤"}</span><span class="text-[10px] text-slate-300">${muted ? "Unmute" : "Mute"}</span></button>
          ${params.peerPhone ? `<a href="tel:${esc(params.peerPhone)}" class="flex flex-col items-center gap-1"><span class="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/15 text-lg">📱</span><span class="text-[10px] text-emerald-300">Phone</span></a>` : ""}
          <button id="crwo-vc-end" type="button" class="flex flex-col items-center gap-1"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-xl font-black shadow-lg">✕</span><span class="text-[10px] font-bold text-red-300">End</span></button>
        </div>`}
      <p id="crwo-vc-err" class="hidden text-[11px] font-semibold text-amber-300"></p>
    </div>`;

  document.getElementById("crwo-vc-end")?.addEventListener("click", () => endCrwoVoiceCall(params.sb, true, "ended"));
  document.getElementById("crwo-vc-dec")?.addEventListener("click", () => endCrwoVoiceCall(params.sb, true, "declined"));
  document.getElementById("crwo-vc-mute")?.addEventListener("click", () => {
    muted = !muted;
    localStream?.getAudioTracks().forEach((t) => { t.enabled = !muted; });
    const btn = document.getElementById("crwo-vc-mute");
    if (btn) btn.innerHTML = `<span class="flex h-12 w-12 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-lg">${muted ? "🔇" : "🎤"}</span><span class="text-[10px] text-slate-300">${muted ? "Unmute" : "Mute"}</span>`;
  });
}

function setStatus(txt: string) {
  const s = document.getElementById("crwo-vc-status");
  if (s) s.textContent = txt;
}

function showErr(txt: string) {
  const e = document.getElementById("crwo-vc-err");
  if (e) { e.textContent = txt; e.classList.remove("hidden"); }
}

function startCallTimer() {
  if (timerInt) return;
  stopRing();
  callStart = Date.now();
  setStatus("Connected • 00:00");
  timerInt = window.setInterval(() => {
    const sec = Math.floor((Date.now() - callStart) / 1000);
    setStatus(`Connected • ${fmtTime(sec)}`);
  }, 1000);
}

async function setupPcAndMic(params: VoiceCallParams, pendingIce: RTCIceCandidateInit[]): Promise<boolean> {
  if (pc) return true;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showErr("Voice call unavailable on this WebView — tap Phone icon for direct SIM call.");
    return false;
  }
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
  } catch {
    showErr("Mic permission blocked — allow microphone or tap Phone icon for SIM call.");
    return false;
  }
  pc = new RTCPeerConnection(RTC_CFG);
  localStream.getTracks().forEach((t) => pc!.addTrack(t, localStream!));
  pc.ontrack = (ev) => {
    if (!remoteAudio) {
      remoteAudio = document.createElement("audio");
      remoteAudio.autoplay = true;
      (remoteAudio as any).playsInline = true;
      document.body.appendChild(remoteAudio);
    }
    remoteAudio.srcObject = ev.streams[0];
    void remoteAudio.play().catch(() => {});
    startCallTimer();
  };
  pc.onicecandidate = (ev) => {
    if (ev.candidate && sigCh) {
      void sigCh.send({ type: "broadcast", event: "ice", payload: { candidate: ev.candidate, from: params.myId } });
    }
  };
  pc.onconnectionstatechange = () => {
    if (pc?.connectionState === "connected") startCallTimer();
    if (pc?.connectionState === "failed" || pc?.connectionState === "disconnected") setStatus("Reconnecting...");
  };
  if (pendingIce.length && pc.remoteDescription) {
    for (const c of pendingIce.splice(0)) {
      try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {}
    }
  }
  return true;
}

export async function startCrwoVoiceCall(params: VoiceCallParams): Promise<void> {
  if (callActive) return;
  callActive = true;
  const rm = cleanRoom(
    params.room || `dc_${params.orderType || "call"}_${String(params.orderId || "").slice(0, 8)}_${Date.now().toString(36)}`
  );
  activeRoom = rm;
  activeCallId = params.callId || "";
  pendingOffer = params.offer || null;
  lastOfferSent = null;
  answering = false;

  renderActiveCallUi(params, params.mode === "outgoing" ? "Ringing..." : "Incoming Call...", params.mode === "incoming");
  playRingTone();
  ringInt = window.setInterval(playRingTone, 2200);

  // Auto timeout unanswered calls after 45s
  autoMissTimer = window.setTimeout(() => {
    if (!timerInt && callActive) {
      setStatus(params.mode === "outgoing" ? "No answer" : "Missed call");
      window.setTimeout(() => endCrwoVoiceCall(params.sb, true, "missed"), 900);
    }
  }, 45000);

  const pendingIce: RTCIceCandidateInit[] = [];
  sigCh = params.sb.channel(`crwo-vc-${rm}`, { config: { broadcast: { self: false } } });

  const sendOfferNow = () => {
    if (!sigCh || !lastOfferSent || !callActive) return;
    void sigCh.send({
      type: "broadcast",
      event: "offer",
      payload: {
        sdp: lastOfferSent,
        from: params.myId,
        fromName: params.myName,
        fromRole: params.myRole || "",
        fromPhone: params.myPhone || "",
        room: rm,
      },
    });
  };

  const acceptIncomingOffer = async (offer: RTCSessionDescriptionInit) => {
    if (!answering || !pc || !sigCh || pc.remoteDescription) return;
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      for (const c of pendingIce.splice(0)) {
        try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {}
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      void sigCh.send({ type: "broadcast", event: "answer", payload: { sdp: answer, from: params.myId } });
      setStatus("Connecting audio...");
    } catch {}
  };

  sigCh
    .on("broadcast", { event: "ready" }, ({ payload }: any) => {
      if (params.mode === "outgoing" && payload?.from !== params.myId) {
        setStatus("Connecting audio...");
        stopRing();
        sendOfferNow();
      }
    })
    .on("broadcast", { event: "offer" }, async ({ payload }: any) => {
      if (params.mode !== "incoming" || !payload || payload.from === params.myId || !payload.sdp) return;
      pendingOffer = payload.sdp;
      if (answering && pc && !pc.remoteDescription) {
        await acceptIncomingOffer(payload.sdp);
      }
    })
    .on("broadcast", { event: "answer" }, async ({ payload }: any) => {
      if (!pc || payload?.from === params.myId || !payload?.sdp) return;
      if (pc.remoteDescription) return;
      try {
        stopRing();
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        for (const c of pendingIce.splice(0)) {
          try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {}
        }
        startCallTimer();
      } catch {}
    })
    .on("broadcast", { event: "ice" }, async ({ payload }: any) => {
      if (!payload || payload.from === params.myId || !payload.candidate) return;
      if (pc && pc.remoteDescription) {
        try { await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)); } catch {}
      } else {
        pendingIce.push(payload.candidate);
      }
    })
    .on("broadcast", { event: "hangup" }, () => {
      if (callActive) endCrwoVoiceCall(params.sb, false);
    });

  await sigCh.subscribe();

  if (params.mode === "outgoing") {
    // 1. Insert persistent ringing record into public.direct_calls so receiver rings reliably even without Help ticket!
    if (params.calleeId && !activeCallId) {
      try {
        const ins = await params.sb.from("direct_calls").insert({
          room: rm,
          order_type: params.orderType || "ride",
          order_id: params.orderId || null,
          caller_id: params.myId,
          caller_name: params.myName || "CRWO User",
          caller_role: params.myRole || "",
          caller_phone: params.myPhone || "",
          callee_id: params.calleeId,
          callee_name: params.peerName || "CRWO User",
          callee_role: params.calleeRole || params.peerRole || "",
          callee_phone: params.peerPhone || "",
          status: "ringing",
        }).select("id").single();
        if (ins.data?.id) {
          activeCallId = String(ins.data.id);
          seenCallIds.add(activeCallId);
        }
      } catch {}
    }

    // 2. Poll direct_calls status so declined/ended closes caller cleanly
    if (activeCallId) {
      statusPollInt = window.setInterval(async () => {
        if (!callActive || !activeCallId) { stopStatusPoll(); return; }
        try {
          const sr = await params.sb.from("direct_calls").select("status").eq("id", activeCallId).maybeSingle();
          const st = sr.data?.status;
          if (st === "declined") {
            setStatus("Call declined");
            stopRing(); stopStatusPoll();
            window.setTimeout(() => endCrwoVoiceCall(params.sb, false), 900);
          } else if (st === "ended" || st === "missed") {
            endCrwoVoiceCall(params.sb, false);
          } else if (st === "answered" && lastOfferSent && pc && !pc.remoteDescription) {
            stopRing();
            setStatus("Connecting audio...");
            sendOfferNow();
          }
        } catch {}
      }, 2200);
    }

    // 3. Setup mic + create offer
    const ok = await setupPcAndMic(params, pendingIce);
    if (!ok || !pc) return;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    lastOfferSent = offer;
    sendOfferNow();

    // Repeat offer every 2.5s until remote answer arrives
    let retries = 0;
    const ping = window.setInterval(() => {
      retries += 1;
      if (!callActive || !pc || pc.remoteDescription || retries > 14) { window.clearInterval(ping); return; }
      sendOfferNow();
    }, 2500);
  } else {
    // Incoming call: watch DB status so if caller cancels before we answer, popup disappears
    if (activeCallId) {
      statusPollInt = window.setInterval(async () => {
        if (!callActive || !activeCallId) { stopStatusPoll(); return; }
        try {
          const sr = await params.sb.from("direct_calls").select("status").eq("id", activeCallId).maybeSingle();
          const st = sr.data?.status;
          if (st === "ended" || st === "missed" || st === "declined") {
            endCrwoVoiceCall(params.sb, false);
          }
        } catch {}
      }, 2200);
    }

    const bindAnswer = () => {
      document.getElementById("crwo-vc-ans")?.addEventListener("click", async () => {
        stopRing();
        answering = true;
        renderActiveCallUi(params, "Connecting audio...", false);
        if (activeCallId) void updateDirectCallStatus(params.sb, activeCallId, "answered");
        const ok = await setupPcAndMic(params, pendingIce);
        if (!ok || !pc) return;
        // Tell caller we're ready so they immediately send/re-send SDP offer
        void sigCh?.send({ type: "broadcast", event: "ready", payload: { from: params.myId } });
        if (pendingOffer) {
          await acceptIncomingOffer(pendingOffer);
        }
        // Retry 'ready' ping briefly if offer hasn't arrived yet
        let r = 0;
        const rPing = window.setInterval(() => {
          r += 1;
          if (!callActive || !pc || pc.remoteDescription || r > 8) { window.clearInterval(rPing); return; }
          void sigCh?.send({ type: "broadcast", event: "ready", payload: { from: params.myId } });
        }, 1800);
      });
    };
    bindAnswer();
  }
}

function handleIncomingDirectRow(sb: SupabaseClient, myId: string, myName: string, row: any) {
  if (!row || !row.id || row.status !== "ringing") return;
  if (row.callee_id !== myId) return;
  if (seenCallIds.has(row.id) || callActive) return;
  const ageMs = Date.now() - new Date(row.created_at || 0).getTime();
  if (ageMs > 55000) {
    seenCallIds.add(row.id);
    return;
  }
  seenCallIds.add(row.id);
  void startCrwoVoiceCall({
    sb,
    room: row.room,
    callId: row.id,
    orderType: row.order_type || "ride",
    orderId: row.order_id || null,
    myId,
    myName: myName || "CRWO User",
    peerName: row.caller_name || "CRWO User",
    peerRole: row.caller_role || "",
    peerPhone: row.caller_phone || "",
    mode: "incoming",
  });
}

// Persistent root listener — runs whenever user is signed in (NO Help Support ticket required!)
export function startDirectCallListener(sb: SupabaseClient, myId: string, myName: string): void {
  if (!sb || !myId) return;
  if (directListenUid === myId && directListenCh) return;
  stopDirectCallListener(sb);
  directListenUid = myId;

  const poll = async () => {
    if (!directListenUid || callActive) return;
    try {
      const sinceIso = new Date(Date.now() - 55000).toISOString();
      const res = await sb
        .from("direct_calls")
        .select("*")
        .eq("callee_id", myId)
        .eq("status", "ringing")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(1);
      if (res.data?.[0]) handleIncomingDirectRow(sb, myId, myName, res.data[0]);
    } catch {}
  };

  void poll();
  directListenCh = sb
    .channel(`crwo-dc-in-${myId}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "direct_calls", filter: `callee_id=eq.${myId}` }, (p: any) => {
      handleIncomingDirectRow(sb, myId, myName, p.new);
    })
    .subscribe();
  directPollInt = window.setInterval(() => { void poll(); }, 3000);
}

export function stopDirectCallListener(sb?: SupabaseClient): void {
  if (directPollInt) { window.clearInterval(directPollInt); directPollInt = null; }
  if (directListenCh && sb) { try { sb.removeChannel(directListenCh); } catch {} }
  directListenCh = null;
  directListenUid = "";
}

// Legacy room-based broadcast listener (kept for backwards compatibility inside Care chat)
export function listenForIncomingCrwoCalls(sb: SupabaseClient, room: string, myId: string, myName: string, peerPhone?: string): void {
  if (!room || !myId) return;
  const clean = cleanRoom(room);
  if (listenRoom === clean && listenCh) return;
  if (listenCh) { try { sb.removeChannel(listenCh); } catch {} listenCh = null; }
  listenRoom = clean;
  listenCh = sb.channel(`crwo-vc-${clean}`, { config: { broadcast: { self: false } } })
    .on("broadcast", { event: "offer" }, ({ payload }: any) => {
      if (callActive || !payload || payload.from === myId) return;
      if (activeRoom === clean) return;
      void startCrwoVoiceCall({
        sb,
        room: clean,
        myId,
        myName,
        peerName: payload.fromName || "CRWO User",
        peerRole: payload.fromRole || "",
        peerPhone: payload.fromPhone || peerPhone || "",
        mode: "incoming",
        offer: payload.sdp,
      });
    })
    .subscribe();
}
