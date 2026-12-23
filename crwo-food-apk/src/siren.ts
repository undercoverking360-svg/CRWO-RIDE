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

function playSirenSweep(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.linearRampToValueAtTime(1480, now + 0.35);
    osc.frequency.linearRampToValueAtTime(720, now + 0.7);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.32, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.28, now + 0.62);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.74);

    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate([300, 120, 300]);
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
    window.CrwoFoodNative?.stopSiren?.();
  } catch {}
}

export function startOrderSiren(title: string, body: string, orderId: string, durationMs = 45000): void {
  stopOrderSiren();
  sirenStopAt = Date.now() + durationMs;
  try {
    window.CrwoFoodNative?.alertNewOrder?.(title, body, orderId);
  } catch {}
  playSirenSweep();
  sirenTimer = window.setInterval(() => {
    if (Date.now() >= sirenStopAt) {
      stopOrderSiren();
      return;
    }
    playSirenSweep();
  }, 850);
}

export function hasOverlayPerm(): boolean {
  try {
    if (typeof window.CrwoFoodNative?.hasOverlayPermission === "function") {
      return Boolean(window.CrwoFoodNative.hasOverlayPermission());
    }
  } catch {}
  return false;
}

export function requestOverlayPerm(): void {
  try {
    window.CrwoFoodNative?.requestOverlayPermission?.();
  } catch {}
}
