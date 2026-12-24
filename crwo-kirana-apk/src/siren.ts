let audioCtx: AudioContext | null = null;
let sirenTimer: number | null = null;
let sirenStopAt = 0;

declare global {
  interface Window {
    CrwoFoodNative?: {
      hasOverlayPermission?: () => boolean;
      requestOverlayPermission?: () => void;
      alertNewOrder?: (title: string, body: string, orderId: string) => void;
      stopSiren?: () => void;
    };
  }
}

function getCtx(): AudioContext | null {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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

export function unlockSirenAudio(): void {
  getCtx();
}

// Loud Kirana Store Alert Alarm (dual-oscillator high-gain store bell + chime + vibrate)
function playKiranaAlarmBurst(): void {
  const ctx = getCtx();
  if (ctx) {
    try {
      const now = ctx.currentTime;
      const notes = [
        { freq: 987.77, offset: 0.0, dur: 0.16, gain: 0.65 },
        { freq: 1318.51, offset: 0.16, dur: 0.16, gain: 0.68 },
        { freq: 1567.98, offset: 0.32, dur: 0.18, gain: 0.72 },
        { freq: 1975.53, offset: 0.50, dur: 0.34, gain: 0.75 },
      ];
      for (const n of notes) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "square";
        osc.frequency.setValueAtTime(n.freq, now + n.offset);
        g.gain.setValueAtTime(0.001, now + n.offset);
        g.gain.exponentialRampToValueAtTime(n.gain, now + n.offset + 0.015);
        g.gain.setValueAtTime(n.gain * 0.9, now + n.offset + n.dur - 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, now + n.offset + n.dur);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + n.offset);
        osc.stop(now + n.offset + n.dur + 0.03);

        const sub = ctx.createOscillator();
        const sg = ctx.createGain();
        sub.type = "sawtooth";
        sub.frequency.setValueAtTime(n.freq / 2, now + n.offset);
        sg.gain.setValueAtTime(0.001, now + n.offset);
        sg.gain.exponentialRampToValueAtTime(n.gain * 0.5, now + n.offset + 0.015);
        sg.gain.exponentialRampToValueAtTime(0.001, now + n.offset + n.dur);
        sub.connect(sg);
        sg.connect(ctx.destination);
        sub.start(now + n.offset);
        sub.stop(now + n.offset + n.dur + 0.03);
      }
    } catch {}
  }
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate([320, 120, 320, 120, 480]);
    }
  } catch {}
}

export function stopOrderSiren(): void {
  if (sirenTimer !== null) {
    clearInterval(sirenTimer);
    sirenTimer = null;
  }
  sirenStopAt = 0;
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(0);
    }
  } catch {}
  try {
    window.CrwoFoodNative?.stopSiren?.();
  } catch {}
}

export function startOrderSiren(title: string, body: string, orderId: string, durationMs = 60000): void {
  stopOrderSiren();
  sirenStopAt = Date.now() + durationMs;
  try {
    window.CrwoFoodNative?.alertNewOrder?.(title, body, orderId);
  } catch {}
  playKiranaAlarmBurst();
  sirenTimer = window.setInterval(() => {
    if (Date.now() >= sirenStopAt) {
      stopOrderSiren();
      return;
    }
    playKiranaAlarmBurst();
  }, 1100);
}
