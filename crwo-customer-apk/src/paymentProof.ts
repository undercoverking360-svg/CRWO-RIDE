import type { SupabaseClient } from "@supabase/supabase-js";

interface CustProofUiState {
  entityId: string;
  showQr: boolean;
  useEarly: boolean;
  utr: string;
  file: File | null;
  localPreviewUrl: string;
  uploading: boolean;
  scanning: boolean;
  reuploadOpen: boolean;
}

const ui: CustProofUiState = {
  entityId: "",
  showQr: true,
  useEarly: false,
  utr: "",
  file: null,
  localPreviewUrl: "",
  uploading: false,
  scanning: false,
  reuploadOpen: false,
};

const signedCache: Record<string, string> = {};
const signedInflight = new Set<string>();

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c)
  );
}

export async function autoDetectUtr12(file: File): Promise<string | null> {
  const match12 = (text: string): string | null => {
    const labeled = text.match(/(?:utr|ref|upi|txn|transaction|rrn)[^\d]{0,20}(\d{12})\b/i);
    if (labeled?.[1]) return labeled[1];
    const any12 = text.match(/\b(\d{12})\b/);
    return any12?.[1] || null;
  };
  try {
    const TD = (window as any).TextDetector;
    if (typeof TD === "function") {
      const bmp = await createImageBitmap(file);
      const det = new TD();
      const blocks = await det.detect(bmp);
      const full = (blocks || []).map((b: any) => b.rawValue || "").join(" ");
      const hit = match12(full);
      if (hit) return hit;
    }
  } catch {}
  try {
    if (!(window as any).Tesseract) {
      await new Promise<void>((res, rej) => {
        const s = document.createElement("script");
        s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
        s.onload = () => res();
        s.onerror = () => rej(new Error("OCR unavailable"));
        document.head.appendChild(s);
      });
    }
    const T = (window as any).Tesseract;
    if (T?.recognize) {
      const r = await T.recognize(file, "eng");
      return match12(String(r?.data?.text || ""));
    }
  } catch {}
  return null;
}

async function compressProofImage(file: File): Promise<Blob | File> {
  try {
    const bmp = await createImageBitmap(file);
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(bmp.width || 1, bmp.height || 1));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.82)
    );
    return blob || file;
  } catch {
    return file;
  }
}

function resetIfNewEntity(entityId: string) {
  if (ui.entityId === entityId) return;
  if (ui.localPreviewUrl) {
    try { URL.revokeObjectURL(ui.localPreviewUrl); } catch {}
  }
  ui.entityId = entityId;
  ui.showQr = true;
  ui.useEarly = false;
  ui.utr = "";
  ui.file = null;
  ui.localPreviewUrl = "";
  ui.uploading = false;
  ui.scanning = false;
  ui.reuploadOpen = false;
}

export function ensureCustomerProofSignedUrl(
  sb: SupabaseClient,
  path: string | null | undefined,
  onLoaded: () => void
) {
  const clean = String(path || "").trim();
  if (!clean) return;
  if (clean.startsWith("http://") || clean.startsWith("https://")) {
    signedCache[clean] = clean;
    return;
  }
  if (signedCache[clean] || signedInflight.has(clean)) return;
  signedInflight.add(clean);
  void sb.storage
    .from("payment-proofs")
    .createSignedUrl(clean, 3600)
    .then((res) => {
      if (res.data?.signedUrl) {
        signedCache[clean] = res.data.signedUrl;
        onLoaded();
      }
    })
    .finally(() => {
      signedInflight.delete(clean);
    });
}

export function renderCustomerProofPaySectionHtml(opts: {
  table: "rides" | "parcel_orders";
  row: any;
  owner: any;
  origFare: number;
  earlyFare?: number;
  drvKm?: number;
  bookedKm?: number;
  isEarly?: boolean;
  allowPay: boolean;
}): string {
  const { row, owner, origFare, earlyFare = origFare, drvKm = 0, bookedKm = 0, isEarly = false, allowPay } = opts;
  if (!row?.id) return "";
  resetIfNewEntity(String(row.id));

  const hasProof = Boolean(row.payment_proof_path) || row.payment_mode === "online_paid";
  const proofUrl = row.payment_proof_path ? signedCache[String(row.payment_proof_path)] || "" : "";

  if (hasProof && !ui.reuploadOpen) {
    const verified = Boolean(row.payment_verified_by_rider);
    return `
      <div class="rounded-2xl border ${verified ? "border-emerald-400/50 bg-emerald-950/35" : "border-sky-400/45 bg-sky-950/25"} p-3.5 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${verified ? "bg-emerald-500 text-slate-950" : "bg-sky-400 text-slate-950"}">
            ${verified ? "✅ Online Payment Confirmed" : "✓ Proof Uploaded · Owner Checking"}
          </span>
          ${row.payment_utr ? `<span class="font-mono text-[11px] font-bold text-white">UTR: ${esc(row.payment_utr)}</span>` : ""}
        </div>
        ${
          proofUrl
            ? `<button type="button" data-zoom-cproof="${esc(proofUrl)}" class="flex w-full items-center gap-3 rounded-xl border border-slate-700 bg-slate-950 p-2 text-left">
                <img src="${esc(proofUrl)}" alt="Payment Proof" class="h-12 w-12 shrink-0 rounded-lg object-cover border border-slate-700"/>
                <div class="min-w-0 flex-1">
                  <p class="text-xs font-bold text-white">Payment Screenshot Attached ✓</p>
                  <p class="text-[10px] text-sky-300">Tap to view full screenshot</p>
                </div>
              </button>`
            : row.payment_proof_path
              ? `<p class="text-[11px] text-slate-300">Payment screenshot uploaded ✓ (loading preview...)</p>`
              : ""
        }
        ${
          allowPay
            ? `<button id="btn-cproof-reupload" type="button" class="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 text-[11px] font-bold text-slate-300">Update / Re-upload Screenshot</button>`
            : ""
        }
      </div>
    `;
  }

  if (!allowPay || !owner?.upi_id) return "";

  const activeEarly = Boolean(isEarly && ui.useEarly);
  const payAmt = activeEarly ? earlyFare : origFare;
  const cleanUpi = String(owner.upi_id).trim();
  const cleanPn = String(owner.full_name || "CRWO Owner").replace(/[^a-zA-Z0-9 ]/g, "").trim() || "CRWO Owner";
  const upiUri = `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(cleanPn)}&am=${Number(payAmt).toFixed(2)}&cu=INR`;
  const upiManualUri = `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(cleanPn)}&cu=INR`;
  const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(upiUri)}`;

  return `
    <div class="rounded-2xl border border-emerald-500/35 bg-slate-950/90 p-3.5 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs font-black text-emerald-300">💳 Pay Online via UPI + Proof</p>
        <button id="btn-cproof-toggleqr" type="button" class="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-slate-200">${ui.showQr ? "Hide QR" : "Show QR"}</button>
      </div>
      ${
        isEarly
          ? `<div class="grid grid-cols-2 gap-1.5 text-[10px] font-bold">
              <button type="button" data-cproof-early="0" class="rounded-xl py-2 ${!activeEarly ? "bg-emerald-500 text-slate-950" : "border border-slate-700 bg-slate-900 text-slate-300"}">Booked ₹${origFare}</button>
              <button type="button" data-cproof-early="1" class="rounded-xl py-2 ${activeEarly ? "bg-amber-400 text-slate-950" : "border border-amber-500/40 bg-amber-500/10 text-amber-200"}">⚡ Early Drop ₹${earlyFare} (${drvKm}/${bookedKm}km)</button>
            </div>`
          : ""
      }
      ${
        ui.showQr
          ? `<div class="text-center space-y-1.5">
              <div class="mx-auto inline-block rounded-2xl bg-white p-2">
                <img id="cproof-qr-img" src="${esc(qrImgUrl)}" onerror="this.style.display='none';document.getElementById('cproof-qr-fb')?.classList.remove('hidden');" class="h-36 w-36 rounded-lg"/>
                <p id="cproof-qr-fb" class="hidden px-2 py-4 text-[10px] font-bold text-slate-800">QR unavailable — use Open UPI App below</p>
              </div>
              <p class="font-mono text-[11px] font-bold text-white">UPI: ${esc(cleanUpi)} · ₹${payAmt}</p>
            </div>`
          : ""
      }
      <div class="grid grid-cols-2 gap-2">
        <a href="${esc(upiUri)}" class="rounded-xl bg-emerald-500 py-2.5 text-center text-xs font-black text-slate-950">Pay via UPI App ₹${payAmt}</a>
        <a href="${esc(upiManualUri)}" class="rounded-xl border border-sky-500/40 bg-sky-500/15 py-2.5 text-center text-[11px] font-bold text-sky-300">Open UPI (Enter Amt)</a>
      </div>
      <div class="rounded-xl border border-amber-500/30 bg-amber-950/25 px-3 py-2 text-[10px] leading-relaxed text-amber-200">
        <b>Payment Proof Upload:</b> UPI App se payment karne ke baad back aake neeche payment screenshot upload karein — Owner ke screen par screenshot dikhte hi confirm ho jayega.
      </div>
      <label class="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-emerald-500/45 bg-slate-900 px-3 py-2.5 text-xs">
        <span class="truncate ${ui.file ? "font-bold text-emerald-300" : "text-slate-300"}">${ui.file ? `✓ ${esc(ui.file.name)}` : ui.scanning ? "Scanning screenshot..." : "📸 Select Payment Screenshot *"}</span>
        <span class="shrink-0 rounded-lg bg-emerald-500 px-2.5 py-1 text-[10px] font-black text-slate-950">Browse</span>
        <input id="inp-cproof-file" type="file" accept="image/*" class="hidden"/>
      </label>
      ${
        ui.localPreviewUrl
          ? `<div class="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 p-2">
              <img src="${esc(ui.localPreviewUrl)}" class="h-12 w-12 rounded-lg object-cover border border-slate-700"/>
              <p class="text-[11px] text-emerald-300 font-semibold flex-1">${ui.scanning ? "Detecting 12-digit UTR..." : "Screenshot ready — submit below ✓"}</p>
            </div>`
          : ""
      }
      <input id="inp-cproof-utr" value="${esc(ui.utr)}" maxlength="24" placeholder="12-digit UTR / Ref No (Auto-detects or enter)" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white"/>
      <div class="flex gap-2">
        ${ui.reuploadOpen ? `<button id="btn-cproof-cancel-reup" type="button" class="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-bold text-slate-300">Cancel</button>` : ""}
        <button id="btn-cproof-submit" type="button" ${ui.uploading ? "disabled" : ""} class="flex-1 rounded-xl bg-sky-400 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50">
          ${ui.uploading ? "Uploading Proof..." : "✓ Submit Payment Proof"}
        </button>
      </div>
    </div>
  `;
}

export function bindCustomerProofEvents(
  sb: SupabaseClient,
  userId: string,
  table: "rides" | "parcel_orders",
  row: any,
  onUpdated: (updatedRow: any) => void,
  toast: (m: string) => void,
  render: () => void
) {
  if (!row?.id) return;
  resetIfNewEntity(String(row.id));

  if (row.payment_proof_path) {
    ensureCustomerProofSignedUrl(sb, row.payment_proof_path, render);
  }

  document.querySelectorAll<HTMLElement>("[data-zoom-cproof]").forEach((btn) => {
    btn.onclick = () => {
      const url = btn.getAttribute("data-zoom-cproof") || "";
      const modal = document.getElementById("modal");
      if (!modal || !url) return;
      modal.classList.remove("hidden");
      modal.innerHTML = `
        <div class="w-full max-w-sm rounded-3xl border border-emerald-500/40 bg-slate-900 p-4 space-y-3 shadow-2xl">
          <div class="flex items-center justify-between">
            <p class="text-xs font-black text-emerald-300">Payment Screenshot ${row.payment_utr ? `· UTR ${esc(row.payment_utr)}` : ""}</p>
            <button id="cpz-close" type="button" class="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-bold text-white">Close</button>
          </div>
          <img src="${esc(url)}" class="max-h-[70vh] w-full rounded-2xl object-contain bg-slate-950"/>
        </div>
      `;
      document.getElementById("cpz-close")?.addEventListener("click", () => {
        modal.classList.add("hidden");
        modal.innerHTML = "";
      });
    };
  });

  document.getElementById("btn-cproof-toggleqr")?.addEventListener("click", () => {
    ui.showQr = !ui.showQr;
    render();
  });

  document.querySelectorAll<HTMLElement>("[data-cproof-early]").forEach((btn) => {
    btn.onclick = () => {
      ui.useEarly = btn.getAttribute("data-cproof-early") === "1";
      render();
    };
  });

  document.getElementById("btn-cproof-reupload")?.addEventListener("click", () => {
    ui.reuploadOpen = true;
    render();
  });

  document.getElementById("btn-cproof-cancel-reup")?.addEventListener("click", () => {
    ui.reuploadOpen = false;
    render();
  });

  document.getElementById("inp-cproof-utr")?.addEventListener("input", (e) => {
    ui.utr = (e.target as HTMLInputElement).value;
  });

  document.getElementById("inp-cproof-file")?.addEventListener("change", async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0] || null;
    if (!file) return;
    if (ui.localPreviewUrl) {
      try { URL.revokeObjectURL(ui.localPreviewUrl); } catch {}
    }
    ui.file = file;
    ui.localPreviewUrl = URL.createObjectURL(file);
    ui.scanning = true;
    render();
    if (!ui.utr.trim()) {
      toast("Scanning screenshot for 12-digit UTR...");
      const detected = await autoDetectUtr12(file);
      if (detected) {
        ui.utr = detected;
        toast(`UTR detected: ${detected} ✓`);
      }
    }
    ui.scanning = false;
    render();
  });

  document.getElementById("btn-cproof-submit")?.addEventListener("click", async () => {
    if (ui.uploading) return;
    if (!ui.file) {
      toast("Please select payment screenshot first!");
      return;
    }
    ui.uploading = true;
    render();
    try {
      const compressed = await compressProofImage(ui.file);
      const prefix = table === "rides" ? "ride" : "parcel";
      const storagePath = `${userId}/${prefix}-${row.id}-${Date.now()}.jpg`;
      const up = await sb.storage
        .from("payment-proofs")
        .upload(storagePath, compressed, { upsert: false, contentType: "image/jpeg" });
      if (up.error) {
        toast(up.error.message || "Screenshot upload failed");
        return;
      }
      const cleanUtr = ui.utr.trim() || null;
      const upd = await sb
        .from(table)
        .update({
          payment_mode: "online_paid",
          payment_utr: cleanUtr,
          payment_proof_path: storagePath,
          payment_proof_uploaded_at: new Date().toISOString(),
          payment_verified_by_rider: false,
          payment_verified_at: null,
        })
        .eq("id", row.id)
        .select("*")
        .maybeSingle();
      if (upd.error) {
        toast(upd.error.message || "Could not save proof");
        return;
      }
      ui.reuploadOpen = false;
      ui.file = null;
      if (ui.localPreviewUrl) {
        try { URL.revokeObjectURL(ui.localPreviewUrl); } catch {}
        ui.localPreviewUrl = "";
      }
      ensureCustomerProofSignedUrl(sb, storagePath, render);
      if (upd.data) onUpdated(upd.data);
      toast("Payment screenshot uploaded! Owner ko dikh gaya hai ✓");
      render();
    } finally {
      ui.uploading = false;
      render();
    }
  });
}
