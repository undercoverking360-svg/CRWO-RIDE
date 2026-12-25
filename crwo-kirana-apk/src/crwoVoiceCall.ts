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
  peerShowPhone?: boolean;
  mode: "outgoing" | "incoming";
  offer?: RTCSessionDescriptionInit;
}

const FALLBACK_ICE: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.relay.metered.ca:80" },
];
let cachedIceServers: RTCIceServer[] | null = null;
let cachedIceAt = 0;

async function getLiveRtcConfig(sb: SupabaseClient): Promise<RTCConfiguration> {
  if (cachedIceServers && Date.now() - cachedIceAt < 300000) {
    return { iceServers: cachedIceServers, iceCandidatePoolSize: 4 };
  }
  try {
    const r = await sb.from("call_ice_config").select("ice_servers").eq("id", "default").maybeSingle();
    const list = Array.isArray(r.data?.ice_servers) ? r.data.ice_servers : null;
    if (list && list.length > 0) {
      cachedIceServers = list as RTCIceServer[];
      cachedIceAt = Date.now();
      return { iceServers: cachedIceServers, iceCandidatePoolSize: 4 };
    }
  } catch {}
  return { iceServers: FALLBACK_ICE, iceCandidatePoolSize: 4 };
}

let pc: RTCPeerConnection | null = null;
let localStream: MediaStream | null = null;
let sigCh: RealtimeChannel | null = null;
let remoteAudio: HTMLAudioElement | null = null;
let timerInt: number | null = null;
let ringInt: number | null = null;
let ringStopTimer: number | null = null;
let ttsInt: number | null = null;
let statsInt: number | null = null;
let statusPollInt: number | null = null;
let autoMissTimer: number | null = null;
let callStart = 0;
let callDurationText = "00:00";
let muted = false;
let callActive = false;
let minimized = false;
let activeParams: VoiceCallParams | null = null;
let activeCallId = "";
let activeRoom = "";
let pendingOffer: RTCSessionDescriptionInit | null = null;
let lastOfferSent: RTCSessionDescriptionInit | null = null;
let localCandidates: RTCIceCandidateInit[] = [];
let answering = false;
let iceRestarted = false;
let prevBytesRx = 0;

let directListenUid = "";
let directListenCh: RealtimeChannel | null = null;
let directPollInt: number | null = null;
const seenCallIds = new Set<string>();

let listenCh: RealtimeChannel | null = null;
let listenRoom = "";
let callCtx: AudioContext | null = null;

function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function cleanRoom(r: string): string {
  return String(r || "").replace(/[^a-zA-Z0-9_-]/g, "");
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

function speakAnnouncement(text: string) {
  try {
    const nat = (window as any).CrwoNative;
    if (nat && typeof nat.speakTts === "function") {
      nat.speakTts(text);
      return;
    }
  } catch {}
  try {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-IN";
      u.rate = 0.96;
      u.pitch = 1.05;
      u.volume = 1.0;
      window.speechSynthesis.speak(u);
    }
  } catch {}
}

function stopSpeech() {
  try {
    const nat = (window as any).CrwoNative;
    if (nat && typeof nat.stopTts === "function") nat.stopTts();
  } catch {}
  try {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  } catch {}
}

function playLoudCallRing(orderType?: string) {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    callCtx = callCtx || new Ctx();
    if (callCtx!.state === "suspended") void callCtx!.resume();
    const now = callCtx!.currentTime;
    const t = String(orderType || "ride").toLowerCase();
    const tone = (f: number, st: number, d: number, type: OscillatorType = "sine", vol = 0.42) => {
      const o = callCtx!.createOscillator();
      const g = callCtx!.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, now + st);
      g.gain.setValueAtTime(0.001, now + st);
      g.gain.exponentialRampToValueAtTime(vol, now + st + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + st + d);
      o.connect(g);
      g.connect(callCtx!.destination);
      o.start(now + st);
      o.stop(now + st + d + 0.02);
    };
    if (t === "parcel") {
      tone(1320, 0.0, 0.16, "square", 0.55);
      tone(990, 0.18, 0.14, "square", 0.52);
      tone(1320, 0.36, 0.16, "square", 0.56);
      tone(1760, 0.54, 0.25, "square", 0.58);
    } else if (t === "grocery" || t === "kirana") {
      tone(1046.5, 0.0, 0.16, "sawtooth", 0.48);
      tone(1568.0, 0.14, 0.18, "sawtooth", 0.52);
      tone(1318.5, 0.34, 0.16, "sawtooth", 0.48);
      tone(1760.0, 0.5, 0.3, "sawtooth", 0.54);
    } else if (t === "food") {
      const o = callCtx!.createOscillator();
      const g = callCtx!.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(680, now);
      o.frequency.linearRampToValueAtTime(1120, now + 0.3);
      o.frequency.linearRampToValueAtTime(680, now + 0.6);
      o.frequency.linearRampToValueAtTime(1120, now + 0.9);
      g.gain.setValueAtTime(0.001, now);
      g.gain.exponentialRampToValueAtTime(0.45, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      o.connect(g); g.connect(callCtx!.destination);
      o.start(now); o.stop(now + 0.98);
    } else {
      tone(659.25, 0.0, 0.5, "sine", 0.48);
      tone(1318.5, 0.0, 0.45, "sine", 0.35);
      tone(880.0, 0.38, 0.45, "sine", 0.42);
    }
    if (navigator.vibrate) navigator.vibrate([320, 120, 320, 120, 280]);
  } catch {}
}

function stopRing() {
  if (ringInt) { window.clearInterval(ringInt); ringInt = null; }
  if (ringStopTimer) { window.clearTimeout(ringStopTimer); ringStopTimer = null; }
  if (ttsInt) { window.clearInterval(ttsInt); ttsInt = null; }
  if (autoMissTimer) { window.clearTimeout(autoMissTimer); autoMissTimer = null; }
  stopSpeech();
  if (callCtx) {
    try { void callCtx.close(); } catch {}
    callCtx = null;
  }
}

function stopStatusPoll() {
  if (statusPollInt) { window.clearInterval(statusPollInt); statusPollInt = null; }
  if (statsInt) { window.clearInterval(statsInt); statsInt = null; }
}

function ensureRemoteAudio(): HTMLAudioElement {
  if (!remoteAudio) {
    remoteAudio = document.createElement("audio");
    remoteAudio.id = "crwo-vc-audio";
    remoteAudio.autoplay = true;
    remoteAudio.muted = false;
    remoteAudio.volume = 1.0;
    (remoteAudio as any).playsInline = true;
    remoteAudio.setAttribute("playsinline", "true");
    remoteAudio.setAttribute("webkit-playsinline", "true");
    remoteAudio.style.cssText = "position:fixed;width:1px;height:1px;opacity:0.01;pointer-events:none;bottom:0;left:0;";
    document.body.appendChild(remoteAudio);
  }
  return remoteAudio;
}

function tryPlayRemoteAudio() {
  if (!remoteAudio) return;
  remoteAudio.muted = false;
  remoteAudio.volume = 1.0;
  const p = remoteAudio.play();
  if (p && typeof p.catch === "function") {
    p.catch(() => {
      const btn = document.getElementById("crwo-vc-unblock");
      if (btn) btn.classList.remove("hidden");
    });
  }
}

function getModal(): HTMLElement {
  let el = document.getElementById("crwo-vc-modal");
  if (!el) {
    el = document.createElement("div");
    el.id = "crwo-vc-modal";
    el.className = "fixed inset-0 z-[100085] flex items-center justify-center bg-black/92 p-5 backdrop-blur-md";
    document.body.appendChild(el);
  }
  return el;
}

function syncHeaderCallHighlight() {
  const btns = document.querySelectorAll<HTMLElement>("#crwo-lhw-call-btn, #crwo-direct-call-btn");
  btns.forEach((b) => {
    if (callActive) {
      b.style.background = "linear-gradient(90deg,#10b981,#f43f5e)";
      b.style.boxShadow = "0 0 14px rgba(16,185,129,0.85)";
      b.style.borderColor = "#fef08a";
      b.innerHTML = timerInt ? `<span>●</span><span>${callDurationText}</span>` : `<span>📞</span><span>In Call</span>`;
    } else {
      b.style.background = "#059669";
      b.style.boxShadow = "";
      b.style.borderColor = "rgba(110,231,183,.85)";
      b.innerHTML = `<span>📞</span><span>Web Call</span>`;
    }
  });
}

function renderMiniPill() {
  let pill = document.getElementById("crwo-vc-pill");
  if (!callActive || !minimized || !activeParams) {
    pill?.remove();
    return;
  }
  if (!pill) {
    pill = document.createElement("button");
    pill.id = "crwo-vc-pill";
    pill.type = "button";
    pill.style.cssText = "position:fixed;right:12px;top:92px;z-index:100080;display:flex;align-items:center;gap:8px;padding:8px 14px;border-radius:9999px;border:2px solid #fef08a;background:linear-gradient(90deg,#059669,#db2777);color:#ffffff;font-size:11px;font-weight:900;box-shadow:0 8px 28px rgba(0,0,0,.6);cursor:pointer;";
    document.body.appendChild(pill);
    pill.onclick = () => {
      minimized = false;
      document.getElementById("crwo-vc-modal")?.classList.remove("hidden");
      pill?.remove();
    };
  }
  const stTxt = timerInt ? callDurationText : "Live Call";
  pill.innerHTML = `<span style="width:8px;height:8px;border-radius:9999px;background:#fef08a;display:inline-block;"></span><span>${esc(activeParams.peerName)} · ${esc(stTxt)}</span><span style="font-size:10px;opacity:.9;">↗</span>`;
}

function minimizeCall() {
  if (!callActive) return;
  minimized = true;
  document.getElementById("crwo-vc-modal")?.classList.add("hidden");
  renderMiniPill();
  syncHeaderCallHighlight();
}

export function expandCrwoVoiceCallIfActive(): boolean {
  if (!callActive) return false;
  minimized = false;
  document.getElementById("crwo-vc-pill")?.remove();
  document.getElementById("crwo-vc-modal")?.classList.remove("hidden");
  return true;
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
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
  activeParams = null;
  pendingOffer = null;
  lastOfferSent = null;
  localCandidates = [];
  answering = false;
  iceRestarted = false;
  prevBytesRx = 0;
  minimized = false;
  callDurationText = "00:00";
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
  document.getElementById("crwo-vc-pill")?.remove();
  callActive = false;
  muted = false;
  syncHeaderCallHighlight();
}

function renderActiveCallUi(params: VoiceCallParams, statusText: string, showAnswer = false) {
  const el = getModal();
  if (minimized) el.classList.add("hidden");
  else el.classList.remove("hidden");
  const initials = esc(String(params.peerName || "C").trim().slice(0, 2).toUpperCase());
  const roleTxt = roleLabel(params.peerRole);
  el.innerHTML = `
    <div class="relative w-full max-w-xs rounded-[32px] border border-emerald-500/45 bg-gradient-to-b from-[#042117] via-slate-950 to-black p-6 text-center text-white shadow-2xl space-y-5">
      <button id="crwo-vc-min" type="button" title="Minimize Call (keeps call running)" class="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full border border-slate-600/80 bg-slate-900/90 text-base font-black text-slate-200 hover:bg-slate-800">✕</button>
      <div class="space-y-1.5 pt-1">
        <span class="inline-block rounded-full border border-emerald-400/45 bg-emerald-500/15 px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-300">${esc(orderBadge(params.orderType))}</span>
        <p id="crwo-vc-status" class="text-xs font-bold text-amber-200">${esc(statusText)}</p>
        <p id="crwo-vc-qual" class="text-[10px] font-bold text-slate-400"></p>
      </div>
      <div class="relative mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-500 text-3xl font-black text-slate-950 shadow-[0_0_40px_rgba(16,185,129,0.45)] ${showAnswer ? "animate-pulse" : ""}">
        ${initials}
      </div>
      <div>
        <h3 class="text-xl font-black">${esc(params.peerName || "CRWO User")}</h3>
        ${roleTxt ? `<p class="text-[11px] font-bold uppercase tracking-wide text-emerald-300 mt-0.5">${esc(roleTxt)}</p>` : ""}
        ${params.peerShowPhone && params.peerPhone ? `<p class="mt-0.5 font-mono text-xs text-emerald-300">${esc(params.peerPhone)}</p>` : `<p class="mt-0.5 text-[10px] font-bold text-slate-500">🔒 Number Hidden • Private Call</p>`}
      </div>
      <button id="crwo-vc-unblock" type="button" class="hidden mx-auto rounded-full bg-amber-400 px-4 py-1.5 text-[11px] font-black text-slate-950 animate-pulse">🔊 Tap to Enable Sound</button>
      ${showAnswer ? `
        <div class="grid grid-cols-2 gap-4 pt-1">
          <button id="crwo-vc-dec" type="button" class="flex flex-col items-center gap-1.5"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-xl font-black shadow-lg">✕</span><span class="text-[10px] font-bold text-red-300">Decline</span></button>
          <button id="crwo-vc-ans" type="button" class="flex flex-col items-center gap-1.5"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-xl font-black text-slate-950 shadow-lg animate-bounce">📞</span><span class="text-[10px] font-bold text-emerald-300">Answer</span></button>
        </div>` : `
        <div class="flex items-center justify-center gap-5 pt-1">
          <button id="crwo-vc-mute" type="button" class="flex flex-col items-center gap-1"><span class="flex h-12 w-12 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-lg">${muted ? "🔇" : "🎤"}</span><span class="text-[10px] text-slate-300">${muted ? "Unmute" : "Mute"}</span></button>
          ${params.peerShowPhone && params.peerPhone ? `<a href="tel:${esc(params.peerPhone)}" data-crwo-allow-tel="1" class="flex flex-col items-center gap-1"><span class="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/45 bg-emerald-500/15 text-lg">📱</span><span class="text-[10px] font-bold text-emerald-300">Ph Call</span></a>` : ""}
          <button id="crwo-vc-end" type="button" class="flex flex-col items-center gap-1"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-xl font-black shadow-lg">✕</span><span class="text-[10px] font-bold text-red-300">End</span></button>
        </div>`}
      <p id="crwo-vc-err" class="hidden text-[11px] font-semibold text-amber-300"></p>
      <p class="text-[9px] text-slate-500">Tap top-right ✕ to minimize (call stays active)</p>
    </div>`;

  document.getElementById("crwo-vc-min")?.addEventListener("click", () => minimizeCall());
  document.getElementById("crwo-vc-end")?.addEventListener("click", () => endCrwoVoiceCall(params.sb, true, "ended"));
  document.getElementById("crwo-vc-dec")?.addEventListener("click", () => endCrwoVoiceCall(params.sb, true, "declined"));
  document.getElementById("crwo-vc-unblock")?.addEventListener("click", (e) => {
    (e.currentTarget as HTMLElement).classList.add("hidden");
    tryPlayRemoteAudio();
  });
  document.getElementById("crwo-vc-mute")?.addEventListener("click", () => {
    muted = !muted;
    localStream?.getAudioTracks().forEach((t) => { t.enabled = !muted; });
    const btn = document.getElementById("crwo-vc-mute");
    if (btn) btn.innerHTML = `<span class="flex h-12 w-12 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-lg">${muted ? "🔇" : "🎤"}</span><span class="text-[10px] text-slate-300">${muted ? "Unmute" : "Mute"}</span>`;
  });
  syncHeaderCallHighlight();
}

function setStatus(txt: string) {
  const s = document.getElementById("crwo-vc-status");
  if (s) s.textContent = txt;
}

function setQual(txt: string, color = "#94a3b8") {
  const q = document.getElementById("crwo-vc-qual");
  if (q) { q.textContent = txt; q.style.color = color; }
}

function showErr(txt: string) {
  const e = document.getElementById("crwo-vc-err");
  if (e) { e.textContent = txt; e.classList.remove("hidden"); }
}

function startCallTimer() {
  if (timerInt) return;
  stopRing();
  callStart = Date.now();
  callDurationText = "00:00";
  setStatus("Connected • 00:00");
  syncHeaderCallHighlight();
  renderMiniPill();
  timerInt = window.setInterval(() => {
    const sec = Math.floor((Date.now() - callStart) / 1000);
    callDurationText = fmtTime(sec);
    setStatus(`Connected • ${callDurationText}`);
    syncHeaderCallHighlight();
    renderMiniPill();
  }, 1000);
  if (!statsInt && pc) {
    statsInt = window.setInterval(async () => {
      if (!pc || !callActive) return;
      try {
        const stats = await pc.getStats();
        let bytesRx = 0, isRelay = false, rttMs = 0;
        stats.forEach((rep: any) => {
          if (rep.type === "inbound-rtp" && rep.kind === "audio") bytesRx += Number(rep.bytesReceived || 0);
          if (rep.type === "candidate-pair" && rep.state === "succeeded" && rep.nominated) {
            if (rep.currentRoundTripTime) rttMs = Math.round(rep.currentRoundTripTime * 1000);
            const loc = stats.get(rep.localCandidateId) as any;
            const rem = stats.get(rep.remoteCandidateId) as any;
            if (loc?.candidateType === "relay" || rem?.candidateType === "relay") isRelay = true;
          }
        });
        const delta = bytesRx - prevBytesRx;
        prevBytesRx = bytesRx;
        if (delta > 0) setQual(`${isRelay ? "🟡 Relay Audio" : "🟢 Direct HD"}${rttMs ? ` • ${rttMs}ms` : ""}`, isRelay ? "#fde047" : "#34d399");
        else setQual("🔴 Waiting for voice packets...", "#fb7185");
      } catch {}
    }, 2000);
  }
}

async function getAudioStream(): Promise<MediaStream | null> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showErr("Voice call unavailable on this device. Please update your app or use Web.");
    return null;
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
  } catch {
    try { return await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); }
    catch { showErr("Microphone permission blocked — please allow mic to talk privately."); return null; }
  }
}

async function setupPcAndMic(params: VoiceCallParams, pendingIce: RTCIceCandidateInit[]): Promise<boolean> {
  if (pc) return true;
  ensureRemoteAudio();
  const s = await getAudioStream();
  if (!s) return false;
  localStream = s;
  const rtcCfg = await getLiveRtcConfig(params.sb);
  pc = new RTCPeerConnection(rtcCfg);
  localStream.getTracks().forEach((t) => pc!.addTrack(t, localStream!));
  pc.ontrack = (ev) => {
    const a = ensureRemoteAudio();
    a.srcObject = ev.streams && ev.streams[0] ? ev.streams[0] : new MediaStream([ev.track]);
    tryPlayRemoteAudio();
    if (pc && (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed")) startCallTimer();
    else setStatus("Connecting audio...");
  };
  pc.onicecandidate = (ev) => {
    if (ev.candidate) {
      const cj = ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate;
      localCandidates.push(cj);
      if (sigCh) void sigCh.send({ type: "broadcast", event: "ice", payload: { candidate: cj, from: params.myId } });
    }
  };
  const checkConnected = () => {
    if (!pc) return;
    const ist = pc.iceConnectionState, cst = pc.connectionState;
    if (ist === "connected" || ist === "completed" || cst === "connected") {
      tryPlayRemoteAudio(); startCallTimer();
    } else if (ist === "checking" || cst === "connecting") {
      setStatus("Establishing audio...");
    } else if (ist === "disconnected") {
      setStatus("Reconnecting..."); setQual("🟡 Network shift — restoring audio...", "#fde047");
    } else if (ist === "failed" || cst === "failed") {
      if (!iceRestarted && params.mode === "outgoing" && typeof pc.restartIce === "function") {
        iceRestarted = true; setStatus("Switching relay..."); setQual("🟡 Trying relay server...", "#fde047");
        try { pc.restartIce(); } catch {}
      } else {
        setStatus("Connection lost — please retry"); showErr("Weak network — tap End and retry Web Call.");
      }
    }
  };
  pc.oniceconnectionstatechange = checkConnected;
  pc.onconnectionstatechange = checkConnected;
  if (pendingIce.length && pc.remoteDescription) {
    for (const c of pendingIce.splice(0)) { try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {} }
  }
  return true;
}

export async function startCrwoVoiceCall(params: VoiceCallParams): Promise<void> {
  if (callActive) {
    expandCrwoVoiceCallIfActive();
    return;
  }
  callActive = true;
  minimized = false;
  activeParams = params;
  const rm = cleanRoom(
    params.room || `dc_${params.orderType || "call"}_${String(params.orderId || "").slice(0, 8)}_${Date.now().toString(36)}`
  );
  activeRoom = rm;
  activeCallId = params.callId || "";
  pendingOffer = params.offer || null;
  lastOfferSent = null;
  localCandidates = [];
  answering = false;
  iceRestarted = false;
  prevBytesRx = 0;

  ensureRemoteAudio();
  renderActiveCallUi(params, params.mode === "outgoing" ? "Ringing..." : "Incoming Call...", params.mode === "incoming");

  // On incoming call: bring app right to front over other apps + play distinct loud ring + 18s TTS announcement!
  if (params.mode === "incoming") {
    try {
      const nat = (window as any).CrwoNative;
      const rLbl0 = roleLabel(params.peerRole) || "User";
      if (nat?.bringToFrontWithMeta) nat.bringToFrontWithMeta("Incoming CRWO Call", `Call from ${params.peerName || "User"} (${rLbl0})`);
      else nat?.bringToFront?.();
    } catch {}
    const rLbl = roleLabel(params.peerRole) || "User";
    const announceMsg = `Call from ${params.peerName || "CRWO User"}, ${rLbl}, from live order`;
    playLoudCallRing(params.orderType);
    speakAnnouncement(announceMsg);
    ringInt = window.setInterval(() => playLoudCallRing(params.orderType), 1600);
    ttsInt = window.setInterval(() => speakAnnouncement(announceMsg), 4800);
    // Stop loud ring + announcement cleanly after 18 seconds (per spec: 15-20s!)
    ringStopTimer = window.setTimeout(() => {
      if (ringInt) { window.clearInterval(ringInt); ringInt = null; }
      if (ttsInt) { window.clearInterval(ttsInt); ttsInt = null; }
      stopSpeech();
    }, 18000);
  } else {
    playLoudCallRing("ride");
    ringInt = window.setInterval(() => playLoudCallRing("ride"), 2400);
    ringStopTimer = window.setTimeout(() => {
      if (ringInt) { window.clearInterval(ringInt); ringInt = null; }
    }, 18000);
  }

  autoMissTimer = window.setTimeout(() => {
    if (!timerInt && callActive) {
      setStatus(params.mode === "outgoing" ? "No answer" : "Missed call");
      window.setTimeout(() => endCrwoVoiceCall(params.sb, true, "missed"), 900);
    }
  }, 45000);

  const pendingIce: RTCIceCandidateInit[] = [];
  sigCh = params.sb.channel(`crwo-vc-${rm}`, { config: { broadcast: { self: false } } });

  const replayLocalIce = () => {
    if (!sigCh || !callActive) return;
    for (const c of localCandidates) void sigCh.send({ type: "broadcast", event: "ice", payload: { candidate: c, from: params.myId } });
  };

  const sendOfferNow = () => {
    const sdpToSend = (pc && pc.localDescription && pc.localDescription.type === "offer") ? pc.localDescription : lastOfferSent;
    if (!sigCh || !sdpToSend || !callActive) return;
    void sigCh.send({
      type: "broadcast", event: "offer",
      payload: { sdp: sdpToSend, from: params.myId, fromName: params.myName, fromRole: params.myRole || "", fromPhone: params.myPhone || "", room: rm },
    });
    replayLocalIce();
  };

  const acceptIncomingOffer = async (offer: RTCSessionDescriptionInit) => {
    if (!answering || !pc || !sigCh || pc.remoteDescription) return;
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      for (const c of pendingIce.splice(0)) { try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {} }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      void sigCh.send({ type: "broadcast", event: "answer", payload: { sdp: pc.localDescription || answer, from: params.myId } });
      replayLocalIce();
      setStatus("Establishing audio...");
    } catch {}
  };

  sigCh
    .on("broadcast", { event: "ready" }, ({ payload }: any) => {
      if (params.mode === "outgoing" && payload?.from !== params.myId) { stopRing(); setStatus("Establishing audio..."); sendOfferNow(); }
    })
    .on("broadcast", { event: "offer" }, async ({ payload }: any) => {
      if (params.mode !== "incoming" || !payload || payload.from === params.myId || !payload.sdp) return;
      pendingOffer = payload.sdp;
      if (answering && pc && !pc.remoteDescription) await acceptIncomingOffer(payload.sdp);
    })
    .on("broadcast", { event: "answer" }, async ({ payload }: any) => {
      if (!pc || payload?.from === params.myId || !payload?.sdp || pc.remoteDescription) return;
      try {
        stopRing();
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        for (const c of pendingIce.splice(0)) { try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {} }
        setStatus("Establishing audio...");
        if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") startCallTimer();
      } catch {}
    })
    .on("broadcast", { event: "ice" }, async ({ payload }: any) => {
      if (!payload || payload.from === params.myId || !payload.candidate) return;
      if (pc && pc.remoteDescription) { try { await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)); } catch {} }
      else pendingIce.push(payload.candidate);
    })
    .on("broadcast", { event: "hangup" }, () => { if (callActive) endCrwoVoiceCall(params.sb, false); });

  await sigCh.subscribe();

  if (params.mode === "outgoing") {
    if (params.calleeId && !activeCallId) {
      try {
        const ins = await params.sb.from("direct_calls").insert({
          room: rm, order_type: params.orderType || "ride", order_id: params.orderId || null,
          caller_id: params.myId, caller_name: params.myName || "CRWO User", caller_role: params.myRole || "", caller_phone: params.myPhone || "",
          callee_id: params.calleeId, callee_name: params.peerName || "CRWO User", callee_role: params.calleeRole || params.peerRole || "", callee_phone: params.peerPhone || "",
          status: "ringing",
        }).select("id").single();
        if (ins.data?.id) { activeCallId = String(ins.data.id); seenCallIds.add(activeCallId); }
      } catch {}
    }

    if (activeCallId) {
      statusPollInt = window.setInterval(async () => {
        if (!callActive || !activeCallId) { stopStatusPoll(); return; }
        try {
          const sr = await params.sb.from("direct_calls").select("status").eq("id", activeCallId).maybeSingle();
          const st = sr.data?.status;
          if (st === "declined") { setStatus("Call declined"); stopRing(); stopStatusPoll(); window.setTimeout(() => endCrwoVoiceCall(params.sb, false), 900); }
          else if (st === "ended" || st === "missed") endCrwoVoiceCall(params.sb, false);
          else if (st === "answered" && lastOfferSent && pc && !pc.remoteDescription) { stopRing(); setStatus("Establishing audio..."); sendOfferNow(); }
        } catch {}
      }, 2200);
    }

    const ok = await setupPcAndMic(params, pendingIce);
    if (!ok || !pc) return;
    const offer = await pc.createOffer({ offerToReceiveAudio: true });
    await pc.setLocalDescription(offer);
    lastOfferSent = offer;
    sendOfferNow();
    let retries = 0;
    const ping = window.setInterval(() => {
      retries += 1;
      if (!callActive || !pc || pc.remoteDescription || retries > 14) { window.clearInterval(ping); return; }
      sendOfferNow();
    }, 2500);
  } else {
    if (activeCallId) {
      statusPollInt = window.setInterval(async () => {
        if (!callActive || !activeCallId) { stopStatusPoll(); return; }
        try {
          const sr = await params.sb.from("direct_calls").select("status").eq("id", activeCallId).maybeSingle();
          const st = sr.data?.status;
          if (st === "ended" || st === "missed" || st === "declined") endCrwoVoiceCall(params.sb, false);
        } catch {}
      }, 2200);
    }

    document.getElementById("crwo-vc-ans")?.addEventListener("click", async () => {
      stopRing();
      ensureRemoteAudio();
      tryPlayRemoteAudio();
      answering = true;
      renderActiveCallUi(params, "Establishing audio...", false);
      if (activeCallId) void updateDirectCallStatus(params.sb, activeCallId, "answered");
      const ok = await setupPcAndMic(params, pendingIce);
      if (!ok || !pc) return;
      void sigCh?.send({ type: "broadcast", event: "ready", payload: { from: params.myId } });
      if (pendingOffer) await acceptIncomingOffer(pendingOffer);
      let r = 0;
      const rPing = window.setInterval(() => {
        r += 1;
        if (!callActive || !pc || pc.remoteDescription || r > 8) { window.clearInterval(rPing); return; }
        void sigCh?.send({ type: "broadcast", event: "ready", payload: { from: params.myId } });
      }, 1800);
    });
  }
}

function handleIncomingDirectRow(sb: SupabaseClient, myId: string, myName: string, row: any) {
  if (!row || !row.id || row.status !== "ringing") return;
  if (row.callee_id !== myId) return;
  if (seenCallIds.has(row.id) || callActive) return;
  const ageMs = Date.now() - new Date(row.created_at || 0).getTime();
  if (ageMs > 55000) { seenCallIds.add(row.id); return; }
  seenCallIds.add(row.id);
  void (async () => {
    let showP = false;
    try {
      const cr = String(row.caller_role || "").toLowerCase();
      if (cr === "restaurant" || cr === "kirana") {
        const mr = await sb.from("merchants").select("show_phone").eq("id", row.caller_id).maybeSingle();
        showP = Boolean(mr.data?.show_phone);
      } else {
        const pr = await sb.from("profiles").select("show_phone").eq("id", row.caller_id).maybeSingle();
        showP = Boolean(pr.data?.show_phone);
      }
    } catch {}
    await startCrwoVoiceCall({
      sb, room: row.room, callId: row.id, orderType: row.order_type || "ride", orderId: row.order_id || null,
      myId, myName: myName || "CRWO User", peerName: row.caller_name || "CRWO User", peerRole: row.caller_role || "",
      peerPhone: showP ? (row.caller_phone || "") : "", peerShowPhone: showP, mode: "incoming",
    });
  })();
}

export function startDirectCallListener(sb: SupabaseClient, myId: string, myName: string): void {
  if (!sb || !myId) return;
  if (directListenUid === myId && directListenCh) return;
  stopDirectCallListener(sb);
  directListenUid = myId;

  const poll = async () => {
    if (!directListenUid || callActive) return;
    try {
      const sinceIso = new Date(Date.now() - 55000).toISOString();
      const res = await sb.from("direct_calls").select("*").eq("callee_id", myId).eq("status", "ringing").gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(1);
      if (res.data?.[0]) handleIncomingDirectRow(sb, myId, myName, res.data[0]);
    } catch {}
  };

  void poll();
  directListenCh = sb.channel(`crwo-dc-in-${myId}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "direct_calls", filter: `callee_id=eq.${myId}` }, (p: any) => {
      handleIncomingDirectRow(sb, myId, myName, p.new);
    })
    .subscribe();
  directPollInt = window.setInterval(() => { void poll(); }, 2500);
}

export function stopDirectCallListener(sb?: SupabaseClient): void {
  if (directPollInt) { window.clearInterval(directPollInt); directPollInt = null; }
  if (directListenCh && sb) { try { sb.removeChannel(directListenCh); } catch {} }
  directListenCh = null;
  directListenUid = "";
}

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
        sb, room: clean, myId, myName,
        peerName: payload.fromName || "CRWO User", peerRole: payload.fromRole || "",
        peerPhone: payload.fromPhone || peerPhone || "", mode: "incoming", offer: payload.sdp,
      });
    })
    .subscribe();
}
