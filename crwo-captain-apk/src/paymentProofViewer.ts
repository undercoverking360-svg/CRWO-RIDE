import type { SupabaseClient } from "@supabase/supabase-js";

const signedCache: Record<string, string> = {};
const inflight = new Set<string>();
let verifyingBusy = false;

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c)
  );
}

export function ensureCaptainProofSignedUrl(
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
  if (signedCache[clean] || inflight.has(clean)) return;
  inflight.add(clean);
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
      inflight.delete(clean);
    });
}

export function renderCaptainOnlineProofBox(row: any, _table: "rides" | "parcel_orders"): string {
  if (!row || (!row.payment_proof_path && row.payment_mode !== "online_paid")) return "";
  const verified = Boolean(row.payment_verified_by_rider);
  const url = row.payment_proof_path ? signedCache[String(row.payment_proof_path)] || "" : "";
  return `
    <div class="rounded-2xl border ${verified ? "border-emerald-400/50 bg-emerald-950/35" : "border-sky-400/55 bg-sky-950/35"} p-3.5 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <span class="rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${verified ? "bg-emerald-500 text-slate-950" : "bg-sky-400 text-slate-950"}">
          ${verified ? "✅ Online Payment Verified" : "💳 Customer Paid Online — Check Proof"}
        </span>
        <span class="font-mono text-xs font-black text-emerald-300">₹${esc(row.fare_amount)}</span>
      </div>
      ${
        row.payment_utr
          ? `<p class="text-[11px] text-slate-200">UTR / Ref: <span class="font-mono font-black text-white">${esc(row.payment_utr)}</span></p>`
          : ""
      }
      ${
        url
          ? `<button type="button" data-cap-zoomproof="${esc(url)}" class="flex w-full items-center gap-3 rounded-xl border border-slate-700 bg-slate-950 p-2 text-left">
              <img src="${esc(url)}" alt="Customer Payment Screenshot" class="h-14 w-14 shrink-0 rounded-lg object-cover border border-slate-700"/>
              <div class="min-w-0 flex-1">
                <p class="text-xs font-black text-white">Customer Payment Screenshot</p>
                <p class="text-[10px] text-sky-300">Tap to zoom full receipt before completing</p>
              </div>
            </button>`
          : row.payment_proof_path
            ? `<p class="text-[11px] text-sky-200">Loading payment screenshot...</p>`
            : ""
      }
      ${
        !verified
          ? `<button id="btn-cap-verify-proof" type="button" ${verifyingBusy ? "disabled" : ""} class="w-full rounded-xl bg-sky-400 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50">
              ${verifyingBusy ? "Confirming..." : "✓ Confirm Online Payment Received"}
            </button>`
          : ""
      }
    </div>
  `;
}

export function bindCaptainProofViewerEvents(
  sb: SupabaseClient,
  table: "rides" | "parcel_orders",
  row: any,
  onUpdated: (updated: any) => void,
  toast: (m: string) => void,
  render: () => void
) {
  if (!row?.id) return;
  if (row.payment_proof_path) {
    ensureCaptainProofSignedUrl(sb, row.payment_proof_path, render);
  }

  document.querySelectorAll<HTMLElement>("[data-cap-zoomproof]").forEach((btn) => {
    btn.onclick = () => {
      const url = btn.getAttribute("data-cap-zoomproof") || "";
      const modal = document.getElementById("modal");
      if (!modal || !url) return;
      modal.classList.remove("hidden");
      modal.innerHTML = `
        <div class="w-full max-w-sm rounded-3xl border border-sky-400/50 bg-slate-900 p-4 space-y-3 shadow-2xl">
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs font-black text-sky-300">Online Proof · ₹${esc(row.fare_amount)}${row.payment_utr ? ` · UTR ${esc(row.payment_utr)}` : ""}</p>
            <button id="capz-close" type="button" class="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-bold text-white">Close</button>
          </div>
          <img src="${esc(url)}" class="max-h-[70vh] w-full rounded-2xl object-contain bg-slate-950"/>
        </div>
      `;
      document.getElementById("capz-close")?.addEventListener("click", () => {
        modal.classList.add("hidden");
        modal.innerHTML = "";
      });
    };
  });

  document.getElementById("btn-cap-verify-proof")?.addEventListener("click", async () => {
    if (verifyingBusy) return;
    verifyingBusy = true;
    render();
    try {
      const res = await sb
        .from(table)
        .update({
          payment_verified_by_rider: true,
          payment_verified_at: new Date().toISOString(),
        })
        .eq("id", row.id)
        .select("*")
        .maybeSingle();
      if (res.error) {
        toast(res.error.message);
        return;
      }
      if (res.data) onUpdated(res.data);
      toast("Online payment confirmed ✓");
    } finally {
      verifyingBusy = false;
      render();
    }
  });
}
