let audioCtx: AudioContext | null = null;
let ringTimer: number | null = null;
let ringStopAt = 0;

function getCtx(): AudioContext | null {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

export function unlockRingtoneAudio(): void {
  getCtx();
}

export function playOnlineTapTone(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1174, now + 0.09);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  } catch {}
}

function playTempleBellStrike(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const partials = [
      { freq: 659.25, gain: 0.24, dur: 1.4 },
      { freq: 1318.5, gain: 0.14, dur: 1.1 },
      { freq: 1975.5, gain: 0.08, dur: 0.8 },
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(p.freq, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.exponentialRampToValueAtTime(p.gain, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, now + p.dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + p.dur + 0.05);
    }
  } catch {}
}

export function stopIncomingBellRingtone(): void {
  if (ringTimer !== null) {
    clearInterval(ringTimer);
    ringTimer = null;
  }
  ringStopAt = 0;
}

function playParcelCourierChime(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes = [
      { freq: 587.33, offset: 0.0, dur: 0.22 },
      { freq: 880.0, offset: 0.14, dur: 0.22 },
      { freq: 1174.66, offset: 0.28, dur: 0.36 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(n.freq, now + n.offset);
      g.gain.setValueAtTime(0.001, now + n.offset);
      g.gain.exponentialRampToValueAtTime(0.28, now + n.offset + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, now + n.offset + n.dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + n.offset);
      osc.stop(now + n.offset + n.dur + 0.04);
    }
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate([180, 90, 180]);
    }
  } catch {}
}

export function startIncomingBellRingtone(durationMs = 15000): void {
  stopIncomingBellRingtone();
  ringStopAt = Date.now() + durationMs;
  playTempleBellStrike();
  ringTimer = window.setInterval(() => {
    if (Date.now() >= ringStopAt) {
      stopIncomingBellRingtone();
      return;
    }
    playTempleBellStrike();
  }, 1600);
}

export function startParcelRingtone(durationMs = 15000): void {
  stopIncomingBellRingtone();
  ringStopAt = Date.now() + durationMs;
  playParcelCourierChime();
  ringTimer = window.setInterval(() => {
    if (Date.now() >= ringStopAt) {
      stopIncomingBellRingtone();
      return;
    }
    playParcelCourierChime();
  }, 1350);
}

// Urgent Police / Ambulance two-tone siren for HOT FOOD orders
function playFoodEmergencySiren(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.linearRampToValueAtTime(980, now + 0.32);
    osc.frequency.linearRampToValueAtTime(660, now + 0.64);
    osc.frequency.linearRampToValueAtTime(980, now + 0.96);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.22, now + 0.03);
    g.gain.setValueAtTime(0.22, now + 0.92);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 1.04);
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate([260, 90, 260, 90, 320]);
    }
  } catch {}
}

export function startFoodSirenRingtone(durationMs = 18000): void {
  stopIncomingBellRingtone();
  ringStopAt = Date.now() + durationMs;
  playFoodEmergencySiren();
  ringTimer = window.setInterval(() => {
    if (Date.now() >= ringStopAt) {
      stopIncomingBellRingtone();
      return;
    }
    playFoodEmergencySiren();
  }, 1050);
}
