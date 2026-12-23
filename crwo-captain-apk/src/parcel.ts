import type { SupabaseClient } from "@supabase/supabase-js";
import QRCode from "qrcode";

export function maxParcelWaveKm(createdAt: string): number {
  const s = (Date.now() - new Date(createdAt).getTime()) / 1000;
  if (!Number.isFinite(s) || s < 15) return 3.0;
  if (s < 30) return 5.0;
  if (s < 45) return 10.0;
  if (s < 60) return 15.0;
  return 20.0;
}

export const riderParcelState = {
  incoming: [] as any[],
  active: null as any | null,
  msgs: [] as any[],
  rejectedIds: [] as string[],
  rungIds: new Set<string>(),
  pickupOtp: "",
  dropOtp: "",
  dropVerified: false,
  qrDataUrl: null as string | null,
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
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export function getActiveParcelOverlayId(): string | null {
  return document.getElementById("crwo-parcel-overlay")?.getAttribute("data-parcel-id") || null;
}

export function dismissParcelOverlay(): void {
  document.getElementById("crwo-parcel-overlay")?.remove();
}

export function showParcelOverlay(
  pc: any,
  pAway: number | null,
  sb: SupabaseClient,
  profile: any,
  toast: (m: string) => void,
  render: () => void,
  stopRing: () => void,
  source: "parcel_orders" | "rides" = "parcel_orders"
): void {
  dismissParcelOverlay();
  const wrap = document.createElement("div");
  wrap.id = "crwo-parcel-overlay";
  wrap.setAttribute("data-parcel-id", String(pc.id || ""));
  wrap.setAttribute("data-parcel-source", source);
  wrap.className = "fixed inset-0 z-[9990] flex items-end justify-center bg-slate-950/85 p-3 backdrop-blur-sm sm:items-center";
  wrap.innerHTML = `
    <div class="w-full max-w-md rounded-3xl border-2 border-amber-400 bg-slate-900 p-5 shadow-2xl shadow-amber-950/60 space-y-3">
      <div class="flex items-start justify-between gap-2">
        <div>
          <span class="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-3 py-1 text-[10px] font-black uppercase text-slate-950 animate-pulse">📦 NEW PARCEL ORDER</span>
          <p class="mt-1.5 text-xs font-bold uppercase text-amber-300">${esc(pc.vehicle_type)} • ₹0 Commission</p>
        </div>
        <p class="font-mono text-3xl font-black text-emerald-400">₹${esc(pc.fare_amount)}</p>
      </div>
      <div class="flex flex-wrap gap-1.5 text-[11px] font-bold">
        ${pAway !== null ? `<span class="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-sky-300">📍 Pickup: ${pAway} km away</span>` : ""}
        <span class="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-emerald-300">🏁 Total Trip: ${esc(pc.distance_km)} km</span>
      </div>
      <div class="rounded-2xl border border-slate-800 bg-slate-950 p-3 text-xs space-y-1.5">
        <p class="text-emerald-300">● <b>Pickup:</b> ${esc(pc.pickup_address)}</p>
        <p class="text-white font-semibold">● <b>Drop:</b> ${esc(pc.drop_address)}</p>
      </div>
      <div class="rounded-2xl border border-amber-500/35 bg-amber-950/30 px-3.5 py-2 text-xs text-amber-200">
        ${
          pc.goods_description
            ? `<b>Goods:</b> ${esc(pc.goods_description)} · Qty: ${esc(pc.goods_qty || 1)} · <b>${esc(pc.weight_kg ?? "—")} kg</b>`
            : `<b>Parcel Delivery</b> · Direct 0% Commission`
        }
      </div>
      <div class="grid grid-cols-3 gap-2 pt-1">
        <button id="ov-rp-rej" type="button" class="rounded-2xl border border-red-500/40 bg-red-500/15 py-3.5 text-xs font-black text-red-300">Reject</button>
        <button id="ov-rp-acc" type="button" class="col-span-2 rounded-2xl bg-amber-400 py-3.5 text-sm font-black text-slate-950">Accept Parcel</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  document.getElementById("ov-rp-rej")?.addEventListener("click", () => {
    stopRing();
    riderParcelState.rejectedIds.push(pc.id);
    dismissParcelOverlay();
    render();
  });
  document.getElementById("ov-rp-acc")?.addEventListener("click", async () => {
    stopRing();
    dismissParcelOverlay();
    if (source === "rides") {
      const res = await sb
        .from("rides")
        .update({ rider_id: profile.id, status: "accepted", accepted_at: new Date().toISOString() })
        .eq("id", pc.id)
        .eq("status", "searching")
        .select("*")
        .maybeSingle();
      if (res.error) { toast(res.error.message); return; }
      if (!res.data) { toast("Parcel already accepted by another owner."); render(); return; }
      toast("Parcel Ride Accepted!");
      window.dispatchEvent(new CustomEvent("crwo:parcel-ride-accepted", { detail: res.data }));
      render();
      return;
    }
    const res = await sb
      .from("parcel_orders")
      .update({ rider_id: profile.id, status: "accepted", accepted_at: new Date().toISOString() })
      .eq("id", pc.id)
      .eq("status", "searching")
      .select("*")
      .maybeSingle();
    if (res.error) { toast(res.error.message); return; }
    if (!res.data) { toast("Parcel already accepted by another owner."); render(); return; }
    riderParcelState.active = res.data;
    riderParcelState.dropVerified = false;
    riderParcelState.qrDataUrl = null;
    toast("Parcel Accepted!");
    render();
  });
}

export async function refreshRiderParcels(sb: SupabaseClient, profile: any) {
  if (!profile?.id) return;
  const act = await sb
    .from("parcel_orders")
    .select("*")
    .eq("rider_id", profile.id)
    .in("status", ["accepted", "arrived_pickup", "picked_up", "started", "reached_drop"])
    .limit(1)
    .maybeSingle();
  riderParcelState.active = act.data || null;
  if (act.data) {
    if (act.data.drop_otp_verified) {
      riderParcelState.dropVerified = true;
      if (!riderParcelState.qrDataUrl && profile.upi_id) {
        const uri = `upi://pay?pa=${encodeURIComponent(profile.upi_id)}&pn=${encodeURIComponent(profile.full_name || "Captain")}&am=${Number(act.data.fare_amount).toFixed(2)}&cu=INR&tn=CRWO+Parcel`;
        riderParcelState.qrDataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
      }
    }
    const ms = await sb.from("parcel_messages").select("*").eq("parcel_id", act.data.id).order("created_at", { ascending: true });
    riderParcelState.msgs = ms.data || [];
  } else {
    riderParcelState.dropVerified = false;
    riderParcelState.qrDataUrl = null;
  }

  const inc = await sb
    .from("parcel_orders")
    .select("*")
    .eq("status", "searching")
    .order("created_at", { ascending: false })
    .limit(20);
  riderParcelState.incoming = inc.data || [];
}

export function renderRiderParcelSectionHtml(
  profile: any,
  gps: { lat: number; lng: number } | null
): string {
  const ap = riderParcelState.active;
  if (ap) {
    const cLat = gps ? gps.lat : profile?.current_lat;
    const cLng = gps ? gps.lng : profile?.current_lng;
    const pAway = cLat != null && cLng != null ? hKm(cLat, cLng, ap.pickup_lat, ap.pickup_lng) : null;
    const isPickedUp = ap.status === "picked_up" || ap.status === "started" || ap.status === "reached_drop";
    const isReachedDrop = Boolean(ap.reached_drop_at) || ap.status === "reached_drop";
    const isDropVerified = Boolean(ap.drop_otp_verified) || riderParcelState.dropVerified;
    const gUrl = (la: number, ln: number) => `https://www.google.com/maps/dir/?api=1&destination=${la},${ln}`;
    return `
      <div class="surface-card rounded-3xl border border-amber-500/45 bg-slate-900 p-4 space-y-3">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-black uppercase text-amber-300">📦 ${isReachedDrop ? "REACHED DROP" : isPickedUp ? "ON PARCEL" : "ACCEPTED"} • ${esc((ap.vehicle_type || "").toUpperCase())}</span>
            <h3 class="mt-1 text-base font-black text-white">Parcel Delivery</h3>
            <div class="mt-1 flex flex-wrap gap-1.5">
              <span class="rounded-full border border-sky-500/35 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300">📍 Pickup: ${pAway !== null ? `${pAway} km away` : "Live GPS"}</span>
              <span class="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">🏁 Total Trip: ${esc(ap.distance_km)} km</span>
            </div>
          </div>
          <p class="font-mono text-2xl font-black text-emerald-400">₹${esc(ap.fare_amount)}</p>
        </div>

        <div class="rounded-2xl border border-slate-800 bg-slate-950 p-3 text-xs space-y-1.5">
          <p class="text-emerald-300">● <b>Pickup:</b> ${esc(ap.pickup_address)}</p>
          <p class="text-white font-semibold">● <b>Drop:</b> ${esc(ap.drop_address)}</p>
        </div>

        <div class="rounded-2xl border border-amber-500/30 bg-amber-950/20 p-3 text-xs">
          <p class="text-[10px] font-black uppercase text-amber-300 mb-1">📦 Parcel / Goods Details</p>
          <p class="font-bold text-white">${esc(ap.goods_description)} · Qty: ${esc(ap.goods_qty || 1)} · ${esc(ap.weight_kg)} kg</p>
        </div>

        <div class="grid grid-cols-2 gap-2 text-xs">
          <div class="rounded-xl border border-emerald-500/25 bg-slate-950 p-2.5">
            <p class="text-[10px] font-bold text-emerald-400">Pickup Details</p>
            <p class="font-bold text-white truncate">${esc(ap.pickup_name || "Sender")}</p>
            ${ap.pickup_phone ? `<a href="tel:${esc(ap.pickup_phone)}" class="mt-1.5 block rounded-lg bg-emerald-500/15 py-1 text-center text-[10px] font-bold text-emerald-300">📞 Call Sender</a>` : ""}
          </div>
          <div class="rounded-xl border border-sky-500/25 bg-slate-950 p-2.5">
            <p class="text-[10px] font-bold text-sky-400">Drop Details</p>
            <p class="font-bold text-white truncate">${esc(ap.drop_name || "Receiver")}</p>
            ${ap.drop_phone ? `<a href="tel:${esc(ap.drop_phone)}" class="mt-1.5 block rounded-lg bg-sky-500/15 py-1 text-center text-[10px] font-bold text-sky-300">📞 Call Receiver</a>` : ""}
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <a href="tel:112" class="rounded-xl border border-red-500/40 bg-red-500/15 py-2 text-center text-xs font-bold text-red-300">🚨 SOS 112</a>
          <a href="${gUrl(isPickedUp ? ap.drop_lat : ap.pickup_lat, isPickedUp ? ap.drop_lng : ap.pickup_lng)}" class="rounded-xl border border-sky-500/40 bg-sky-500/15 py-2 text-center text-xs font-bold text-sky-300">🧭 ${isPickedUp ? "Nav to Drop" : "Nav to Pickup"}</a>
        </div>

        ${!isPickedUp ? `
          <div class="space-y-2">
            ${ap.status === "accepted" ? `<button id="btn-rp-arrived" type="button" class="w-full rounded-xl bg-amber-500 py-2.5 text-xs font-black text-slate-950">📍 Reached Pickup Location</button>` : ""}
            <div class="flex gap-2">
              <input id="inp-rp-potp" maxlength="4" value="${esc(riderParcelState.pickupOtp)}" placeholder="Pickup OTP" class="flex-1 rounded-xl border border-emerald-500/40 bg-slate-950 py-2.5 text-center font-mono text-base font-black text-white"/>
              <button id="btn-rp-start" type="button" class="rounded-xl bg-emerald-500 px-5 text-xs font-black text-slate-950">Start</button>
            </div>
            <button id="btn-rp-cancel" type="button" class="w-full rounded-xl border border-red-500/35 bg-red-500/10 py-2 text-xs font-bold text-red-300">Cancel Parcel</button>
          </div>` : !isReachedDrop ? `
          <button id="btn-rp-reachdrop" type="button" class="w-full rounded-xl bg-sky-400 py-3.5 text-sm font-black text-slate-950">📍 Reached Drop Location (Unlock Drop OTP)</button>` : !isDropVerified ? `
          <div class="rounded-2xl border border-sky-500/40 bg-sky-950/30 p-3 space-y-2">
            <p class="text-[11px] font-bold text-sky-300">Receiver (${esc(ap.drop_name || "Drop")}) se 4-digit Drop OTP lekar dalein:</p>
            <div class="flex gap-2">
              <input id="inp-rp-dotp" maxlength="4" value="${esc(riderParcelState.dropOtp)}" placeholder="Drop OTP" class="flex-1 rounded-xl border border-sky-400/50 bg-slate-950 py-2.5 text-center font-mono text-base font-black text-white"/>
              <button id="btn-rp-verifydrop" type="button" class="rounded-xl bg-sky-400 px-5 text-xs font-black text-slate-950">Verify</button>
            </div>
          </div>` : `
          <div class="rounded-2xl border border-emerald-500/40 bg-slate-950 p-4 space-y-3 text-center">
            <p class="text-xs font-black uppercase text-emerald-400">Drop OTP Verified ✓ · Collect ₹${esc(ap.fare_amount)}</p>
            ${riderParcelState.qrDataUrl ? `<div class="mx-auto inline-block rounded-2xl bg-white p-2.5"><img src="${riderParcelState.qrDataUrl}" class="h-44 w-44 rounded-lg"/></div>` : ""}
            <button id="btn-rp-deliver" type="button" class="w-full rounded-xl bg-emerald-500 py-3.5 text-sm font-black text-slate-950">✅ Payment Received / Mark Delivered</button>
          </div>`}

        <div class="rounded-2xl border border-slate-800 bg-slate-950 p-3 space-y-2">
          <p class="text-[11px] font-bold text-emerald-400">💬 In-App Privacy Chat</p>
          <div class="max-h-28 overflow-y-auto space-y-1">
            ${riderParcelState.msgs.length === 0 ? `<p class="text-center text-[10px] text-slate-500">Message sender here.</p>` : riderParcelState.msgs.map((m) => {
              const mine = m.sender_id === profile?.id;
              return `<div class="flex ${mine ? "justify-end" : "justify-start"}"><span class="rounded-xl px-2.5 py-1 text-[11px] ${mine ? "bg-emerald-500 text-slate-950 font-semibold" : "bg-slate-800 text-white"}">${esc(m.message)}</span></div>`;
            }).join("")}
          </div>
          <form id="rp-chat-form" class="flex gap-1.5"><input id="rp-chat-inp" placeholder="Message..." class="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"/><button type="submit" class="rounded-xl bg-emerald-500 px-3.5 text-xs font-black text-slate-950">Send</button></form>
        </div>
      </div>`;
  }

  if (!profile?.is_online || profile?.mode_parcel === false) return "";
  const cLat = gps ? gps.lat : profile?.current_lat;
  const cLng = gps ? gps.lng : profile?.current_lng;
  if (cLat == null || cLng == null) return "";

  const list = riderParcelState.incoming
    .filter((pc) => !riderParcelState.rejectedIds.includes(pc.id))
    .map((pc) => ({ pc, pAway: hKm(cLat, cLng, pc.pickup_lat, pc.pickup_lng), wKm: maxParcelWaveKm(pc.created_at) }))
    .filter((it) => it.pAway <= it.wKm)
    .sort((a, b) => a.pAway - b.pAway);

  if (list.length === 0) return "";
  return `
    <div class="space-y-2.5">
      <p class="text-xs font-black uppercase tracking-wider text-amber-300">📦 Incoming Parcel Orders (≤ 20 km Wave · ${list.length})</p>
      ${list
        .map(
          ({ pc, pAway, wKm }) => `
        <div class="surface-card rounded-2xl border border-amber-500/45 bg-slate-900 p-4 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap gap-1.5">
              <span class="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-black uppercase text-amber-300">📦 PARCEL • ${esc(pc.vehicle_type)}</span>
              <span class="rounded-full border border-sky-500/30 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300">📍 Pickup: ${pAway} km away</span>
              <span class="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">🏁 Total: ${esc(pc.distance_km)} km</span>
              <span class="rounded-full border border-purple-500/30 bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold text-purple-300">Wave ≤${wKm} km</span>
            </div>
            <span class="font-mono text-xl font-black text-emerald-400">₹${esc(pc.fare_amount)}</span>
          </div>
          <p class="text-xs text-slate-300">● <b>Pickup:</b> ${esc(pc.pickup_address)}</p>
          <p class="text-xs font-semibold text-white">● <b>Drop:</b> ${esc(pc.drop_address)}</p>
          <p class="rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-[11px] text-amber-200">Goods: <b>${esc(pc.goods_description)}</b> · Qty: ${esc(pc.goods_qty || 1)} · ${esc(pc.weight_kg)} kg</p>
          <div class="grid grid-cols-3 gap-2">
            <button data-rp-rej="${esc(pc.id)}" type="button" class="rounded-xl border border-red-500/35 bg-red-500/10 py-2.5 text-xs font-bold text-red-300">Reject</button>
            <button data-rp-acc="${esc(pc.id)}" type="button" class="col-span-2 rounded-xl bg-amber-400 py-2.5 text-xs font-black text-slate-950">Accept Parcel</button>
          </div>
        </div>`
        )
        .join("")}
    </div>`;
}

export function bindRiderParcelEvents(
  sb: SupabaseClient,
  profile: any,
  toast: (m: string) => void,
  render: () => void,
  stopRing: () => void
) {
  document.querySelectorAll<HTMLElement>("[data-rp-rej]").forEach((b) => {
    b.onclick = () => {
      stopRing();
      riderParcelState.rejectedIds.push(b.dataset.rpRej || "");
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-rp-acc]").forEach((b) => {
    b.onclick = async () => {
      stopRing();
      const pid = b.dataset.rpAcc || "";
      const res = await sb
        .from("parcel_orders")
        .update({ rider_id: profile.id, status: "accepted", accepted_at: new Date().toISOString() })
        .eq("id", pid)
        .eq("status", "searching")
        .select("*")
        .maybeSingle();
      if (res.error) { toast(res.error.message); return; }
      if (!res.data) { toast("Parcel already accepted by another owner."); render(); return; }
      dismissParcelOverlay();
      riderParcelState.active = res.data;
      riderParcelState.dropVerified = false;
      riderParcelState.qrDataUrl = null;
      toast("Parcel Accepted!");
      render();
    };
  });
  document.getElementById("btn-rp-arrived")?.addEventListener("click", async () => {
    if (!riderParcelState.active) return;
    const res = await sb.from("parcel_orders").update({ status: "arrived_pickup" }).eq("id", riderParcelState.active.id).select("*").single();
    if (res.data) { riderParcelState.active = res.data; toast("Marked Reached Pickup!"); render(); }
  });
  document.getElementById("inp-rp-potp")?.addEventListener("input", (e) => {
    riderParcelState.pickupOtp = (e.target as HTMLInputElement).value;
  });
  document.getElementById("btn-rp-start")?.addEventListener("click", async () => {
    if (!riderParcelState.active) return;
    if (riderParcelState.pickupOtp.trim() !== String(riderParcelState.active.pickup_otp)) { toast("Invalid Pickup OTP!"); return; }
    const res = await sb.from("parcel_orders").update({ status: "picked_up", started_at: new Date().toISOString() }).eq("id", riderParcelState.active.id).select("*").single();
    if (res.data) { riderParcelState.active = res.data; riderParcelState.pickupOtp = ""; toast("Parcel Started!"); render(); }
  });
  document.getElementById("btn-rp-reachdrop")?.addEventListener("click", async () => {
    if (!riderParcelState.active) return;
    const res = await sb.from("parcel_orders").update({ reached_drop_at: new Date().toISOString() }).eq("id", riderParcelState.active.id).select("*").single();
    if (res.data) { riderParcelState.active = res.data; toast("Reached Drop! Drop OTP unlocked on Customer screen."); render(); }
  });
  document.getElementById("inp-rp-dotp")?.addEventListener("input", (e) => {
    riderParcelState.dropOtp = (e.target as HTMLInputElement).value;
  });
  document.getElementById("btn-rp-verifydrop")?.addEventListener("click", async () => {
    const ap = riderParcelState.active;
    if (!ap) return;
    if (riderParcelState.dropOtp.trim() !== String(ap.drop_otp)) { toast("Invalid Drop OTP!"); return; }
    riderParcelState.dropVerified = true;
    riderParcelState.dropOtp = "";
    if (profile?.upi_id) {
      const uri = `upi://pay?pa=${encodeURIComponent(profile.upi_id)}&pn=${encodeURIComponent(profile.full_name || "Captain")}&am=${Number(ap.fare_amount).toFixed(2)}&cu=INR&tn=CRWO+Parcel`;
      riderParcelState.qrDataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
    }
    const res = await sb.from("parcel_orders").update({ drop_otp_verified: true }).eq("id", ap.id).select("*").single();
    if (res.data) riderParcelState.active = res.data;
    toast("Drop OTP Verified! Payment QR unlocked.");
    render();
  });
  document.getElementById("btn-rp-deliver")?.addEventListener("click", async () => {
    const ap = riderParcelState.active;
    if (!ap) return;
    const res = await sb.from("parcel_orders").update({ status: "delivered", delivered_at: new Date().toISOString() }).eq("id", ap.id);
    if (res.error) { toast(res.error.message); return; }
    riderParcelState.active = null;
    riderParcelState.dropVerified = false;
    riderParcelState.qrDataUrl = null;
    toast(`Parcel Delivered! ₹${ap.fare_amount} earned 🎉`);
    render();
  });
  document.getElementById("btn-rp-cancel")?.addEventListener("click", () => {
    const ap = riderParcelState.active;
    if (!ap) return;
    const modal = document.getElementById("modal");
    const presets = [
      "Customer not reachable",
      "Vehicle / Tyre issue",
      "Pickup too far",
      "Wrong pickup / drop pin",
      "Personal emergency",
    ];
    const runCancel = async (reason: string) => {
      riderParcelState.active = null;
      dismissParcelOverlay();
      toast("Parcel cancelled: " + reason);
      render();
      await sb.from("parcel_orders").update({ status: "cancelled", cancel_reason: reason, cancelled_by: "rider" }).eq("id", ap.id);
    };
    if (!modal) {
      toast("Cancel modal unavailable");
      return;
    }
    modal.classList.remove("hidden");
    modal.innerHTML = `
      <div class="w-full max-w-sm rounded-3xl border border-red-500/35 bg-slate-900 p-5 shadow-2xl space-y-3">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="text-sm font-black text-white">Cancel Parcel Reason</h3>
            <p class="text-[11px] text-slate-400">Select a reason to cancel instantly</p>
          </div>
          <button id="pcm-close" type="button" class="text-xs font-bold text-slate-400">Close</button>
        </div>
        <div class="space-y-1.5">
          ${presets
            .map(
              (rs, i) => `
            <label class="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs text-slate-200">
              <input type="radio" name="crwo_rp_rs" value="${esc(rs)}" ${i === 0 ? "checked" : ""} class="accent-red-500" />
              <span>${esc(rs)}</span>
            </label>`
            )
            .join("")}
        </div>
        <input id="pcm-other" placeholder="Other reason (optional)..." class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
        <div class="flex gap-2 pt-1">
          <button id="pcm-back" type="button" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-300">Keep Parcel</button>
          <button id="pcm-ok" type="button" class="flex-1 rounded-xl bg-red-500 py-2.5 text-xs font-black text-white">Confirm Cancel</button>
        </div>
      </div>
    `;
    const closeModal = () => {
      modal.classList.add("hidden");
      modal.innerHTML = "";
    };
    document.getElementById("pcm-close")?.addEventListener("click", closeModal);
    document.getElementById("pcm-back")?.addEventListener("click", closeModal);
    document.getElementById("pcm-ok")?.addEventListener("click", () => {
      const sel = modal.querySelector<HTMLInputElement>('input[name="crwo_rp_rs"]:checked');
      const oth = ((document.getElementById("pcm-other") as HTMLInputElement | null)?.value || "").trim();
      const reason = oth || sel?.value || "Cancelled by rider";
      closeModal();
      void runCancel(reason);
    });
  });
  document.getElementById("rp-chat-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = document.getElementById("rp-chat-inp") as HTMLInputElement | null;
    const txt = inp?.value.trim() || "";
    if (!txt || !riderParcelState.active || !profile) return;
    if (inp) inp.value = "";
    const r = await sb.from("parcel_messages").insert({ parcel_id: riderParcelState.active.id, sender_id: profile.id, message: txt }).select("*").single();
    if (r.data) { riderParcelState.msgs.push(r.data); render(); }
  });
}
