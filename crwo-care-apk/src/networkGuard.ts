interface NetworkGuardOptions {
  probeUrl: string;
  accentClass: "emerald" | "amber" | "red" | "blue" | "black" | "pink";
  appLabel: string;
  onOnline?: () => void;
}

const OVERLAY_ID = "crwo-no-internet";
let checkInFlight = false;
let currentlyOffline = false;
let failStreak = 0;
const FAIL_THRESHOLD = 3;
let pollTimer: number | null = null;
let initialized = false;
let savedOpts: NetworkGuardOptions | null = null;

function ensureOverlay(opts: NetworkGuardOptions): HTMLElement {
  let el = document.getElementById(OVERLAY_ID);
  if (el) return el;

  el = document.createElement("div");
  el.id = OVERLAY_ID;
  el.className =
    "fixed inset-0 z-[100000] flex items-center justify-center bg-slate-950 p-6";
  el.style.touchAction = "none";

  const btnCls = opts.accentClass === "pink" ? "bg-pink-600 text-white" : opts.accentClass === "red" ? "bg-red-600 text-white" : opts.accentClass === "blue" ? "bg-blue-600 text-white" : opts.accentClass === "black" ? "bg-black border border-zinc-400 text-white" : opts.accentClass === "amber" ? "bg-amber-400 text-slate-950" : "bg-emerald-500 text-slate-950";

  el.innerHTML = `
    <div class="w-full max-w-sm rounded-3xl border border-red-500/45 bg-slate-900 p-7 text-center shadow-2xl space-y-4">
      <div class="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-red-500/40 bg-red-500/15 text-red-400">
        <svg class="h-8 w-8 animate-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="2" y1="2" x2="22" y2="22"></line>
          <path d="M8.5 16.5a5 5 0 0 1 7 0"></path>
          <path d="M2 8.82a15 15 0 0 1 4.17-2.65"></path>
          <path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"></path>
          <path d="M16.85 11.25a10 10 0 0 1 2.22 1.68"></path>
          <path d="M5 13a10 10 0 0 1 5.24-2.76"></path>
          <line x1="12" y1="20" x2="12.01" y2="20"></line>
        </svg>
      </div>
      <div class="space-y-1">
        <span class="inline-block rounded-full border border-red-500/40 bg-red-500/15 px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-red-300">
          No Internet Connection
        </span>
        <h2 class="pt-1 text-xl font-black text-white">Turn On Internet</h2>
        <p class="text-xs leading-relaxed text-slate-300">
          Please turn on <b>Mobile Data</b> or <b>Wi-Fi</b> to use ${opts.appLabel}. The app will reopen automatically once your connection is back.
        </p>
      </div>
      <p id="crwo-net-status" class="text-[11px] font-semibold text-amber-300">
        Checking internet connection...
      </p>
      <button id="btn-net-retry" type="button" class="w-full rounded-2xl ${btnCls} py-3.5 text-sm font-black shadow-lg active:scale-[0.98] transition">
        Turned ON? Retry Now
      </button>
    </div>
  `;

  document.body.appendChild(el);
  const btn = el.querySelector<HTMLButtonElement>("#btn-net-retry");
  btn?.addEventListener("click", () => {
    const st = document.getElementById("crwo-net-status");
    if (st) st.textContent = "Checking connection...";
    void verifyInternetNow();
  });
  return el;
}

function showOfflinePopup(opts: NetworkGuardOptions) {
  currentlyOffline = true;
  const el = ensureOverlay(opts);
  el.classList.remove("hidden");
  document.documentElement.style.overflow = "hidden";
  document.body.style.overflow = "hidden";
  const st = document.getElementById("crwo-net-status");
  if (st) st.textContent = "No internet detected — please turn on Data / Wi-Fi";
}

function hideOfflinePopup(triggerCallback: boolean) {
  const wasOffline = currentlyOffline;
  currentlyOffline = false;
  failStreak = 0;
  const el = document.getElementById(OVERLAY_ID);
  if (el) el.classList.add("hidden");
  document.documentElement.style.overflow = "";
  document.body.style.overflow = "";
  if (triggerCallback && wasOffline && savedOpts?.onOnline) {
    try {
      savedOpts.onOnline();
    } catch {}
  }
}

async function singleProbe(url: string, timeoutMs: number): Promise<boolean> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetch(`${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`, {
      method: "GET",
      mode: "no-cors",
      cache: "no-store",
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

async function probeReachable(url: string): Promise<boolean> {
  if (!navigator.onLine) return false;
  if (await singleProbe(url, 8000)) return true;
  // Secondary check so a single slow Supabase response never triggers a false offline popup
  return await singleProbe("https://www.google.com/generate_204", 6000);
}

export async function verifyInternetNow(forceImmediate = false): Promise<boolean> {
  if (!savedOpts || checkInFlight) return !currentlyOffline;
  checkInFlight = true;
  try {
    if (!navigator.onLine) {
      failStreak = FAIL_THRESHOLD;
      showOfflinePopup(savedOpts);
      return false;
    }
    const ok = await probeReachable(savedOpts.probeUrl);
    if (ok) {
      failStreak = 0;
      hideOfflinePopup(true);
    } else {
      failStreak += 1;
      if (forceImmediate || failStreak >= FAIL_THRESHOLD) {
        showOfflinePopup(savedOpts);
      }
    }
    return ok;
  } finally {
    checkInFlight = false;
  }
}

export function startNetworkGuard(opts: NetworkGuardOptions): void {
  savedOpts = opts;
  if (initialized) {
    void verifyInternetNow();
    return;
  }
  initialized = true;

  if (!navigator.onLine) {
    failStreak = FAIL_THRESHOLD;
    showOfflinePopup(opts);
  } else {
    void verifyInternetNow();
  }

  window.addEventListener("offline", () => {
    if (!navigator.onLine && savedOpts) {
      failStreak = FAIL_THRESHOLD;
      showOfflinePopup(savedOpts);
    }
  });

  window.addEventListener("online", () => {
    failStreak = 0;
    void verifyInternetNow();
  });

  if (pollTimer) window.clearInterval(pollTimer);
  pollTimer = window.setInterval(() => {
    if (document.visibilityState === "hidden" && !currentlyOffline) return;
    void verifyInternetNow();
  }, 6000);
}
