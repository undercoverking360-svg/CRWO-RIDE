import type { SupabaseClient } from "@supabase/supabase-js";
import QRCode from "qrcode";

const RAZORPAY_API_BASE = "https://crwo-ride.vercel.app";

export function maxFoodWaveKm(createdAt: string): number {
  const m = (Date.now() - new Date(createdAt).getTime()) / 60000;
  if (!Number.isFinite(m) || m < 1) return 5.0;
  if (m < 2) return 10.0;
  if (m < 3) return 15.0;
  if (m < 4) return 20.0;
  if (m < 5) return 25.0;
  return 30.0;
}

export const riderFoodState = {
  incoming: [] as any[],
  active: null as any | null,
  activeMerchant: null as any | null,
  history: [] as any[],
  ledgerRows: [] as any[],
  merchantNames: {} as Record<string, string>,
  rejectedIds: [] as string[],
  rungIds: new Set<string>(),
  floatingSummary: {
    balance: 0,
    limit: 500,
    has_overdue: false,
    by_merchant: [] as Array<{
      merchant_id: string;
      shop_name: string;
      due_amount: number;
      earliest_due_at?: string | null;
    }>,
  },
  qrDataUrl: null as string | null,
  doorstepUtr: "",
  doorstepProofFile: null as File | null,
  pickupOtp: "",
  dropOtp: "",
  depositMerchantId: "",
  depositAmount: "",
  depositBusy: false,
  settings: {
    floating_cash_limit: 500,
    pickup_per_km: 5,
    drop_per_km: 10,
    cod_deadline_days: 3,
  },
};

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c)
  );
}

function hKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export async function refreshRiderFood(sb: SupabaseClient, profile: any) {
  if (!profile?.id) return;
  const [sRes, sumRes, actRes, incRes, legRes, histRes] = await Promise.all([
    sb.from("food_settings").select("*").eq("id", "default").maybeSingle(),
    sb.rpc("get_rider_food_floating_summary", { p_rider_id: profile.id }),
    sb
      .from("commerce_orders")
      .select("*")
      .eq("order_type", "food")
      .eq("rider_id", profile.id)
      .in("status", ["assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"])
      .limit(1)
      .maybeSingle(),
    sb
      .from("commerce_orders")
      .select("*")
      .eq("order_type", "food")
      .eq("status", "ready")
      .is("rider_id", null)
      .order("marked_ready_at", { ascending: false })
      .limit(20),
    sb
      .from("food_floating_cash_ledger")
      .select("*")
      .eq("rider_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(40),
    sb
      .from("commerce_orders")
      .select("*")
      .eq("order_type", "food")
      .eq("rider_id", profile.id)
      .in("status", ["delivered", "completed", "cancelled"])
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  if (sRes.data) riderFoodState.settings = sRes.data;
  if (!sumRes.error && sumRes.data) riderFoodState.floatingSummary = sumRes.data;
  riderFoodState.active = actRes.data || null;
  riderFoodState.ledgerRows = legRes.data || [];
  riderFoodState.history = histRes.data || [];

  const mIds = Array.from(
    new Set(
      [
        ...(legRes.data || []).map((x: any) => x.merchant_id),
        ...(histRes.data || []).map((x: any) => x.merchant_id),
        ...(actRes.data ? [actRes.data.merchant_id] : []),
      ].filter(Boolean)
    )
  );
  if (mIds.length > 0) {
    const mRes = await sb.from("merchants").select("id, shop_name, phone, upi_id").in("id", mIds);
    (mRes.data || []).forEach((m: any) => {
      riderFoodState.merchantNames[m.id] = m.shop_name || "Restaurant";
    });
    if (actRes.data) {
      riderFoodState.activeMerchant = (mRes.data || []).find((m: any) => m.id === actRes.data.merchant_id) || null;
    }
  } else {
    riderFoodState.activeMerchant = null;
  }

  if (
    actRes.data &&
    actRes.data.payment_mode !== "online_paid" &&
    actRes.data.status === "reached_drop" &&
    riderFoodState.activeMerchant?.upi_id
  ) {
    const uri = `upi://pay?pa=${encodeURIComponent(riderFoodState.activeMerchant.upi_id)}&pn=${encodeURIComponent(
      riderFoodState.activeMerchant.shop_name || "Restaurant"
    )}&am=${Number(actRes.data.total_amount).toFixed(2)}&cu=INR&tn=CRWO+Food`;
    riderFoodState.qrDataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
  } else {
    riderFoodState.qrDataUrl = null;
  }
  riderFoodState.incoming = incRes.data || [];
}

export function renderRiderFoodFloatingWalletHtml(): string {
  const fs = riderFoodState.floatingSummary;
  const pct = Math.min(100, Math.round((Number(fs.balance || 0) / Math.max(1, Number(fs.limit || 500))) * 100));
  const dueMerchants = fs.by_merchant || [];
  if (!riderFoodState.depositMerchantId && dueMerchants.length > 0) {
    riderFoodState.depositMerchantId = dueMerchants[0].merchant_id;
    if (!riderFoodState.depositAmount) {
      riderFoodState.depositAmount = String(Math.ceil(Number(dueMerchants[0].due_amount || 0)));
    }
  }

  return `
    <div class="surface-card rounded-3xl border ${fs.has_overdue ? "border-red-500/55" : "border-amber-500/35"} bg-slate-900 p-4 space-y-3">
      <div class="flex items-center justify-between">
        <div>
          <p class="text-[10px] font-black uppercase tracking-wider text-amber-300">🍔 Food Floating Cash Wallet</p>
          <p class="text-xl font-black text-white">₹${Number(fs.balance || 0).toFixed(0)} <span class="text-xs font-semibold text-slate-400">/ ₹${Number(fs.limit || 500).toFixed(0)} limit</span></p>
        </div>
        ${fs.has_overdue ? `<span class="rounded-full bg-red-500/20 px-2.5 py-1 text-[10px] font-black text-red-300">OVERDUE (3d+)</span>` : `<span class="rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold text-emerald-300">Active</span>`}
      </div>
      <div class="h-2 w-full overflow-hidden rounded-full bg-slate-950">
        <div class="h-full rounded-full ${fs.has_overdue || pct >= 100 ? "bg-red-500" : "bg-amber-400"}" style="width:${pct}%"></div>
      </div>

      ${
        dueMerchants.length > 0
          ? `<div class="space-y-1.5 text-[11px]">${dueMerchants
              .map(
                (m) =>
                  `<div class="flex justify-between rounded-xl bg-slate-950 px-3 py-1.5"><span class="text-slate-200 font-semibold truncate">${esc(m.shop_name)}</span><span class="font-mono font-bold text-amber-300">Due ₹${Number(m.due_amount).toFixed(0)}</span></div>`
              )
              .join("")}</div>`
          : `<p class="text-[11px] text-slate-400">No pending COD food cash held.</p>`
      }

      <!-- Deposit Floating Cash via Razorpay right from this window -->
      <div class="rounded-2xl border border-emerald-500/30 bg-slate-950 p-3 space-y-2 text-xs">
        <p class="text-[11px] font-black text-emerald-300">💳 Deposit Floating Cash (Razorpay)</p>
        ${
          dueMerchants.length > 0
            ? `<select id="rf-dep-merc" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white">
                ${dueMerchants
                  .map(
                    (m) =>
                      `<option value="${esc(m.merchant_id)}"${
                        riderFoodState.depositMerchantId === m.merchant_id ? " selected" : ""
                      }>${esc(m.shop_name)} (Due ₹${Number(m.due_amount).toFixed(0)})</option>`
                  )
                  .join("")}
              </select>`
            : ""
        }
        <div class="flex gap-2">
          <input id="rf-dep-amt" type="number" min="1" value="${esc(riderFoodState.depositAmount)}" placeholder="Enter Amount (₹)" class="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-white"/>
          <button id="rf-dep-pay" type="button" ${riderFoodState.depositBusy ? "disabled" : ""} class="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 disabled:opacity-50">
            ${riderFoodState.depositBusy ? "Opening..." : "Pay via Razorpay"}
          </button>
        </div>
      </div>

      <!-- Inside COD Orders & Deposit History Container with Restaurant Name -->
      <div class="rounded-2xl border border-slate-800 bg-slate-950 p-3 space-y-2">
        <div class="flex items-center justify-between">
          <p class="text-[10px] font-black uppercase tracking-wider text-slate-300">📜 COD &amp; Floating Deposit History (${riderFoodState.ledgerRows.length})</p>
          <button id="rf-dep-ref" type="button" class="text-[10px] font-bold text-emerald-400">Refresh</button>
        </div>
        <div class="max-h-44 overflow-y-auto space-y-1.5 text-[11px]">
          ${
            riderFoodState.ledgerRows.length === 0
              ? `<p class="py-3 text-center text-slate-500">No COD food transactions yet.</p>`
              : riderFoodState.ledgerRows
                  .map((row) => {
                    const isAdd = row.entry_type === "cod_collected";
                    const mName = riderFoodState.merchantNames[row.merchant_id] || "Restaurant";
                    const lbl =
                      row.entry_type === "cod_collected"
                        ? "COD Order Held"
                        : row.entry_type === "delivery_auto_settle"
                        ? "Online Auto-Settle"
                        : row.entry_type === "overdue_delivery_deduct"
                        ? "3d Overdue Deduct"
                        : "Razorpay / Clear Deposit";
                    return `
                      <div class="flex items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-900 px-3 py-2">
                        <div class="min-w-0">
                          <p class="truncate font-bold text-white">${esc(mName)}</p>
                          <p class="truncate text-[10px] text-slate-400">${esc(lbl)}${row.utr_no ? ` · ${esc(row.utr_no)}` : ""} · ${new Date(row.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</p>
                        </div>
                        <span class="shrink-0 font-mono font-black ${isAdd ? "text-amber-300" : "text-emerald-400"}">${isAdd ? "+" : "-"}₹${Number(row.amount).toFixed(0)}</span>
                      </div>`;
                  })
                  .join("")
          }
        </div>
      </div>

      <p class="text-[10px] text-slate-500">3-day deadline rule: unpaid COD deducts automatically from future delivery fees; same-restaurant online orders auto-settle COD too.</p>
    </div>`;
}

export function renderRiderFoodSectionHtml(
  profile: any,
  gps: { lat: number; lng: number } | null
): string {
  const af = riderFoodState.active;
  if (af) {
    const isPicked = ["picked_up", "out_for_delivery", "reached_drop"].includes(af.status);
    const isDrop = af.status === "reached_drop";
    const isOnlinePaid = af.payment_mode === "online_paid";
    const gUrl = (la: number, ln: number) => `https://www.google.com/maps/dir/?api=1&destination=${la},${ln}`;
    return `
      <div class="surface-card rounded-3xl border border-rose-500/45 bg-slate-900 p-4 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <span class="rounded-full bg-rose-500/20 px-2.5 py-0.5 text-[10px] font-black uppercase text-rose-300">🍔 FOOD • ${esc(af.status.toUpperCase())}</span>
          <span class="font-mono text-lg font-black text-emerald-400">Earn ₹${Number(af.delivery_fee || 0) + Number(af.pickup_fee || 0)}</span>
        </div>
        <p class="text-xs font-bold text-white">#${esc(String(af.id).slice(0, 8))} • ${(af.items_json || []).map((i: any) => `${esc(i.name)} ×${esc(i.qty)}`).join(", ")}</p>
        <div class="rounded-2xl bg-slate-950 p-3 text-xs space-y-1">
          <p class="text-emerald-300">● <b>Pickup:</b> ${esc(af.pickup_address)}</p>
          <p class="text-white">● <b>Drop:</b> ${esc(af.drop_address)}</p>
        </div>
        <div class="grid grid-cols-2 gap-2 text-xs font-bold">
          <a href="${gUrl(af.pickup_lat, af.pickup_lng)}" class="rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2 text-center text-emerald-300">🧭 NAV Pickup</a>
          <a href="${gUrl(af.drop_lat, af.drop_lng)}" class="rounded-xl border border-sky-500/40 bg-sky-500/15 py-2 text-center text-sky-300">🧭 NAV Drop</a>
        </div>
        ${
          !isPicked
            ? `<div class="flex gap-2"><input id="inp-rf-potp" maxlength="4" value="${esc(riderFoodState.pickupOtp)}" placeholder="Pickup OTP" class="flex-1 rounded-xl border border-emerald-500/40 bg-slate-950 py-2 text-center font-mono text-sm font-black text-white"/><button id="btn-rf-pickup" type="button" class="rounded-xl bg-emerald-500 px-4 text-xs font-black text-slate-950">Food Collected</button></div>`
            : !isDrop
            ? `<button id="btn-rf-reachdrop" type="button" class="w-full rounded-xl bg-sky-400 py-3 text-sm font-black text-slate-950">📍 Reached Drop Location</button>`
            : isOnlinePaid
            ? `<div class="rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-3 text-center space-y-2"><p class="text-xs font-black text-emerald-300">✓ Already Online Paid — No Cash Collection</p><button id="btn-rf-complete-online" type="button" class="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950">Complete Delivery</button></div>`
            : `<div class="rounded-2xl border border-amber-500/40 bg-slate-950 p-3 text-center space-y-2.5">
                <p class="text-xs font-black text-amber-300">Collect ₹${esc(af.total_amount)} — Merchant QR (${esc(riderFoodState.activeMerchant?.shop_name || "Restaurant")})</p>
                ${riderFoodState.qrDataUrl ? `<div class="mx-auto inline-block rounded-2xl bg-white p-2"><img src="${riderFoodState.qrDataUrl}" class="h-44 w-44 rounded-lg"/></div>` : ""}
                <input id="inp-rf-utr" value="${esc(riderFoodState.doorstepUtr)}" placeholder="If paid via QR: enter UTR No" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"/>
                <label class="flex cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px]"><span class="truncate text-slate-300">${riderFoodState.doorstepProofFile ? `✓ ${esc(riderFoodState.doorstepProofFile.name)}` : "Payment Proof Photo (optional for QR)"}</span><span class="rounded-lg bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-amber-300">Browse</span><input id="inp-rf-proof" type="file" accept="image/*" class="hidden"/></label>
                <div class="grid grid-cols-2 gap-2">
                  <button id="btn-rf-complete-qr" type="button" class="rounded-xl bg-sky-400 py-2.5 text-xs font-black text-slate-950">QR Paid (UTR)</button>
                  <button id="btn-rf-complete-cash" type="button" class="rounded-xl bg-amber-400 py-2.5 text-xs font-black text-slate-950">Collected Cash</button>
                </div>
              </div>`
        }
      </div>`;
  }

  if (!profile?.is_online || profile?.mode_food === false) return "";
  const cLat = gps ? gps.lat : profile?.current_lat;
  const cLng = gps ? gps.lng : profile?.current_lng;
  const list = riderFoodState.incoming.filter((o) => {
    if (riderFoodState.rejectedIds.includes(o.id)) return false;
    if (cLat != null && cLng != null && o.pickup_lat && o.pickup_lng) {
      return hKm(cLat, cLng, Number(o.pickup_lat), Number(o.pickup_lng)) <= maxFoodWaveKm(o.marked_ready_at || o.created_at);
    }
    return true;
  });
  if (list.length === 0) return "";

  return `
    <div class="space-y-2.5">
      ${list
        .map((o) => {
          const pKm = cLat != null && cLng != null && o.pickup_lat && o.pickup_lng ? hKm(cLat, cLng, o.pickup_lat, o.pickup_lng) : 1;
          const pFee = Math.round(pKm * riderFoodState.settings.pickup_per_km);
          const dFee = Number(o.delivery_fee || Math.round(Number(o.distance_km || 1) * riderFoodState.settings.drop_per_km));
          const totalEarn = pFee + dFee;
          return `
            <div class="surface-card rounded-3xl border border-rose-500/45 bg-slate-900 p-4 space-y-2.5 shadow-xl">
              <div class="flex items-center justify-between gap-1.5">
                <span class="shrink-0 text-lg font-black text-emerald-400">₹${totalEarn}</span>
                <div class="flex min-w-0 items-center gap-1 whitespace-nowrap text-[9.5px] font-bold">
                  <span class="shrink-0 rounded-full border border-amber-400/50 bg-amber-400/20 px-2.5 py-0.5 font-black uppercase text-amber-300">🍔 FOOD</span>
                  <span class="shrink-0 rounded-full bg-sky-500/15 px-2 py-0.5 text-sky-300">P: ${pKm}km (₹${pFee})</span>
                  <span class="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-300">D: ${Number(o.distance_km || 0).toFixed(1)}km (₹${dFee})</span>
                </div>
              </div>
              <p class="text-xs font-semibold text-emerald-300">● ${esc(o.pickup_address)}</p>
              <p class="text-xs font-semibold text-red-300">● ${esc(o.drop_address)}</p>
              <div class="grid grid-cols-3 gap-2">
                <button data-rf-rej="${esc(o.id)}" type="button" class="rounded-xl border border-red-500/35 bg-red-500/10 py-2.5 text-xs font-bold text-red-300">Reject</button>
                <button data-rf-acc="${esc(o.id)}" type="button" class="col-span-2 rounded-xl bg-rose-500 py-2.5 text-xs font-black text-white">Accept Food Order</button>
              </div>
            </div>`;
        })
        .join("")}
    </div>`;
}

export function bindRiderFoodEvents(
  sb: SupabaseClient,
  profile: any,
  gps: { lat: number; lng: number } | null,
  toast: (m: string) => void,
  render: () => void,
  stopRing: () => void
) {
  document.getElementById("rf-dep-merc")?.addEventListener("change", (e) => {
    riderFoodState.depositMerchantId = (e.target as HTMLSelectElement).value;
    const f = riderFoodState.floatingSummary.by_merchant.find((m) => m.merchant_id === riderFoodState.depositMerchantId);
    if (f) riderFoodState.depositAmount = String(Math.ceil(Number(f.due_amount || 0)));
    render();
  });
  document.getElementById("rf-dep-amt")?.addEventListener("input", (e) => {
    riderFoodState.depositAmount = (e.target as HTMLInputElement).value;
  });
  document.getElementById("rf-dep-ref")?.addEventListener("click", () => {
    void refreshRiderFood(sb, profile).then(render);
  });
  document.getElementById("rf-dep-pay")?.addEventListener("click", async () => {
    const amt = Number(riderFoodState.depositAmount || 0);
    if (!Number.isFinite(amt) || amt < 1) {
      toast("Enter deposit amount (min ₹1).");
      return;
    }
    riderFoodState.depositBusy = true;
    render();
    try {
      const { data: sess } = await sb.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) throw new Error("Please sign in again.");
      const res = await fetch(`${RAZORPAY_API_BASE}/api/razorpay/create-payment-link`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          purpose: "food_floating_cash",
          amountInr: amt,
          merchantId: riderFoodState.depositMerchantId || undefined,
          returnTo: "",
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.shortUrl) throw new Error(j.error || "Could not create Razorpay link.");
      window.open(j.shortUrl, "_blank");
      toast("Complete payment in Razorpay browser window!");
    } catch (err: any) {
      toast(err?.message || "Razorpay error");
    } finally {
      riderFoodState.depositBusy = false;
      render();
    }
  });

  document.querySelectorAll<HTMLElement>("[data-rf-rej]").forEach((b) => {
    b.onclick = () => {
      stopRing();
      riderFoodState.rejectedIds.push(b.dataset.rfRej || "");
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-rf-acc]").forEach((b) => {
    b.onclick = async () => {
      stopRing();
      const oid = b.dataset.rfAcc || "";
      const target = riderFoodState.incoming.find((x) => x.id === oid);
      if (!target) return;
      const cLat = gps ? gps.lat : profile?.current_lat;
      const cLng = gps ? gps.lng : profile?.current_lng;
      const pKm = cLat != null && cLng != null && target.pickup_lat && target.pickup_lng ? hKm(cLat, cLng, target.pickup_lat, target.pickup_lng) : 0;
      const pFee = Math.round(pKm * riderFoodState.settings.pickup_per_km);
      const res = await sb
        .from("commerce_orders")
        .update({
          rider_id: profile.id,
          status: "assigned",
          pickup_distance_km: pKm,
          pickup_fee: pFee,
        })
        .eq("id", oid)
        .eq("status", "ready")
        .is("rider_id", null)
        .select("*")
        .maybeSingle();
      if (res.error) { toast(res.error.message); return; }
      if (!res.data) { toast("Food order already accepted by another rider."); render(); return; }
      await refreshRiderFood(sb, profile);
      toast("Hot Food Order Accepted!");
      render();
    };
  });
  document.getElementById("inp-rf-potp")?.addEventListener("input", (e) => {
    riderFoodState.pickupOtp = (e.target as HTMLInputElement).value;
  });
  document.getElementById("btn-rf-pickup")?.addEventListener("click", async () => {
    const af = riderFoodState.active;
    if (!af) return;
    if (riderFoodState.pickupOtp.trim() !== String(af.pickup_otp)) {
      toast("Invalid Pickup OTP!");
      return;
    }
    await sb.from("commerce_orders").update({ status: "picked_up", picked_up_at: new Date().toISOString() }).eq("id", af.id);
    riderFoodState.pickupOtp = "";
    await refreshRiderFood(sb, profile);
    toast("Food collected! Navigate to customer.");
    render();
  });
  document.getElementById("btn-rf-reachdrop")?.addEventListener("click", async () => {
    const af = riderFoodState.active;
    if (!af) return;
    await sb.from("commerce_orders").update({ status: "reached_drop", reached_drop_at: new Date().toISOString() }).eq("id", af.id);
    await refreshRiderFood(sb, profile);
    render();
  });
  document.getElementById("inp-rf-utr")?.addEventListener("input", (e) => {
    riderFoodState.doorstepUtr = (e.target as HTMLInputElement).value;
  });
  document.getElementById("inp-rf-proof")?.addEventListener("change", (e) => {
    riderFoodState.doorstepProofFile = (e.target as HTMLInputElement).files?.[0] || null;
    render();
  });

  const finishDelivery = async (mode: "online" | "qr" | "cash") => {
    const af = riderFoodState.active;
    if (!af || !profile) return;
    const totalFee = Number(af.delivery_fee || 0) + Number(af.pickup_fee || 0);
    if (mode === "qr" && !riderFoodState.doorstepUtr.trim()) {
      toast("Enter UTR number for QR payment.");
      return;
    }

    let dsProof: string | null = null;
    if (mode === "qr" && riderFoodState.doorstepProofFile) {
      const sp = `${profile.id}/doorstep-${Date.now()}.jpg`;
      const up = await sb.storage.from("payment-proofs").upload(sp, riderFoodState.doorstepProofFile, { upsert: true });
      if (!up.error) dsProof = sp;
    }

    const patch: Record<string, unknown> = {
      status: "delivered",
      delivered_at: new Date().toISOString(),
    };
    if (mode === "qr") {
      patch.doorstep_utr = riderFoodState.doorstepUtr.trim();
      if (dsProof) patch.doorstep_proof_path = dsProof;
      patch.delivery_fee_paid = false;
    } else if (mode === "cash") {
      const dueDate = new Date(Date.now() + (riderFoodState.settings.cod_deadline_days || 3) * 86400000).toISOString();
      patch.cash_collected_by_rider = Number(af.total_amount || 0);
      patch.delivery_fee_paid = true;
      patch.cod_due_at = dueDate;
      await sb.from("food_floating_cash_ledger").insert({
        order_id: af.id,
        merchant_id: af.merchant_id,
        rider_id: profile.id,
        entry_type: "cod_collected",
        amount: Number(af.total_amount || 0),
        due_at: dueDate,
        note: "COD food cash collected by rider",
      });
    } else {
      const heldForRest = riderFoodState.floatingSummary.by_merchant.find(
        (m) => m.merchant_id === af.merchant_id && Number(m.due_amount) > 0
      );
      if (heldForRest && totalFee > 0) {
        const settleAmt = Math.min(totalFee, Number(heldForRest.due_amount));
        patch.auto_settled_delivery_fee = settleAmt;
        patch.delivery_fee_paid = settleAmt >= totalFee;
        await sb.from("food_floating_cash_ledger").insert({
          order_id: af.id,
          merchant_id: af.merchant_id,
          rider_id: profile.id,
          entry_type: riderFoodState.floatingSummary.has_overdue ? "overdue_delivery_deduct" : "delivery_auto_settle",
          amount: settleAmt,
          note: "Auto-settled delivery fee against held COD",
        });
      }
    }

    await sb.from("commerce_orders").update(patch).eq("id", af.id);
    riderFoodState.doorstepUtr = "";
    riderFoodState.doorstepProofFile = null;
    await refreshRiderFood(sb, profile);
    toast("Food order delivered! 🎉");
    render();
  };

  document.getElementById("btn-rf-complete-online")?.addEventListener("click", () => void finishDelivery("online"));
  document.getElementById("btn-rf-complete-qr")?.addEventListener("click", () => void finishDelivery("qr"));
  document.getElementById("btn-rf-complete-cash")?.addEventListener("click", () => void finishDelivery("cash"));
}
