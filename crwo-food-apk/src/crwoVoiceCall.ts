import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

export interface VoiceCallParams {
  sb: SupabaseClient;
  room: string;
  myId: string;
  myName: string;
  peerName: string;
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
let callStart = 0;
let muted = false;
let callActive = false;
let listenCh: RealtimeChannel | null = null;
let listenRoom = "";
let callCtx: AudioContext | null = null;

function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function playRingTone() {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    callCtx = callCtx || new Ctx();
    if (callCtx!.state === "suspended") void callCtx!.resume();
    const now = callCtx!.currentTime;
    const tone = (f: number, st: number, d: number) => {
      const o = callCtx!.createOscillator(), g = callCtx!.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(f, st);
      g.gain.setValueAtTime(0.001, st);
      g.gain.linearRampToValueAtTime(0.18, st + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, st + d);
      o.connect(g); g.connect(callCtx!.destination);
      o.start(st); o.stop(st + d);
    };
    tone(440, now, 0.35);
    tone(554, now + 0.38, 0.35);
    if (navigator.vibrate) navigator.vibrate([250, 120, 250]);
  } catch {}
}

function stopRing() {
  if (ringInt) { window.clearInterval(ringInt); ringInt = null; }
}

function getModal(): HTMLElement {
  let el = document.getElementById("crwo-vc-modal");
  if (!el) {
    el = document.createElement("div");
    el.id = "crwo-vc-modal";
    el.className = "fixed inset-0 z-[100080] flex items-center justify-center bg-black/95 p-5 backdrop-blur-md";
    document.body.appendChild(el);
  }
  el.classList.remove("hidden");
  return el;
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function endCrwoVoiceCall(sb?: SupabaseClient, sendHangup = true) {
  stopRing();
  if (timerInt) { window.clearInterval(timerInt); timerInt = null; }
  if (sendHangup && sigCh) {
    try { void sigCh.send({ type: "broadcast", event: "hangup", payload: {} }); } catch {}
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
  el.innerHTML = `
    <div class="w-full max-w-xs rounded-[32px] border border-pink-500/45 bg-gradient-to-b from-[#1f0614] via-slate-950 to-black p-7 text-center text-white shadow-2xl space-y-6">
      <div class="space-y-1">
        <span class="inline-block rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-300">CRWO Direct Voice</span>
        <p id="crwo-vc-status" class="text-xs font-bold text-pink-300">${esc(statusText)}</p>
      </div>
      <div class="relative mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br from-pink-600 to-rose-500 text-3xl font-black shadow-[0_0_35px_rgba(236,72,153,0.45)]">
        ${initials}
      </div>
      <div>
        <h3 class="text-xl font-black">${esc(params.peerName || "CRWO User")}</h3>
        ${params.peerPhone ? `<p class="mt-0.5 font-mono text-xs text-slate-400">${esc(params.peerPhone)}</p>` : ""}
      </div>
      ${showAnswer ? `
        <div class="grid grid-cols-2 gap-4 pt-2">
          <button id="crwo-vc-dec" type="button" class="flex flex-col items-center gap-1.5"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-xl font-black shadow-lg">✕</span><span class="text-[10px] font-bold text-red-300">Decline</span></button>
          <button id="crwo-vc-ans" type="button" class="flex flex-col items-center gap-1.5"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-xl font-black text-slate-950 shadow-lg animate-pulse">📞</span><span class="text-[10px] font-bold text-emerald-300">Answer</span></button>
        </div>` : `
        <div class="flex items-center justify-center gap-5 pt-2">
          <button id="crwo-vc-mute" type="button" class="flex flex-col items-center gap-1"><span class="flex h-12 w-12 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-lg">${muted ? "🔇" : "🎤"}</span><span class="text-[10px] text-slate-300">${muted ? "Unmute" : "Mute"}</span></button>
          ${params.peerPhone ? `<a href="tel:${esc(params.peerPhone)}" class="flex flex-col items-center gap-1"><span class="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/15 text-lg">📱</span><span class="text-[10px] text-emerald-300">Phone</span></a>` : ""}
          <button id="crwo-vc-end" type="button" class="flex flex-col items-center gap-1"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-xl font-black shadow-lg">✕</span><span class="text-[10px] font-bold text-red-300">End</span></button>
        </div>`}
      <p id="crwo-vc-err" class="hidden text-[11px] font-semibold text-amber-300"></p>
    </div>`;

  document.getElementById("crwo-vc-end")?.addEventListener("click", () => endCrwoVoiceCall(params.sb, true));
  document.getElementById("crwo-vc-dec")?.addEventListener("click", () => endCrwoVoiceCall(params.sb, true));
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
  stopRing();
  callStart = Date.now();
  if (timerInt) window.clearInterval(timerInt);
  setStatus("Connected • 00:00");
  timerInt = window.setInterval(() => {
    const sec = Math.floor((Date.now() - callStart) / 1000);
    setStatus(`Connected • ${fmtTime(sec)}`);
  }, 1000);
}

async function setupPcAndMic(params: VoiceCallParams): Promise<boolean> {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
  } catch {
    showErr("Mic permission blocked — tap Phone button for direct SIM call.");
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
  return true;
}

export async function startCrwoVoiceCall(params: VoiceCallParams): Promise<void> {
  if (callActive) return;
  callActive = true;
  const chName = `crwo-vc-${String(params.room).replace(/[^a-zA-Z0-9_-]/g, "")}`;
  renderActiveCallUi(params, params.mode === "outgoing" ? "Calling..." : "Incoming Call...", params.mode === "incoming");
  playRingTone();
  ringInt = window.setInterval(playRingTone, 2200);

  sigCh = params.sb.channel(chName, { config: { broadcast: { self: false } } });
  const pendingIce: RTCIceCandidateInit[] = [];

  sigCh
    .on("broadcast", { event: "answer" }, async ({ payload }: any) => {
      if (!pc || payload.from === params.myId) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        for (const c of pendingIce.splice(0)) { try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {} }
        startCallTimer();
      } catch {}
    })
    .on("broadcast", { event: "ice" }, async ({ payload }: any) => {
      if (payload.from === params.myId || !payload.candidate) return;
      if (pc && pc.remoteDescription) { try { await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)); } catch {} }
      else pendingIce.push(payload.candidate);
    })
    .on("broadcast", { event: "hangup" }, () => {
      endCrwoVoiceCall(params.sb, false);
    });

  await sigCh.subscribe();

  if (params.mode === "outgoing") {
    const ok = await setupPcAndMic(params);
    if (!ok || !pc) return;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    void sigCh.send({
      type: "broadcast",
      event: "offer",
      payload: { sdp: offer, from: params.myId, fromName: params.myName, room: params.room },
    });
    // Repeat offer ping every 3s for 20s until answered so receiver sees it reliably!
    let retries = 0;
    const ping = window.setInterval(() => {
      retries += 1;
      if (!callActive || !pc || pc.remoteDescription || retries > 6) { window.clearInterval(ping); return; }
      void sigCh?.send({ type: "broadcast", event: "offer", payload: { sdp: offer, from: params.myId, fromName: params.myName, room: params.room } });
    }, 3000);
  } else {
    document.getElementById("crwo-vc-ans")?.addEventListener("click", async () => {
      stopRing();
      renderActiveCallUi(params, "Connecting...", false);
      const ok = await setupPcAndMic(params);
      if (!ok || !pc || !params.offer) return;
      await pc.setRemoteDescription(new RTCSessionDescription(params.offer));
      for (const c of pendingIce.splice(0)) { try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {} }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      void sigCh?.send({ type: "broadcast", event: "answer", payload: { sdp: answer, from: params.myId } });
      startCallTimer();
    });
  }
}

export function listenForIncomingCrwoCalls(sb: SupabaseClient, room: string, myId: string, myName: string, peerPhone?: string): void {
  if (!room || !myId) return;
  const clean = String(room).replace(/[^a-zA-Z0-9_-]/g, "");
  if (listenRoom === clean && listenCh) return;
  if (listenCh) { try { sb.removeChannel(listenCh); } catch {} listenCh = null; }
  listenRoom = clean;
  listenCh = sb.channel(`crwo-vc-${clean}`, { config: { broadcast: { self: false } } })
    .on("broadcast", { event: "offer" }, ({ payload }: any) => {
      if (callActive || !payload || payload.from === myId) return;
      void startCrwoVoiceCall({
        sb, room: clean, myId, myName,
        peerName: payload.fromName || "CRWO Support",
        peerPhone,
        mode: "incoming",
        offer: payload.sdp,
      });
    })
    .subscribe();
}
