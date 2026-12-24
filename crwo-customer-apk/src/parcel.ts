import type { SupabaseClient } from "@supabase/supabase-js";
import {
  bindCustomerProofEvents,
  renderCustomerProofPaySectionHtml,
} from "./paymentProof";

export type ParcelVehicle = "bike" | "auto" | "cab" | "van" | "truck" | "hyva" | "container";

export interface ParcelRateCard {
  vehicle_type: ParcelVehicle;
  base_fare: number;
  per_km_rate: number;
  per_kg_rate: number;
  min_fare: number;
}

export const DEFAULT_PARCEL_RATES: Record<ParcelVehicle, ParcelRateCard> = {
  bike: { vehicle_type: "bike", base_fare: 20, per_km_rate: 8, per_kg_rate: 2, min_fare: 30 },
  auto: { vehicle_type: "auto", base_fare: 35, per_km_rate: 12, per_kg_rate: 3, min_fare: 50 },
  cab: { vehicle_type: "cab", base_fare: 60, per_km_rate: 16, per_kg_rate: 4, min_fare: 80 },
  van: { vehicle_type: "van", base_fare: 120, per_km_rate: 22, per_kg_rate: 5, min_fare: 150 },
  truck: { vehicle_type: "truck", base_fare: 350, per_km_rate: 35, per_kg_rate: 6, min_fare: 500 },
  hyva: { vehicle_type: "hyva", base_fare: 800, per_km_rate: 55, per_kg_rate: 8, min_fare: 1200 },
  container: { vehicle_type: "container", base_fare: 1500, per_km_rate: 75, per_kg_rate: 10, min_fare: 2500 },
};

export const PARCEL_VEHICLES: { id: ParcelVehicle; label: string; em: string }[] = [
  { id: "bike", label: "Bike", em: "🏍️" },
  { id: "auto", label: "Auto", em: "🛺" },
  { id: "cab", label: "Cab", em: "🚗" },
  { id: "van", label: "Van", em: "🚐" },
  { id: "truck", label: "Truck", em: "🚚" },
  { id: "hyva", label: "Hyva", em: "🚛" },
  { id: "container", label: "Container", em: "🚢" },
];

export const parcelState = {
  mode: "ride" as "ride" | "parcel",
  vehicle: "bike" as ParcelVehicle,
  rates: { ...DEFAULT_PARCEL_RATES } as Record<ParcelVehicle, ParcelRateCard>,
  dropName: "",
  dropPhone: "",
  goodsDescription: "",
  goodsQty: 1,
  weightKg: 1,
  activeParcel: null as any | null,
  owner: null as any | null,
  msgs: [] as any[],
  busy: false,
  pollTimer: null as number | null,
};

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c)
  );
}

export function calcParcelFare(km: number, veh: ParcelVehicle, weightKg: number): number {
  const c = parcelState.rates[veh] || DEFAULT_PARCEL_RATES.bike;
  return Math.max(
    Number(c.min_fare || 0),
    Math.round(Number(c.base_fare || 0) + km * Number(c.per_km_rate || 0) + Math.max(0, weightKg) * Number(c.per_kg_rate || 0))
  );
}

export async function loadParcelRates(sb: SupabaseClient) {
  const res = await sb.from("parcel_rate_cards").select("*");
  if (res.data) {
    for (const r of res.data as ParcelRateCard[]) {
      if (r.vehicle_type) parcelState.rates[r.vehicle_type] = r;
    }
  }
}

export async function loadActiveParcelCustomer(sb: SupabaseClient, customerId: string) {
  const res = await sb
    .from("parcel_orders")
    .select("*")
    .eq("customer_id", customerId)
    .in("status", ["searching", "accepted", "arrived_pickup", "picked_up", "started", "reached_drop"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  parcelState.activeParcel = res.data || null;
  if (res.data) {
    parcelState.mode = "parcel";
    if (res.data.rider_id) {
      const ow = await sb.from("profiles").select("*").eq("id", res.data.rider_id).maybeSingle();
      parcelState.owner = ow.data || null;
      const ms = await sb.from("parcel_messages").select("*").eq("parcel_id", res.data.id).order("created_at", { ascending: true });
      parcelState.msgs = ms.data || [];
    }
  }
}

export function startCustomerParcelPoll(sb: SupabaseClient, customerId: string, onRender: () => void) {
  if (parcelState.pollTimer) window.clearInterval(parcelState.pollTimer);
  parcelState.pollTimer = window.setInterval(async () => {
    if (!parcelState.activeParcel) return;
    const prev = parcelState.activeParcel;
    await loadActiveParcelCustomer(sb, customerId);
    const cur = parcelState.activeParcel;
    if (
      !cur ||
      cur.status !== prev.status ||
      cur.rider_id !== prev.rider_id ||
      cur.reached_drop_at !== prev.reached_drop_at ||
      Boolean(cur.drop_otp_verified) !== Boolean(prev.drop_otp_verified) ||
      cur.payment_mode !== prev.payment_mode ||
      cur.payment_utr !== prev.payment_utr ||
      cur.payment_proof_path !== prev.payment_proof_path ||
      Boolean(cur.payment_verified_by_rider) !== Boolean(prev.payment_verified_by_rider)
    ) {
      onRender();
    }
  }, 2500);
}

export function renderServiceSwitchHtml(): string {
  return `
    <div class="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-800 bg-slate-950 p-1">
      <button type="button" data-p-mode="ride" class="rounded-xl py-2.5 text-xs font-black transition ${
        parcelState.mode === "ride" ? "bg-emerald-500 text-slate-950 shadow" : "text-slate-400"
      }">🚗 Ride</button>
      <button type="button" data-p-mode="parcel" class="rounded-xl py-2.5 text-xs font-black transition ${
        parcelState.mode === "parcel" ? "bg-amber-400 text-slate-950 shadow" : "text-slate-400"
      }">📦 Parcel</button>
    </div>
  `;
}

export function isParcelFormValid(hasRoute: boolean): boolean {
  return Boolean(
    hasRoute &&
      parcelState.dropName.trim() &&
      parcelState.dropPhone.trim().length >= 8 &&
      parcelState.goodsDescription.trim() &&
      parcelState.goodsQty >= 1 &&
      parcelState.weightKg > 0
  );
}

export function renderParcelFormSectionHtml(km: number | null): string {
  return `
    <div class="surface-card rounded-3xl border border-amber-500/35 bg-slate-900 p-4 space-y-2.5">
      <p class="text-[11px] font-black uppercase tracking-wider text-amber-300">📦 Drop Customer &amp; Goods Details (Mandatory)</p>
      <div class="grid grid-cols-2 gap-2">
        <input id="apk-p-dname" value="${esc(parcelState.dropName)}" placeholder="Receiver Name *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"/>
        <input id="apk-p-dphone" type="tel" value="${esc(parcelState.dropPhone)}" placeholder="Receiver Phone *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"/>
      </div>
      <input id="apk-p-gdesc" value="${esc(parcelState.goodsDescription)}" placeholder="Goods Description (e.g. 20kg rice bag) *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"/>
      <div class="grid grid-cols-2 gap-2">
        <label class="text-[10px] text-slate-400">Qty *<input id="apk-p-gqty" type="number" min="1" value="${esc(parcelState.goodsQty)}" class="mt-0.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"/></label>
        <label class="text-[10px] text-slate-400">Weight (kg) *<input id="apk-p-wt" type="number" min="0.5" step="0.5" value="${esc(parcelState.weightKg)}" class="mt-0.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"/></label>
      </div>
    </div>
    <div class="space-y-2">
      ${PARCEL_VEHICLES.map((v) => {
        const c = parcelState.rates[v.id] || DEFAULT_PARCEL_RATES.bike;
        const act = parcelState.vehicle === v.id;
        const price = km !== null ? calcParcelFare(km, v.id, parcelState.weightKg) : null;
        return `
          <button type="button" data-p-veh="${v.id}" class="surface-card flex w-full items-center justify-between rounded-2xl border p-3.5 text-left ${
            act ? "border-amber-400 bg-amber-500/15" : "border-slate-800 bg-slate-900"
          }">
            <div class="flex items-center gap-3">
              <span class="text-xl">${v.em}</span>
              <div>
                <p class="text-xs font-black text-white">${v.label} <span class="ml-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[9px] font-bold text-emerald-400">₹0 Comm.</span></p>
                <p class="text-[10px] text-slate-400">₹${c.base_fare} + ₹${c.per_km_rate}/km + ₹${c.per_kg_rate}/kg (Min ₹${c.min_fare})</p>
              </div>
            </div>
            <p class="text-base font-black text-amber-300">${price !== null ? `₹${price}` : `Min ₹${c.min_fare}`}</p>
          </button>`;
      }).join("")}
    </div>
    <button id="btn-apk-book-parcel" type="button" ${isParcelFormValid(km !== null) && !parcelState.busy ? "" : "disabled"} class="w-full rounded-2xl bg-amber-400 py-4 text-sm font-black text-slate-950 disabled:opacity-40">
      ${parcelState.busy ? "Booking Parcel..." : km !== null ? `Book Parcel (${parcelState.vehicle.toUpperCase()}) · ₹${calcParcelFare(km, parcelState.vehicle, parcelState.weightKg)}` : "Fill Pickup, Drop & Mandatory Parcel Details"}
    </button>
  `;
}

function renderChatMsg(raw: unknown): string {
  const text = String(raw ?? "");
  const rx = /https?:\/\/[^\s<>"')\]]*(?:google\.[a-z.]+\/maps|maps\.google\.|maps\.app\.goo\.gl|goo\.gl\/maps|share\.google)[^\s<>"')\]]*/gi;
  const m = text.match(rx);
  if (!m) return esc(text);
  const url = m[0].replace(/[.,;!?]+$/, "");
  const cleanText = text.replace(url, "").trim();
  return `${cleanText ? `<span class="block">${esc(cleanText)}</span>` : ""}<a href="${esc(url)}" target="_blank" rel="noopener" class="mt-1 inline-flex items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1 text-[10px] font-black text-slate-950 no-underline">🧭 Open in Google Maps</a>`;
}

export function renderActiveParcelCustomerHtml(profileId: string): string {
  const p = parcelState.activeParcel;
  if (!p) return "";
  const own = parcelState.owner;
  const isPickedUp = p.status === "picked_up" || p.status === "started" || p.status === "reached_drop" || p.status === "delivered";
  const isReachedDrop = Boolean(p.reached_drop_at) || p.status === "reached_drop" || p.status === "delivered";
  const isDelivered = p.status === "delivered";
  const stepIdx = isDelivered ? 4 : isReachedDrop ? 3 : isPickedUp ? 2 : p.status === "accepted" || p.status === "arrived_pickup" ? 1 : 0;
  const steps = ["Searching", "Accepted", "Picked Up", "At Drop", "Delivered"];
  const canCancel = !isPickedUp && !isDelivered && p.status !== "cancelled";
  return `
    <div class="mx-auto w-full max-w-md px-3 pb-24 pt-3 space-y-3">
      <div class="surface-card rounded-3xl border border-amber-500/40 bg-slate-900 p-4 space-y-3">
        <div class="flex items-start justify-between">
          <div>
            <span class="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-black uppercase text-amber-300">📦 PARCEL • ${esc(isReachedDrop && !isDelivered ? "REACHED DROP" : String(p.status).replace("_", " "))}</span>
            <h2 class="mt-1.5 text-base font-black text-white">${isDelivered ? "Parcel Delivered Receipt" : "Parcel Live Tracking"}</h2>
          </div>
          <div class="text-right">
            <p class="font-mono text-2xl font-black text-emerald-400">₹${esc(p.fare_amount)}</p>
            <a href="tel:112" class="text-[10px] font-bold text-red-400">🚨 SOS 112</a>
          </div>
        </div>
        ${!isPickedUp && !isDelivered ? `
          <div class="flex items-center justify-between rounded-2xl border border-emerald-500/35 bg-emerald-950/30 px-3.5 py-2.5">
            <div><p class="text-[10px] font-bold uppercase text-emerald-300">Start / Pickup OTP</p><p class="text-[9px] text-slate-400">Share with rider at pickup</p></div>
            <p class="font-mono text-2xl font-black tracking-[0.2em] text-emerald-400">${esc(p.pickup_otp)}</p>
          </div>` : ""}
        ${isReachedDrop && !isDelivered ? `
          <div class="flex items-center justify-between rounded-2xl border border-sky-400/50 bg-sky-950/40 px-3.5 py-2.5">
            <div><p class="text-[10px] font-bold uppercase text-sky-300">Drop OTP (UNLOCKED)</p><p class="text-[9px] text-sky-100/80">Share after checking parcel</p></div>
            <p class="font-mono text-2xl font-black tracking-[0.2em] text-sky-300">${esc(p.drop_otp)}</p>
          </div>` : !isDelivered ? `
          <div class="flex items-center justify-between rounded-2xl border border-slate-700 bg-slate-950 px-3.5 py-2.5">
            <div><p class="text-[10px] font-bold uppercase text-slate-300">🔒 Drop OTP (Locked)</p><p class="text-[9px] text-slate-400">Unlocks when rider reaches drop</p></div>
            <span class="rounded-lg bg-slate-800 px-2.5 py-1 font-mono text-xs text-slate-400">••••</span>
          </div>` : ""}
        <div class="grid grid-cols-5 gap-1">
          ${steps.map((s, i) => `<div class="text-center"><div class="h-1.5 rounded-full ${i <= stepIdx ? "bg-amber-400" : "bg-slate-800"}"></div><p class="mt-1 text-[8px] uppercase ${i <= stepIdx ? "text-amber-300 font-bold" : "text-slate-500"}">${s}</p></div>`).join("")}
        </div>
      </div>

      <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-3.5 text-xs space-y-2">
        <p class="text-[10px] font-black uppercase text-amber-300">📦 Parcel / Goods Details</p>
        <p class="font-bold text-white">${esc(p.goods_description)} · Qty: ${esc(p.goods_qty || 1)} · ${esc(p.weight_kg)} kg</p>
        <p class="text-slate-300">● <b>Pickup:</b> ${esc(p.pickup_address)}</p>
        <p class="text-white">● <b>Drop (${esc(p.drop_name || "Receiver")}):</b> ${esc(p.drop_address)} · <span class="font-mono text-sky-300">${esc(p.drop_phone)}</span></p>
      </div>

      ${own ? `
        <div class="surface-card rounded-2xl border border-emerald-500/30 bg-slate-900 p-3.5 space-y-2">
          <div class="flex items-center gap-3">
            ${own.avatar_url ? `<img src="${esc(own.avatar_url)}" alt="${esc(own.full_name)}" class="h-12 w-12 rounded-2xl border border-emerald-500/40 object-cover bg-slate-950"/>` : `<div class="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/15 text-xl">🛵</div>`}
            <div><p class="text-[10px] font-bold uppercase text-emerald-400">Vehicle Owner</p><h3 class="text-sm font-black text-white">${esc(own.full_name)} · ${esc((p.vehicle_type || "").toUpperCase())}</h3><p class="text-[11px] text-slate-400">${esc(own.vehicle_number || "")}</p></div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            ${own.phone ? `<a href="tel:${esc(own.phone)}" class="rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2 text-center text-xs font-bold text-emerald-400">📞 Call Rider</a>` : ""}
            ${own.upi_id ? `<button id="btn-ap-copyupi" data-upi="${esc(own.upi_id)}" type="button" class="rounded-xl border border-slate-700 bg-slate-950 py-2 text-xs font-semibold text-white">Copy UPI</button>` : ""}
          </div>
          ${renderCustomerProofPaySectionHtml({
            table: "parcel_orders",
            row: p,
            owner: own,
            origFare: Number(p.fare_amount || 0),
            allowPay: !isDelivered && p.status !== "cancelled",
          })}
        </div>
        ${!isDelivered ? `
          <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-3 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <p class="text-[11px] font-bold text-emerald-400">💬 In-App Privacy Chat</p>
              <button id="btn-apk-pshare-loc" type="button" class="whitespace-nowrap rounded-lg border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-black text-sky-300">📍 Share Location</button>
            </div>
            <div class="max-h-32 overflow-y-auto space-y-1 rounded-xl bg-slate-950 p-2">
              ${parcelState.msgs.length === 0 ? `<p class="text-center text-[10px] text-slate-500">Send parcel landmark here.</p>` : parcelState.msgs.map((m) => {
                const mine = m.sender_id === profileId;
                return `<div class="flex ${mine ? "justify-end" : "justify-start"}"><span class="max-w-[85%] break-words rounded-xl px-2.5 py-1 text-[11px] ${mine ? "bg-emerald-500 text-slate-950 font-semibold" : "bg-slate-800 text-white"}">${renderChatMsg(m.message)}</span></div>`;
              }).join("")}
            </div>
            <form id="apk-pchat-form" class="flex gap-1.5"><input id="apk-pchat-inp" placeholder="Message..." class="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"/><button type="submit" class="rounded-xl bg-emerald-500 px-3.5 text-xs font-black text-slate-950">Send</button></form>
          </div>` : ""}` : ""}

      ${isDelivered ? `<button id="btn-apk-pnew" type="button" class="w-full rounded-2xl bg-emerald-500 py-3.5 text-sm font-black text-slate-950">Book Another Parcel</button>` : canCancel ? `<button id="btn-apk-pcancel" type="button" class="w-full rounded-2xl border border-red-500/35 bg-red-500/10 py-3 text-xs font-bold text-red-400">Cancel Parcel</button>` : ""}
    </div>
  `;
}

export function bindCustomerParcelEvents(
  sb: SupabaseClient,
  profile: any,
  pickup: any,
  drop: any,
  routeInfo: any,
  toast: (m: string) => void,
  render: () => void
) {
  document.querySelectorAll<HTMLElement>("[data-p-mode]").forEach((b) => {
    b.onclick = () => {
      parcelState.mode = (b.dataset.pMode as "ride" | "parcel") || "ride";
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-p-veh]").forEach((b) => {
    b.onclick = () => {
      parcelState.vehicle = (b.dataset.pVeh as ParcelVehicle) || "bike";
      render();
    };
  });
  const syncBtn = () => {
    const bb = document.getElementById("btn-apk-book-parcel") as HTMLButtonElement | null;
    if (bb) bb.disabled = !isParcelFormValid(Boolean(pickup && drop && routeInfo)) || parcelState.busy;
  };
  const bindInp = (id: string, fn: (v: string) => void) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.oninput = () => { fn(el.value); syncBtn(); };
  };
  bindInp("apk-p-dname", (v) => (parcelState.dropName = v));
  bindInp("apk-p-dphone", (v) => (parcelState.dropPhone = v));
  bindInp("apk-p-gdesc", (v) => (parcelState.goodsDescription = v));
  bindInp("apk-p-gqty", (v) => (parcelState.goodsQty = Math.max(1, Number(v || 1))));
  bindInp("apk-p-wt", (v) => (parcelState.weightKg = Number(v || 0)));

  document.getElementById("btn-apk-book-parcel")?.addEventListener("click", async () => {
    if (!profile || !pickup || !drop || !routeInfo || !isParcelFormValid(true) || parcelState.busy) return;
    parcelState.busy = true;
    render();
    try {
      // Shared slot lock: 1 active Ride OR 1 active Parcel (Food/Grocery can run simultaneously!)
      const [exRide, exParcel] = await Promise.all([
        sb
          .from("rides")
          .select("id")
          .eq("customer_id", profile.id)
          .in("status", ["searching", "accepted", "arrived", "started"])
          .limit(1)
          .maybeSingle(),
        sb
          .from("parcel_orders")
          .select("*")
          .eq("customer_id", profile.id)
          .in("status", ["searching", "accepted", "arrived_pickup", "picked_up", "started", "reached_drop"])
          .limit(1)
          .maybeSingle(),
      ]);
      if (exRide.data) {
        toast("You already have an active ride. Complete or cancel it before booking a parcel.");
        return;
      }
      if (exParcel.data) {
        parcelState.activeParcel = exParcel.data;
        toast("You already have an active parcel.");
        return;
      }
      const fare = calcParcelFare(routeInfo.km, parcelState.vehicle, parcelState.weightKg);
      const res = await sb
        .from("parcel_orders")
        .insert({
          customer_id: profile.id,
          vehicle_type: parcelState.vehicle,
          pickup_address: pickup.address,
          pickup_lat: pickup.lat,
          pickup_lng: pickup.lng,
          drop_address: drop.address,
          drop_lat: drop.lat,
          drop_lng: drop.lng,
          pickup_name: profile.full_name || "Sender",
          pickup_phone: profile.phone || "",
          drop_name: parcelState.dropName.trim(),
          drop_phone: parcelState.dropPhone.trim(),
          goods_description: parcelState.goodsDescription.trim(),
          goods_qty: parcelState.goodsQty,
          weight_kg: parcelState.weightKg,
          distance_km: routeInfo.km,
          fare_amount: fare,
          company_commission: 0,
          pickup_otp: String(Math.floor(1000 + Math.random() * 9000)),
          drop_otp: String(Math.floor(1000 + Math.random() * 9000)),
          status: "searching",
        })
        .select("*")
        .single();
      if (res.error) { toast(res.error.message); return; }
      parcelState.activeParcel = res.data;
      parcelState.owner = null;
      parcelState.msgs = [];
      startCustomerParcelPoll(sb, profile.id, render);
      toast("Parcel booked! Searching nearby riders...");
    } finally {
      parcelState.busy = false;
      render();
    }
  });

  document.getElementById("btn-ap-copyupi")?.addEventListener("click", (e) => {
    const upi = (e.currentTarget as HTMLElement).dataset.upi || "";
    navigator.clipboard?.writeText(upi);
    toast("UPI ID copied!");
  });

  document.getElementById("btn-apk-pnew")?.addEventListener("click", () => {
    parcelState.activeParcel = null;
    parcelState.owner = null;
    parcelState.msgs = [];
    render();
  });

  document.getElementById("btn-apk-pcancel")?.addEventListener("click", () => {
    const p = parcelState.activeParcel;
    if (!p) return;
    const modal = document.getElementById("modal");
    const presets = [
      "Changed my mind",
      "Booked by mistake",
      "Rider taking too long",
      "Wrong pickup / drop address",
      "Found another option",
    ];
    const runCancel = async (reason: string) => {
      parcelState.activeParcel = null;
      parcelState.owner = null;
      toast("Parcel cancelled: " + reason);
      render();
      await sb.from("parcel_orders").update({ status: "cancelled", cancel_reason: reason, cancelled_by: "customer" }).eq("id", p.id);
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
          <button id="cpcm-close" type="button" class="text-xs font-bold text-slate-400">Close</button>
        </div>
        <div class="space-y-1.5">
          ${presets
            .map(
              (rs, i) => `
            <label class="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs text-slate-200">
              <input type="radio" name="crwo_cp_rs" value="${esc(rs)}" ${i === 0 ? "checked" : ""} class="accent-red-500" />
              <span>${esc(rs)}</span>
            </label>`
            )
            .join("")}
        </div>
        <input id="cpcm-other" placeholder="Other reason (optional)..." class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
        <div class="flex gap-2 pt-1">
          <button id="cpcm-back" type="button" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-300">Keep Parcel</button>
          <button id="cpcm-ok" type="button" class="flex-1 rounded-xl bg-red-500 py-2.5 text-xs font-black text-white">Confirm Cancel</button>
        </div>
      </div>
    `;
    const closeModal = () => {
      modal.classList.add("hidden");
      modal.innerHTML = "";
    };
    document.getElementById("cpcm-close")?.addEventListener("click", closeModal);
    document.getElementById("cpcm-back")?.addEventListener("click", closeModal);
    document.getElementById("cpcm-ok")?.addEventListener("click", () => {
      const sel = modal.querySelector<HTMLInputElement>('input[name="crwo_cp_rs"]:checked');
      const oth = ((document.getElementById("cpcm-other") as HTMLInputElement | null)?.value || "").trim();
      const reason = oth || sel?.value || "Cancelled by customer";
      closeModal();
      void runCancel(reason);
    });
  });

  document.getElementById("btn-apk-pshare-loc")?.addEventListener("click", async () => {
    if (!parcelState.activeParcel || !profile) return;
    let lat = Number(pickup?.lat);
    let lng = Number(pickup?.lng);
    try {
      const pos = await new Promise<GeolocationPosition | null>((res) =>
        navigator.geolocation
          ? navigator.geolocation.getCurrentPosition((p) => res(p), () => res(null), { enableHighAccuracy: true, timeout: 4500 })
          : res(null)
      );
      if (pos && Math.abs(pos.coords.latitude) > 0.001) {
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      }
    } catch {}
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001)) {
      toast("लोकेशन नहीं मिली — कृपया जीपीएस चालू करके दोबारा प्रयास करें।");
      return;
    }
    const url = `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
    const text = `📍 My Live Location: ${url}`;
    const tmp = { id: `tmp-${Date.now()}`, parcel_id: parcelState.activeParcel.id, sender_id: profile.id, message: text, created_at: new Date().toISOString() };
    parcelState.msgs.push(tmp);
    render();
    const r = await sb.from("parcel_messages").insert({ parcel_id: parcelState.activeParcel.id, sender_id: profile.id, message: text }).select("*").single();
    if (r.data) {
      parcelState.msgs = parcelState.msgs.map((m) => (m.id === tmp.id ? r.data : m));
    }
    toast("लोकेशन लिंक भेज दिया गया! 📍");
  });

  document.getElementById("apk-pchat-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = document.getElementById("apk-pchat-inp") as HTMLInputElement | null;
    const txt = inp?.value.trim() || "";
    if (!txt || !parcelState.activeParcel || !profile) return;
    if (inp) inp.value = "";
    const tmp = { id: `tmp-${Date.now()}`, parcel_id: parcelState.activeParcel.id, sender_id: profile.id, message: txt, created_at: new Date().toISOString() };
    parcelState.msgs.push(tmp);
    render();
    const r = await sb.from("parcel_messages").insert({ parcel_id: parcelState.activeParcel.id, sender_id: profile.id, message: txt }).select("*").single();
    if (r.data) {
      parcelState.msgs = parcelState.msgs.map((m) => (m.id === tmp.id ? r.data : m));
    }
  });

  if (profile?.id && parcelState.activeParcel) {
    bindCustomerProofEvents(
      sb,
      profile.id,
      "parcel_orders",
      parcelState.activeParcel,
      (upd) => {
        parcelState.activeParcel = upd;
      },
      toast,
      render
    );
  }
}