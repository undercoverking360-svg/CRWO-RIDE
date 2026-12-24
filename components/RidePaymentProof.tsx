"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Eye, Loader2, QrCode, Upload, Wallet, X } from "lucide-react";
import { getUpiPayUrl } from "@/lib/maps";
import { supabase, type Profile, type Ride } from "@/lib/supabase";

async function autoDetectUtr12(file: File): Promise<string | null> {
  const match12 = (text: string): string | null => {
    const labeled = text.match(/(?:utr|ref|upi|txn|transaction|rrn)[^\d]{0,20}(\d{12})\b/i);
    if (labeled?.[1]) return labeled[1];
    const any12 = text.match(/\b(\d{12})\b/);
    return any12?.[1] || null;
  };
  try {
    const TD = (window as unknown as { TextDetector?: new () => { detect: (bmp: ImageBitmap) => Promise<{ rawValue?: string }[]> } }).TextDetector;
    if (typeof TD === "function") {
      const bmp = await createImageBitmap(file);
      const det = new TD();
      const blocks = await det.detect(bmp);
      const hit = match12((blocks || []).map((b) => b.rawValue || "").join(" "));
      if (hit) return hit;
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
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), "image/jpeg", 0.82)
    );
    return blob || file;
  } catch {
    return file;
  }
}

function useProofSignedUrl(path?: string | null) {
  const [url, setUrl] = useState<string>("");
  useEffect(() => {
    let active = true;
    const clean = String(path || "").trim();
    if (!clean) {
      setUrl("");
      return;
    }
    if (clean.startsWith("http://") || clean.startsWith("https://")) {
      setUrl(clean);
      return;
    }
    void supabase.storage
      .from("payment-proofs")
      .createSignedUrl(clean, 3600)
      .then((res) => {
        if (active && res.data?.signedUrl) {
          setUrl(res.data.signedUrl);
        }
      });
    return () => {
      active = false;
    };
  }, [path]);
  return url;
}

export function CustomerRideProofBox({
  ride,
  owner,
  userId,
  origFare,
  earlyFare,
  drvKm,
  bookedKm,
  isEarly,
  payLabel,
  onRideUpdated,
}: {
  ride: Ride;
  owner: Profile;
  userId: string;
  origFare: number;
  earlyFare: number;
  drvKm: number;
  bookedKm: number;
  isEarly: boolean;
  payLabel: string;
  onRideUpdated: (r: Ride) => void;
}) {
  const [showQr, setShowQr] = useState(true);
  const [useEarly, setUseEarly] = useState(false);
  const [reupload, setReupload] = useState(false);
  const [utr, setUtr] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [zoomOpen, setZoomOpen] = useState(false);

  const signedUrl = useProofSignedUrl(ride.payment_proof_path);
  const allowPay = ride.status !== "completed" && ride.status !== "cancelled";
  const hasProof = Boolean(ride.payment_proof_path) || ride.payment_mode === "online_paid";

  useEffect(() => {
    setReupload(false);
    setFile(null);
    setUtr("");
    setErr("");
    setUseEarly(false);
  }, [ride.id]);

  async function handleFileSelect(f: File | null) {
    if (!f) return;
    if (localPreview) URL.revokeObjectURL(localPreview);
    setFile(f);
    setLocalPreview(URL.createObjectURL(f));
    setErr("");
    if (!utr.trim()) {
      const hit = await autoDetectUtr12(f);
      if (hit) setUtr(hit);
    }
  }

  async function handleSubmitProof() {
    if (!file || busy) {
      if (!file) setErr("Please select a payment screenshot first.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const compressed = await compressProofImage(file);
      const storagePath = `${userId}/ride-${ride.id}-${Date.now()}.jpg`;
      const up = await supabase.storage
        .from("payment-proofs")
        .upload(storagePath, compressed, { upsert: false, contentType: "image/jpeg" });
      if (up.error) {
        setErr(up.error.message);
        return;
      }
      const { data, error } = await supabase
        .from("rides")
        .update({
          payment_mode: "online_paid",
          payment_utr: utr.trim() || null,
          payment_proof_path: storagePath,
          payment_proof_uploaded_at: new Date().toISOString(),
          payment_verified_by_rider: false,
          payment_verified_at: null,
        })
        .eq("id", ride.id)
        .select("*")
        .maybeSingle();
      if (error) {
        setErr(error.message);
        return;
      }
      setFile(null);
      if (localPreview) {
        URL.revokeObjectURL(localPreview);
        setLocalPreview("");
      }
      setReupload(false);
      if (data) onRideUpdated(data as Ride);
    } finally {
      setBusy(false);
    }
  }

  if (hasProof && !reupload) {
    const verified = Boolean(ride.payment_verified_by_rider);
    return (
      <>
        <div
          className={`mt-2 rounded-2xl border p-3.5 space-y-2.5 ${
            verified
              ? "border-emerald-400/50 bg-emerald-950/35"
              : "border-sky-400/45 bg-sky-950/25"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${
                verified
                  ? "bg-emerald-500 text-slate-950"
                  : "bg-sky-400 text-slate-950"
              }`}
            >
              {verified
                ? "✅ Online Payment Confirmed"
                : "✓ Proof Uploaded · Owner Checking"}
            </span>
            {ride.payment_utr && (
              <span className="font-mono text-[11px] font-bold text-white">
                UTR: {ride.payment_utr}
              </span>
            )}
          </div>
          {signedUrl && (
            <button
              type="button"
              onClick={() => setZoomOpen(true)}
              className="flex w-full items-center gap-3 rounded-xl border border-slate-700 bg-slate-950 p-2 text-left"
            >
              <img
                src={signedUrl}
                alt="Payment Proof"
                className="h-12 w-12 shrink-0 rounded-lg border border-slate-700 object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-white">
                  Payment Screenshot Attached ✓
                </p>
                <p className="text-[10px] text-sky-300">
                  Tap to view full screenshot
                </p>
              </div>
              <Eye className="h-4 w-4 text-sky-300" />
            </button>
          )}
          {allowPay && (
            <button
              type="button"
              onClick={() => setReupload(true)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 text-[11px] font-bold text-slate-300"
            >
              Update / Re-upload Screenshot
            </button>
          )}
        </div>
        {zoomOpen && signedUrl && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-3xl border border-emerald-500/40 bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-black text-emerald-300">
                  Payment Screenshot {ride.payment_utr ? `· UTR ${ride.payment_utr}` : ""}
                </p>
                <button
                  type="button"
                  onClick={() => setZoomOpen(false)}
                  className="rounded-lg bg-slate-800 p-1 text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <img
                src={signedUrl}
                alt="Proof"
                className="max-h-[70vh] w-full rounded-2xl bg-slate-950 object-contain"
              />
            </div>
          </div>
        )}
      </>
    );
  }

  if (!allowPay || !owner.upi_id) return null;

  const activeEarly = Boolean(isEarly && useEarly);
  const payAmt = activeEarly ? earlyFare : origFare;
  const cleanUpi = String(owner.upi_id).trim();
  const cleanPn = String(owner.full_name || "Owner").replace(/[^a-zA-Z0-9 ]/g, "").trim() || "Owner";
  const upiUri = getUpiPayUrl(cleanUpi, cleanPn, payAmt, `CRWO Ride ${ride.id.slice(0, 8)}`);
  const upiManualUri = `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(cleanPn)}&cu=INR`;

  return (
    <div className="mt-2 rounded-2xl border border-emerald-500/35 bg-slate-950/85 p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-black text-emerald-300">
          <Wallet className="h-4 w-4" />
          Pay Online via UPI + Proof
        </span>
        <button
          type="button"
          onClick={() => setShowQr((s) => !s)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-slate-200"
        >
          <QrCode className="h-3.5 w-3.5" />
          {showQr ? "Hide QR" : "Show QR"}
        </button>
      </div>

      {isEarly && (
        <div className="grid grid-cols-2 gap-1.5 text-[10px] font-bold">
          <button
            type="button"
            onClick={() => setUseEarly(false)}
            className={`rounded-xl py-2 ${!activeEarly ? "bg-emerald-500 text-slate-950" : "border border-slate-700 bg-slate-900 text-slate-300"}`}
          >
            Booked ₹{origFare}
          </button>
          <button
            type="button"
            onClick={() => setUseEarly(true)}
            className={`rounded-xl py-2 ${activeEarly ? "bg-amber-400 text-slate-950" : "border border-amber-500/40 bg-amber-500/10 text-amber-200"}`}
          >
            ⚡ Early Drop ₹{earlyFare} ({drvKm}/{bookedKm} km)
          </button>
        </div>
      )}

      {showQr && (
        <div className="text-center space-y-1">
          <div className="mx-auto inline-block rounded-2xl bg-white p-2">
            <img
              src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(upiUri)}`}
              alt="UPI QR"
              className="h-36 w-36 rounded-lg"
            />
          </div>
          <p className="font-mono text-[11px] font-bold text-white">
            {cleanUpi} · ₹{payAmt}
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <a
          href={upiUri}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2.5 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400"
        >
          {payLabel} ₹{payAmt}
        </a>
        <a
          href={upiManualUri}
          className="inline-flex items-center justify-center rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2.5 text-[11px] font-bold text-sky-300"
        >
          Open UPI (Enter Amt)
        </a>
      </div>

      <p className="rounded-xl border border-amber-500/30 bg-amber-950/25 px-3 py-2 text-[10px] leading-relaxed text-amber-200">
        <b>Payment Proof Upload:</b> UPI App se pay karke app wapas aane par payment screenshot upload karein — Owner ke screen par turant confirm ho jayega.
      </p>

      <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-emerald-500/45 bg-slate-900 px-3 py-2 text-xs">
        <span className={`truncate ${file ? "font-bold text-emerald-300" : "text-slate-300"}`}>
          {file ? `✓ ${file.name}` : "📸 Select Payment Screenshot *"}
        </span>
        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[10px] font-black text-slate-950">
          <Upload className="h-3 w-3" />
          Browse
        </span>
        <input
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handleFileSelect(e.target.files?.[0] || null)}
        />
      </label>

      {localPreview && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 p-2">
          <img
            src={localPreview}
            alt="Preview"
            className="h-12 w-12 rounded-lg border border-slate-700 object-cover"
          />
          <p className="text-[11px] font-semibold text-emerald-300">
            Screenshot ready — submit below ✓
          </p>
        </div>
      )}

      <input
        value={utr}
        onChange={(e) => setUtr(e.target.value)}
        maxLength={24}
        placeholder="12-digit UTR / Ref No (Auto-detects or enter)"
        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white"
      />

      {err && <p className="text-[11px] font-semibold text-red-400">{err}</p>}

      <div className="flex gap-2">
        {reupload && (
          <button
            type="button"
            onClick={() => setReupload(false)}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-bold text-slate-300"
          >
            Cancel
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSubmitProof()}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-400 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50"
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {busy ? "Uploading Proof..." : "✓ Submit Payment Proof"}
        </button>
      </div>
    </div>
  );
}

export function CaptainRideProofBox({
  ride,
  onRideUpdated,
}: {
  ride: Ride;
  onRideUpdated: (r: Ride) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const signedUrl = useProofSignedUrl(ride.payment_proof_path);

  if (!ride.payment_proof_path && ride.payment_mode !== "online_paid") {
    return null;
  }
  const verified = Boolean(ride.payment_verified_by_rider);

  async function handleConfirm() {
    if (busy) return;
    setBusy(true);
    try {
      const { data } = await supabase
        .from("rides")
        .update({
          payment_verified_by_rider: true,
          payment_verified_at: new Date().toISOString(),
        })
        .eq("id", ride.id)
        .select("*")
        .maybeSingle();
      if (data) onRideUpdated(data as Ride);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div
        className={`rounded-2xl border p-3.5 space-y-2.5 ${
          verified
            ? "border-emerald-400/50 bg-emerald-950/35"
            : "border-sky-400/55 bg-sky-950/35"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${
              verified ? "bg-emerald-500 text-slate-950" : "bg-sky-400 text-slate-950"
            }`}
          >
            <CheckCircle2 className="h-3 w-3" />
            {verified
              ? "Online Payment Verified"
              : "Customer Paid Online — Check Proof"}
          </span>
          <span className="font-mono text-xs font-black text-emerald-300">
            ₹{ride.fare_amount}
          </span>
        </div>
        {ride.payment_utr && (
          <p className="text-[11px] text-slate-200">
            UTR / Ref:{" "}
            <span className="font-mono font-black text-white">
              {ride.payment_utr}
            </span>
          </p>
        )}
        {signedUrl ? (
          <button
            type="button"
            onClick={() => setZoomOpen(true)}
            className="flex w-full items-center gap-3 rounded-xl border border-slate-700 bg-slate-950 p-2 text-left"
          >
            <img
              src={signedUrl}
              alt="Customer Proof"
              className="h-14 w-14 shrink-0 rounded-lg border border-slate-700 object-cover"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-black text-white">
                Customer Payment Screenshot
              </p>
              <p className="text-[10px] text-sky-300">
                Tap to zoom full receipt before completing
              </p>
            </div>
            <Eye className="h-4 w-4 text-sky-300" />
          </button>
        ) : (
          ride.payment_proof_path && (
            <p className="text-[11px] text-sky-200">
              Loading payment screenshot...
            </p>
          )
        )}
        {!verified && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirm()}
            className="w-full rounded-xl bg-sky-400 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50"
          >
            {busy ? "Confirming..." : "✓ Confirm Online Payment Received"}
          </button>
        )}
      </div>
      {zoomOpen && signedUrl && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-sky-400/50 bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-black text-sky-300">
                Online Proof · ₹{ride.fare_amount}
                {ride.payment_utr ? ` · UTR ${ride.payment_utr}` : ""}
              </p>
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                className="rounded-lg bg-slate-800 p-1 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={signedUrl}
              alt="Proof"
              className="max-h-[70vh] w-full rounded-2xl bg-slate-950 object-contain"
            />
          </div>
        </div>
      )}
    </>
  );
}
