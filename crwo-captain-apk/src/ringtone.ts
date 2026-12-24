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
    gain.gain.exponentialRampToValueAtTime(0.2, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  } catch {}
}

// 1) RIDE: Classic Temple Bell
function playTempleBellStrike(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const partials = [
      { freq: 659.25, gain: 0.28, dur: 1.4 },
      { freq: 1318.5, gain: 0.16, dur: 1.1 },
      { freq: 1975.5, gain: 0.1, dur: 0.8 },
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

// 2) PARCEL: UNIQUE, EXTRA-LOUD Express Dispatch Double-Horn (COMPLETELY different from Food siren!)
function playParcelLoudDispatchHorn(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const bursts = [
      { freq: 1320, offset: 0.0, dur: 0.16, gain: 0.58 },
      { freq: 990, offset: 0.18, dur: 0.14, gain: 0.55 },
      { freq: 1320, offset: 0.36, dur: 0.16, gain: 0.62 },
      { freq: 1760, offset: 0.54, dur: 0.28, gain: 0.65 },
    ];
    for (const b of bursts) {
      // Primary crisp square horn
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(b.freq, now + b.offset);
      g.gain.setValueAtTime(0.001, now + b.offset);
      g.gain.exponentialRampToValueAtTime(b.gain, now + b.offset + 0.015);
      g.gain.setValueAtTime(b.gain * 0.9, now + b.offset + b.dur - 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + b.offset + b.dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + b.offset);
      osc.stop(now + b.offset + b.dur + 0.02);

      // Sub harmonic punch for extra phone speaker loudness
      const osc2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      osc2.type = "triangle";
      osc2.frequency.setValueAtTime(b.freq / 2, now + b.offset);
      g2.gain.setValueAtTime(0.001, now + b.offset);
      g2.gain.exponentialRampToValueAtTime(b.gain * 0.55, now + b.offset + 0.015);
      g2.gain.exponentialRampToValueAtTime(0.001, now + b.offset + b.dur);
      osc2.connect(g2);
      g2.connect(ctx.destination);
      osc2.start(now + b.offset);
      osc2.stop(now + b.offset + b.dur + 0.02);
    }
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate([260, 80, 260, 80, 360]);
    }
  } catch {}
}

// 3) KIRANA: UNIQUE, LOUD Metallic Store-Bell Triple Chime
function playKiranaLoudStoreBell(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes = [
      { freq: 1046.5, offset: 0.0, dur: 0.16, gain: 0.52 },
      { freq: 1568.0, offset: 0.14, dur: 0.18, gain: 0.55 },
      { freq: 1318.5, offset: 0.34, dur: 0.16, gain: 0.52 },
      { freq: 1760.0, offset: 0.5, dur: 0.34, gain: 0.58 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(n.freq, now + n.offset);
      g.gain.setValueAtTime(0.001, now + n.offset);
      g.gain.exponentialRampToValueAtTime(n.gain, now + n.offset + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, now + n.offset + n.dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + n.offset);
      osc.stop(now + n.offset + n.dur + 0.02);
    }
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate([200, 90, 200, 90, 280]);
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

export function startParcelRingtone(durationMs = 20000): void {
  stopIncomingBellRingtone();
  ringStopAt = Date.now() + durationMs;
  playParcelLoudDispatchHorn();
  ringTimer = window.setInterval(() => {
    if (Date.now() >= ringStopAt) {
      stopIncomingBellRingtone();
      return;
    }
    playParcelLoudDispatchHorn();
  }, 1050);
}

export function startKiranaRingtone(durationMs = 20000): void {
  stopIncomingBellRingtone();
  ringStopAt = Date.now() + durationMs;
  playKiranaLoudStoreBell();
  ringTimer = window.setInterval(() => {
    if (Date.now() >= ringStopAt) {
      stopIncomingBellRingtone();
      return;
    }
    playKiranaLoudStoreBell();
  }, 1150);
}

// 4) FOOD: Urgent Ambulance two-tone siren (NO vibration, NO system ringtone)
function playFoodEmergencySiren(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.linearRampToValueAtTime(1120, now + 0.3);
    osc.frequency.linearRampToValueAtTime(680, now + 0.6);
    osc.frequency.linearRampToValueAtTime(1120, now + 0.9);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.45, now + 0.03);
    g.gain.setValueAtTime(0.45, now + 0.88);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.98);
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
