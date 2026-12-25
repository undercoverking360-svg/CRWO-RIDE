import { App as CapApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { CapacitorUpdater } from "@capgo/capacitor-updater";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

export interface AppConfigRow {
  app_key: "customer" | "rider" | "food" | "kirana" | "admin" | "care";
  latest_version: string;
  min_supported_version: string;
  force_update: boolean;
  apk_url: string;
  apk_size_bytes?: number | null;
  apk_size_mb?: number | null;
  bundle_url?: string | null;
  bundle_size_bytes?: number | null;
  bundle_size_mb?: number | null;
  bundle_checksum?: string | null;
  update_type?: "ota" | "apk" | null;
  notes?: string | null;
  commit_sha?: string | null;
  updated_at?: string | null;
}

export function compareSemver(a: string, b: string): number {
  const pa = String(a || "0.0.0").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0.0.0").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

function escHtml(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatMb(mb?: number | null, bytes?: number | null): string {
  if (mb != null && Number.isFinite(Number(mb)) && Number(mb) > 0) {
    return `${Number(mb).toFixed(2)} MB`;
  }
  if (bytes != null && Number.isFinite(Number(bytes)) && Number(bytes) > 0) {
    return `${(Number(bytes) / (1024 * 1024)).toFixed(2)} MB`;
  }
  return "Size calculating...";
}

interface UpdaterOptions {
  sb: SupabaseClient;
  appKey: "customer" | "rider" | "food" | "kirana" | "admin" | "care";
  appLabel: string;
  nativeVersion: string;
  fallbackManifestUrl: string;
  accentClass: "emerald" | "amber" | "red" | "blue" | "black" | "pink";
}

let updateChannel: RealtimeChannel | null = null;
let otaBusy = false;

export function getEffectiveVersion(appKey: "customer" | "rider" | "food" | "kirana" | "admin" | "care", nativeVersion: string): string {
  try {
    const otaVer = localStorage.getItem(`crwo_ota_version_${appKey}`);
    if (otaVer && compareSemver(otaVer, nativeVersion) > 0) {
      return otaVer;
    }
  } catch {}
  return nativeVersion;
}

export function notifyUpdaterReady(): void {
  if (!Capacitor.isNativePlatform()) return;
  try {
    void CapacitorUpdater.notifyAppReady().catch(() => {});
  } catch {}
}

function showUpdateOverlay(opts: UpdaterOptions, info: AppConfigRow, effectiveVer: string) {
  const needsFullApk =
    !Capacitor.isNativePlatform() ||
    info.update_type === "apk" ||
    !info.bundle_url ||
    (info.min_supported_version ? compareSemver(opts.nativeVersion, info.min_supported_version) < 0 : false);

  const forced =
    Boolean(info.force_update) ||
    (info.min_supported_version ? compareSemver(effectiveVer, info.min_supported_version) < 0 : false);

  const sizeText = needsFullApk
    ? formatMb(info.apk_size_mb, info.apk_size_bytes)
    : formatMb(info.bundle_size_mb, info.bundle_size_bytes);

  const btnBg = opts.accentClass === "pink" ? "bg-pink-600 text-white" : opts.accentClass === "red" ? "bg-red-600 text-white" : opts.accentClass === "blue" ? "bg-blue-600 text-white" : opts.accentClass === "black" ? "bg-black border border-zinc-400 text-white" : opts.accentClass === "amber" ? "bg-amber-400 text-slate-950" : "bg-emerald-500 text-slate-950";
  const borderCol =
    opts.accentClass === "red"
      ? "border-red-500/45"
      : opts.accentClass === "amber"
      ? "border-amber-500/40"
      : "border-emerald-500/40";
  const badgeCol =
    opts.accentClass === "red"
      ? "border-red-500/45 bg-red-600/20 text-red-300"
      : opts.accentClass === "amber"
      ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
      : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";

  let el = document.getElementById("crwo-force-update");
  if (!el) {
    el = document.createElement("div");
    el.id = "crwo-force-update";
    el.className =
      "fixed inset-0 z-[99999] flex items-center justify-center bg-slate-950/95 p-5 backdrop-blur-md";
    document.body.appendChild(el);
  }

  el.innerHTML = `
    <div class="w-full max-w-sm rounded-3xl border ${borderCol} bg-slate-900 p-6 text-center shadow-2xl space-y-4">
      <div class="flex items-center justify-center gap-2">
        <span class="inline-block rounded-full border ${badgeCol} px-3 py-1 text-[10px] font-black uppercase tracking-wider">
          ${needsFullApk ? (forced ? "Required App Upgrade" : "App Update Available") : "⚡ Instant In-App Update"}
        </span>
      </div>
      <div>
        <h2 class="text-lg font-black text-white">${escHtml(opts.appLabel)} v${escHtml(info.latest_version)}</h2>
        <p class="mt-1 text-xs text-slate-400">
          Installed: <b class="text-red-300">v${escHtml(effectiveVer)}</b> → Latest: <b class="text-emerald-400">v${escHtml(info.latest_version)}</b>
        </p>
      </div>
      <div class="rounded-2xl border border-slate-800 bg-slate-950 p-3 text-xs space-y-1">
        <div class="flex items-center justify-between">
          <span class="text-slate-400">Update Size</span>
          <span class="font-mono font-black text-emerald-400">${escHtml(sizeText)}</span>
        </div>
        <div class="flex items-center justify-between text-[11px]">
          <span class="text-slate-500">Mode</span>
          <span class="font-bold text-slate-200">${needsFullApk ? "Full APK Install (One-Time)" : "Inside App — No Reinstall"}</span>
        </div>
      </div>
      ${info.notes ? `<p class="rounded-2xl border border-slate-800 bg-slate-950/70 p-3 text-[11px] text-slate-300">${escHtml(info.notes)}</p>` : ""}
      <div id="crwo-ota-progress" class="hidden space-y-1.5">
        <div class="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div id="crwo-ota-bar" class="h-full w-0 rounded-full bg-emerald-400 transition-all duration-150"></div>
        </div>
        <p id="crwo-ota-status" class="text-[11px] font-semibold text-emerald-300">Downloading inside app... 0%</p>
      </div>
      ${
        needsFullApk
          ? `<a href="${escHtml(info.apk_url)}" target="_blank" rel="noopener noreferrer" class="block w-full rounded-2xl ${btnBg} py-3.5 text-sm font-black shadow-lg">Download APK (${escHtml(sizeText)})</a>`
          : `<button id="btn-ota-install" type="button" class="w-full rounded-2xl ${btnBg} py-3.5 text-sm font-black shadow-lg">Update Inside App (${escHtml(sizeText)})</button>`
      }
      <p id="crwo-ota-err" class="hidden text-[11px] font-semibold text-red-400"></p>
      ${
        forced
          ? `<p class="text-[10px] text-slate-500">${needsFullApk ? "Install this one-time update to unlock instant in-app updates forever." : "New features will be applied instantly inside the app."}</p>`
          : `<button id="btn-upd-later" type="button" class="text-xs font-semibold text-slate-400">Later</button>`
      }
    </div>
  `;

  if (!forced) {
    document.getElementById("btn-upd-later")?.addEventListener("click", () => el?.remove());
  }

  const otaBtn = document.getElementById("btn-ota-install") as HTMLButtonElement | null;
  if (otaBtn && info.bundle_url) {
    otaBtn.onclick = async () => {
      if (otaBusy) return;
      otaBusy = true;
      otaBtn.disabled = true;
      otaBtn.textContent = "Downloading...";
      const progWrap = document.getElementById("crwo-ota-progress");
      const bar = document.getElementById("crwo-ota-bar");
      const status = document.getElementById("crwo-ota-status");
      const errEl = document.getElementById("crwo-ota-err");
      progWrap?.classList.remove("hidden");
      errEl?.classList.add("hidden");

      let dlHandle: { remove: () => Promise<void> } | null = null;
      try {
        dlHandle = await CapacitorUpdater.addListener("download", (ev) => {
          const pct = Math.max(0, Math.min(100, Math.round(ev?.percent ?? 0)));
          if (bar) bar.style.width = `${pct}%`;
          if (status) status.textContent = `Downloading inside app... ${pct}%`;
        });
        const bundle = await CapacitorUpdater.download({
          url: info.bundle_url!,
          version: info.latest_version,
          checksum: info.bundle_checksum || undefined,
        });
        if (bar) bar.style.width = "100%";
        if (status) status.textContent = "Installing new features inside app...";
        try {
          localStorage.setItem(`crwo_ota_version_${opts.appKey}`, info.latest_version);
        } catch {}
        await CapacitorUpdater.set({ id: bundle.id });
      } catch (err: any) {
        otaBusy = false;
        otaBtn.disabled = false;
        otaBtn.textContent = `Retry In-App Update (${sizeText})`;
        if (errEl) {
          errEl.textContent = err?.message || "In-app download failed. You can retry or download the APK.";
          errEl.classList.remove("hidden");
        }
        if (info.apk_url && errEl && !document.getElementById("crwo-ota-fallback-link")) {
          const fb = document.createElement("a");
          fb.id = "crwo-ota-fallback-link";
          fb.href = info.apk_url;
          fb.target = "_blank";
          fb.rel = "noopener noreferrer";
          fb.className = "mt-2 block w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-200";
          fb.textContent = `Fallback: Download Full APK (${formatMb(info.apk_size_mb, info.apk_size_bytes)})`;
          errEl.insertAdjacentElement("afterend", fb);
        }
      } finally {
        if (dlHandle) {
          try {
            await dlHandle.remove();
          } catch {}
        }
      }
    };
  }
}

export async function checkAppUpdate(opts: UpdaterOptions): Promise<void> {
  try {
    let info: AppConfigRow | null = null;
    const dbRes = await opts.sb
      .from("app_config")
      .select("*")
      .eq("app_key", opts.appKey)
      .maybeSingle();

    if (dbRes.data) {
      info = dbRes.data as AppConfigRow;
    } else {
      const res = await fetch(`${opts.fallbackManifestUrl}?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        const raw = data?.[opts.appKey];
        if (raw?.latestVersion) {
          info = {
            app_key: opts.appKey,
            latest_version: String(raw.latestVersion),
            min_supported_version: String(raw.minSupportedVersion || raw.latestVersion),
            force_update: Boolean(raw.forceUpdate),
            apk_url: String(raw.apkUrl || ""),
            apk_size_bytes: raw.apkSizeBytes ?? null,
            apk_size_mb: raw.apkSizeMb ?? null,
            bundle_url: raw.bundleUrl ?? null,
            bundle_size_bytes: raw.bundleSizeBytes ?? null,
            bundle_size_mb: raw.bundleSizeMb ?? null,
            update_type: raw.updateType === "apk" ? "apk" : "ota",
            notes: raw.notes ?? null,
          };
        }
      }
    }

    if (!info?.latest_version || (!info?.apk_url && !info?.bundle_url)) return;
    let realNativeVer = opts.nativeVersion;
    if (Capacitor.isNativePlatform()) {
      try {
        const appInfo = await CapApp.getInfo();
        if (appInfo?.version) realNativeVer = appInfo.version;
      } catch {}
    }
    const resolvedOpts: UpdaterOptions = { ...opts, nativeVersion: realNativeVer };
    const effectiveVer = getEffectiveVersion(resolvedOpts.appKey, resolvedOpts.nativeVersion);
    const needsUpgrade = compareSemver(effectiveVer, info.latest_version) < 0;
    const nativeTooOld = info.min_supported_version
      ? compareSemver(resolvedOpts.nativeVersion, info.min_supported_version) < 0
      : false;

    if (!needsUpgrade && !nativeTooOld) {
      document.getElementById("crwo-force-update")?.remove();
      return;
    }
    showUpdateOverlay(resolvedOpts, info, effectiveVer);
  } catch {}
}

export function subscribeRealtimeUpdates(_opts: UpdaterOptions): void {
  // Phase 2: Do not keep a permanent app_config WebSocket channel open on every idle device.
  // Updates are checked via checkAppUpdate() on boot, reconnect (onOnline), and appStateChange.
  if (updateChannel) {
    try {
      _opts.sb.removeChannel(updateChannel);
    } catch {}
    updateChannel = null;
  }
}