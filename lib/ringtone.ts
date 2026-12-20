let cachedBellUrl: string | null = null;
let activeAudio: HTMLAudioElement | null = null;
let stopTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Generates a real 16-bit PCM WAV Data URI of a loud resonant Brass Temple Bell
 * (2 chimes per 1.8s loop) so HTML5 <audio> plays at full system volume.
 */
function getBellWavUrl(): string {
  if (cachedBellUrl) return cachedBellUrl;
  const sampleRate = 16000;
  const durationSec = 1.6;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, numSamples * 2, true);

  const harmonics = [
    { f: 587.33, a: 0.5, d: 3.2 },
    { f: 1174.66, a: 0.3, d: 4.5 },
    { f: 1762.0, a: 0.16, d: 6.0 },
    { f: 2349.32, a: 0.1, d: 7.5 },
  ];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    // Two bell strikes inside 1.6s loop (at 0.0s and 0.65s)
    for (const start of [0, 0.65]) {
      const dt = t - start;
      if (dt >= 0) {
        const attack = Math.min(1, dt / 0.008);
        for (const h of harmonics) {
          sample += Math.sin(2 * Math.PI * h.f * dt) * h.a * attack * Math.exp(-h.d * dt);
        }
      }
    }
    const clamped = Math.max(-0.98, Math.min(0.98, sample));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  const blob = new Blob([buffer], { type: "audio/wav" });
  cachedBellUrl = URL.createObjectURL(blob);
  return cachedBellUrl;
}

export function unlockRingtoneAudio() {
  if (typeof window === "undefined") return;
  try {
    if (!activeAudio) {
      activeAudio = new Audio(getBellWavUrl());
      activeAudio.volume = 1.0;
    }
    // Prime on user gesture
    activeAudio.muted = true;
    void activeAudio
      .play()
      .then(() => {
        if (activeAudio) {
          activeAudio.pause();
          activeAudio.currentTime = 0;
          activeAudio.muted = false;
        }
      })
      .catch(() => {
        if (activeAudio) activeAudio.muted = false;
      });
  } catch {
    // Ignore
  }
}

export function playOnlineTapTone() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") void ctx.resume();
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, t0);
    osc.frequency.exponentialRampToValueAtTime(1180, t0 + 0.08);
    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.exponentialRampToValueAtTime(0.35, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.15);
  } catch {
    // Ignore
  }
}

export function stopIncomingBellRingtone() {
  if (stopTimer) {
    clearTimeout(stopTimer);
    stopTimer = null;
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio.loop = false;
  }
}

export function startIncomingBellRingtone() {
  if (typeof window === "undefined") return;
  stopIncomingBellRingtone();
  try {
    if (!activeAudio) {
      activeAudio = new Audio(getBellWavUrl());
    }
    activeAudio.muted = false;
    activeAudio.volume = 1.0;
    activeAudio.loop = true;
    activeAudio.currentTime = 0;
    void activeAudio.play().catch(() => {});
    stopTimer = setTimeout(stopIncomingBellRingtone, 15000);
  } catch {
    // Ignore
  }
}
