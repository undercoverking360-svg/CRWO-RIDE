import fs from "node:fs";
import crypto from "node:crypto";
import { execSync } from "node:child_process";

const mode = process.argv[2]; // "resolve" | "publish"
const appKey = process.env.APP_KEY; // "customer" | "rider"
const appDir = process.env.APP_DIR; // "crwo-customer-apk" | "crwo-captain-apk"
const releaseTag = process.env.RELEASE_TAG; // "v1.0-customer" | "v1.0-rider"
const apkName = process.env.APK_NAME; // "CRWO-Customer.apk" | "CRWO-Rider.apk"
const bundleName = process.env.BUNDLE_NAME; // "CRWO-Customer-bundle.zip" | "CRWO-Rider-bundle.zip"
const repo = process.env.GITHUB_REPOSITORY || "undercoverking360-svg/CRWO-RIDE";
const sha = (process.env.GITHUB_SHA || "").slice(0, 40);
const supabaseUrl = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (!appKey || !appDir || !releaseTag || !apkName || !bundleName) {
  console.error("Missing required env vars.");
  process.exit(1);
}

function cmpSemver(a, b) {
  const pa = String(a || "0.0.0").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0.0.0").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
  }
  return 0;
}

function bumpPatch(v) {
  const p = String(v || "1.0.0").split(".").map((n) => parseInt(n, 10) || 0);
  return `${p[0] || 1}.${p[1] || 0}.${(p[2] || 0) + 1}`;
}

function semverToVersionCode(v) {
  const p = String(v || "1.0.0").split(".").map((n) => parseInt(n, 10) || 0);
  return Math.max(1, (p[0] || 1) * 10000 + (p[1] || 0) * 100 + (p[2] || 0));
}

function stampGradleVersion(nextVer) {
  const gradlePath = `${appDir}/android/app/build.gradle`;
  let txt = fs.readFileSync(gradlePath, "utf8");
  const code = semverToVersionCode(nextVer);
  txt = txt.replace(/versionCode\s+\d+/, `versionCode ${code}`);
  txt = txt.replace(/versionName\s+"[^"]+"/, `versionName "${nextVer}"`);
  fs.writeFileSync(gradlePath, txt, "utf8");
  console.log(`Stamped ${gradlePath} -> versionName "${nextVer}", versionCode ${code}`);
}

function readGradleVersionName() {
  const txt = fs.readFileSync(`${appDir}/android/app/build.gradle`, "utf8");
  const m = txt.match(/versionName\s+"([^"]+)"/);
  return m ? m[1] : "1.0.0";
}

function detectNativeChanged(prevSha) {
  try {
    let base = prevSha;
    if (!base) {
      base = "HEAD~1";
    }
    const diff = execSync(`git diff --name-only ${base} HEAD -- ${appDir}`, {
      encoding: "utf8",
    });
    const files = diff
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (files.length === 0) return false;
    const generatedPaths = new Set([
      `${appDir}/android/app/src/main/assets/capacitor.config.json`,
      `${appDir}/android/app/src/main/assets/capacitor.plugins.json`,
      `${appDir}/android/app/src/main/res/xml/config.xml`,
    ]);
    const isGeneratedAsset = (f) =>
      f.startsWith(`${appDir}/android/app/src/main/assets/public/`) ||
      generatedPaths.has(f);
    return files.some(
      (f) =>
        (f.startsWith(`${appDir}/android/`) && !isGeneratedAsset(f)) ||
        f === `${appDir}/package.json` ||
        f === `${appDir}/package-lock.json` ||
        f === `${appDir}/capacitor.config.ts`
    );
  } catch {
    return false;
  }
}

async function fetchCurrentConfig() {
  if (!supabaseUrl || !supabaseKey) return null;
  const res = await fetch(
    `${supabaseUrl}/rest/v1/app_config?app_key=eq.${encodeURIComponent(appKey)}&select=*`,
    {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
      },
    }
  );
  if (!res.ok) return null;
  const arr = await res.json();
  return Array.isArray(arr) && arr.length > 0 ? arr[0] : null;
}

async function run() {
  const current = await fetchCurrentConfig();
  const gradleVer = readGradleVersionName();

  if (mode === "resolve") {
    const dbVer = current?.latest_version || "0.0.0";
    const prevMin = current?.min_supported_version || gradleVer;
    const prevSha = current?.commit_sha || "";
    const nativeChanged = detectNativeChanged(prevSha);

    let nextVer = gradleVer;
    if (cmpSemver(gradleVer, dbVer) <= 0 && prevSha !== sha) {
      nextVer = bumpPatch(dbVer);
    }

    const updateType =
      nativeChanged || cmpSemver(gradleVer, prevMin) > 0 ? "apk" : "ota";
    const nextMin = updateType === "apk" ? nextVer : prevMin;

    const outFile = process.env.GITHUB_OUTPUT;
    const lines = [
      `version=${nextVer}`,
      `min_version=${nextMin}`,
      `update_type=${updateType}`,
    ].join("\n");
    if (outFile) fs.appendFileSync(outFile, `${lines}\n`);
    console.log("Resolved release:", lines);
    return;
  }

  if (mode === "stamp") {
    const nextVer = process.env.NEXT_VERSION || gradleVer;
    stampGradleVersion(nextVer);
    return;
  }

  if (mode === "publish") {
    if (!supabaseUrl || !supabaseKey) {
      console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY secret.");
      process.exit(1);
    }
    const nextVer = process.env.NEXT_VERSION;
    const minVer = process.env.MIN_VERSION || nextVer;
    const updateType = process.env.UPDATE_TYPE === "apk" ? "apk" : "ota";

    const apkStat = fs.statSync(apkName);
    const bundleStat = fs.statSync(bundleName);
    const zipBuf = fs.readFileSync(bundleName);
    const bundleChecksum = crypto.createHash("sha256").update(zipBuf).digest("hex");
    const apkMb = Number((apkStat.size / (1024 * 1024)).toFixed(2));
    const bundleMb = Number((bundleStat.size / (1024 * 1024)).toFixed(2));

    const apkUrl = `https://github.com/${repo}/releases/download/${releaseTag}/${apkName}`;
    let bundleUrl = `https://github.com/${repo}/releases/download/${releaseTag}/${bundleName}`;

    // Upload OTA zip to public Supabase Storage bucket so Android CapacitorUpdater gets direct HTTP 200 (no 302 redirect)
    try {
      const upRes = await fetch(
        `${supabaseUrl}/storage/v1/object/ota-bundles/${encodeURIComponent(bundleName)}`,
        {
          method: "POST",
          headers: {
            apikey: supabaseKey,
            Authorization: `Bearer ${supabaseKey}`,
            "Content-Type": "application/zip",
            "x-upsert": "true",
          },
          body: zipBuf,
        }
      );
      if (upRes.ok) {
        bundleUrl = `${supabaseUrl}/storage/v1/object/public/ota-bundles/${encodeURIComponent(bundleName)}?v=${encodeURIComponent(String(nextVer))}`;
        console.log("Uploaded OTA bundle to Supabase Storage:", bundleUrl);
      } else {
        console.warn("Supabase Storage upload failed, falling back to GitHub Release URL:", upRes.status, await upRes.text());
      }
    } catch (e) {
      console.warn("Supabase Storage upload error:", e?.message || e);
    }

    const commitMsg = (() => {
      try {
        return execSync("git log -1 --pretty=%s", { encoding: "utf8" }).trim();
      } catch {
        return "Latest bug fixes & improvements";
      }
    })();

    const sizeLabel =
      updateType === "apk"
        ? `APK Size: ${apkMb.toFixed(2)} MB (One-time upgrade unlocks instant in-app updates)`
        : `In-App Update Size: ${bundleMb.toFixed(2)} MB (Installs inside app, no reinstall)`;

    const payload = {
      app_key: appKey,
      latest_version: String(nextVer),
      min_supported_version: String(minVer),
      force_update: true,
      apk_url: apkUrl,
      apk_size_bytes: apkStat.size,
      apk_size_mb: apkMb,
      bundle_url: bundleUrl,
      bundle_size_bytes: bundleStat.size,
      bundle_size_mb: bundleMb,
      bundle_checksum: bundleChecksum,
      update_type: updateType,
      commit_sha: sha,
      notes: `${sizeLabel} • ${commitMsg}`,
      updated_at: new Date().toISOString(),
    };

    const res = await fetch(
      `${supabaseUrl}/rest/v1/app_config?on_conflict=app_key`,
      {
        method: "POST",
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates",
        },
        body: JSON.stringify(payload),
      }
    );
    console.log("Supabase app_config upsert:", appKey, "->", res.status);
    if (!res.ok) {
      console.error(await res.text());
      process.exit(1);
    }
    console.log("LIVE SYNC COMPLETE:", JSON.stringify(payload, null, 2));
    return;
  }

  console.error("Unknown mode:", mode);
  process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});